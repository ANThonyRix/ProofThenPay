import { readFile, writeFile } from 'node:fs/promises';
import { isAddress, isHash } from 'viem';
import type { DemoEvidence, Transfer, TransferKey } from '../app/evidence.ts';

const source = new URL('../.data/chain-evidence.json', import.meta.url);
const output = new URL('../proofthenpay-site/assets/evidence.json', import.meta.url);
const evidence = JSON.parse(await readFile(source, 'utf8')) as Record<DemoEvidence['scenario'], DemoEvidence>;

function transaction({ txHash, logIndex }: TransferKey) {
  if (!isHash(txHash) || !Number.isSafeInteger(logIndex) || logIndex < 0) throw new Error('Invalid transfer reference');
  return { txHash, logIndex };
}

function transfer(row?: Transfer) {
  if (!row) return undefined;
  const { token, from, to, amountRaw } = row;
  if (![token, from, to].every((value) => isAddress(value, { strict: false })) || !/^\d{1,78}$/.test(amountRaw)) {
    throw new Error('Invalid transfer entry');
  }
  return { ...transaction(row), token, from, to, amountRaw };
}

function publicEvidence(scenario: DemoEvidence['scenario']) {
  const job = evidence[scenario];
  if (!job || job.scenario !== scenario || job.mode !== 'anvil' || job.chainId !== 31337 ||
      job.paymentChainId !== 31338 || job.input.chainId !== 31337 || !job.contracts) {
    throw new Error('Generate the two-chain local Anvil demo before exporting');
  }

  const { registry, escrow, token } = job.contracts;
  const { passed, reportHash, checksHash } = job.decision;
  if (![registry, escrow, token].every((value) => isAddress(value, { strict: false })) ||
      ![job.jobId, reportHash, checksHash].every((value) => typeof value === 'string' && isHash(value)) ||
      !/^\d{1,78}$/.test(job.principalRaw) || passed !== (scenario === 'accepted') ||
      job.state !== (passed ? 'paid' : 'refunded')) throw new Error('Invalid recorded outcome');

  const allowedSteps = ['register', 'fund', 'report', 'decision', 'settle', 'record'];
  const steps = job.steps.map(({ kind, chainId, hash }, index) => {
    const expectedChain = kind === 'fund' || kind === 'settle' ? 31338 : 31337;
    if (kind !== allowedSteps[index] || chainId !== expectedChain || typeof hash !== 'string' || !isHash(hash)) {
      throw new Error('Invalid recorded settlement trail');
    }
    return { kind, chainId, hash };
  });
  if (steps.length !== allowedSteps.length) throw new Error('Incomplete recorded settlement trail');

  const codes = ['ok', 'missing', 'unexpected', 'token', 'sender', 'recipient', 'amount'];
  const checks = job.decision.checks.map(({ key, code, expected, reported }) => {
    if (!codes.includes(code)) throw new Error('Unknown check result');
    return { key: transaction(key), code, expected: transfer(expected), reported: transfer(reported) };
  });

  return {
    scenario, mode: 'anvil', chainId: 31337, paymentChainId: 31338, jobId: job.jobId,
    principalRaw: job.principalRaw, state: job.state, contracts: { registry, escrow, token },
    input: { chainId: 31337, items: job.input.items.map(transaction) }, report: job.report.map(transfer),
    decision: { passed, reportHash, checksHash, checks }, steps,
  };
}

await writeFile(output, `${JSON.stringify({ accepted: publicEvidence('accepted'), rejected: publicEvidence('rejected') }, null, 2)}\n`);
console.log('Exported two local Anvil records for the public site.');
