import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import {
  createPublicClient, createTestClient, createWalletClient, defineChain, encodeAbiParameters, http,
  keccak256, parseAbiItem, parseEventLogs, stringToHex, type Abi, type Address, type Hash, type Hex, type TransactionReceipt,
} from 'viem';
import { foundry } from 'viem/chains';
import { hashJson, hashReport, normalizeInput, rpcTransferReader, transfersFromReceipt, verifyReport, type DemoEvidence, type Scenario } from '../app/evidence.ts';

async function localNode(rpc: string, expectedChainId: number) {
  const url = new URL(rpc);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('The demo only sends transactions to a loopback Anvil node');
  }
  const transport = http(url.href);
  const chain = defineChain({ ...foundry, id: expectedChainId });
  const reader = createPublicClient({ chain, transport, pollingInterval: 150 });
  const wallet = createWalletClient({ chain, transport });
  const evm = createTestClient({ chain, mode: 'anvil', transport });
  const [chainId, clientVersion] = await Promise.all([
    reader.getChainId(), reader.request({ method: 'web3_clientVersion' }),
  ]);
  if (chainId !== expectedChainId) throw new Error(`Expected Anvil chain ${expectedChainId}, got ${chainId}`);
  if (!/anvil/i.test(clientVersion)) throw new Error('The demo requires a local Anvil node');
  return { reader, wallet, evm, chainId };
}

type LocalNode = Awaited<ReturnType<typeof localNode>>;
const registryNode = await localNode(process.env.ANVIL_RPC_URL ?? 'http://127.0.0.1:8545', foundry.id);
const paymentRpc = process.env.ANVIL_PAYMENT_RPC_URL;
const paymentNode = paymentRpc ? await localNode(paymentRpc, 31338) : registryNode;
const chainId = registryNode.chainId;
const paymentChainId = paymentNode.chainId;
const [buyer, provider, verifier, sourceRecipient] = await registryNode.wallet.getAddresses();
if (!buyer || !provider || !verifier || !sourceRecipient) throw new Error('Anvil must expose four local accounts');
const paymentAccounts = await paymentNode.wallet.getAddresses();
if (![buyer, provider, verifier].every((account) => paymentAccounts.includes(account))) {
  throw new Error('Both Anvil nodes must expose the same unlocked demo accounts');
}

type Artifact = { abi: Abi; bytecode: { object: Hex } };
type Contract = { address: Address; abi: Abi };

async function artifact(name: string): Promise<Artifact> {
  return JSON.parse(await readFile(new URL(`../out/${name}.sol/${name}.json`, import.meta.url), 'utf8')) as Artifact;
}

async function confirmed(node: LocalNode, hash: Hash): Promise<TransactionReceipt> {
  const receipt = await node.reader.waitForTransactionReceipt({ hash, timeout: 15_000 });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return receipt;
}

async function deploy(node: LocalNode, name: string, args: readonly unknown[] = []): Promise<Contract> {
  const { abi, bytecode } = await artifact(name);
  const hash = await node.wallet.deployContract({ account: buyer, abi, bytecode: bytecode.object, args });
  const { contractAddress } = await confirmed(node, hash);
  if (!contractAddress) throw new Error(`Missing contract address for ${name}`);
  return { address: contractAddress, abi };
}

async function write(node: LocalNode, contract: Contract, account: Address, functionName: string, args: readonly unknown[]) {
  return confirmed(node, await node.wallet.writeContract({ ...contract, account, functionName, args }));
}

function transferRef(receipt: TransactionReceipt, token: Address, from: Address, to: Address, amount: bigint) {
  const rows = transfersFromReceipt(receipt).filter((row) => row.token.toLowerCase() === token.toLowerCase() &&
    row.from.toLowerCase() === from.toLowerCase() && row.to.toLowerCase() === to.toLowerCase() &&
    BigInt(row.amountRaw) === amount);
  if (rows.length !== 1) throw new Error('Expected one exact escrow transfer');
  return { chainId: BigInt(paymentChainId), txHash: rows[0].txHash, logIndex: BigInt(rows[0].logIndex) };
}

const registry = await deploy(registryNode, 'JobRegistry');
const sourceToken = await deploy(registryNode, 'DemoToken');
const paymentToken = paymentNode === registryNode ? sourceToken : await deploy(paymentNode, 'DemoToken');
const sourceReceipts = [];
for (const amount of [12_000_000n, 18_400_000n, 24_000_000n]) {
  sourceReceipts.push(await write(registryNode, sourceToken, buyer, 'transfer', [sourceRecipient, amount]));
}
const input = normalizeInput({ chainId, items: sourceReceipts.map((receipt) => {
  const [row] = transfersFromReceipt(receipt);
  if (!row) throw new Error('The source transfer is missing');
  return { txHash: row.txHash, logIndex: row.logIndex };
}) });
const fetchTransfers = rpcTransferReader(registryNode.reader);
const deliveryVerified = parseAbiItem('event DeliveryVerified(bytes32 indexed jobId, bytes32 indexed reportHash, bytes32 checksHash)');
const principal = 60_000n;

async function run(scenario: Scenario): Promise<DemoEvidence> {
  const [registryBlock, paymentBlock] = await Promise.all([registryNode.reader.getBlock(), paymentNode.reader.getBlock()]);
  const now = registryBlock.timestamp > paymentBlock.timestamp ? registryBlock.timestamp : paymentBlock.timestamp;
  const terms = {
    jobId: keccak256(stringToHex(`${registry.address}:${scenario}`)), buyer, provider, verifier,
    registryChainId: BigInt(chainId), registry: registry.address, paymentChainId: BigInt(paymentChainId), token: paymentToken.address,
    principal, fundBy: now + 60n, deliverBy: now + 180n, refundAfter: now + 240n,
    inputHash: hashJson(input), verifierVersion: keccak256(stringToHex('receipt-verifier-v1')),
  };
  const escrow = await deploy(paymentNode, 'JobEscrow', [terms]);
  const registered = await write(registryNode, registry, buyer, 'register', [terms, escrow.address]);
  const [registeredJob, termsHash] = await Promise.all([
    registryNode.reader.readContract({ ...registry, functionName: 'getJob', args: [terms.jobId] }) as Promise<{ termsHash: Hash }>,
    paymentNode.reader.readContract({ ...escrow, functionName: 'termsHash' }) as Promise<Hash>,
  ]);
  if (registeredJob.termsHash !== termsHash) throw new Error('Registry and escrow terms differ');
  const funding = await write(paymentNode, paymentToken, buyer, 'transfer', [escrow.address, principal]);
  await write(registryNode, registry, verifier, 'recordFunding', [terms.jobId,
    transferRef(funding, paymentToken.address, buyer, escrow.address, principal)]);

  const sourceRows = await fetchTransfers(input);
  const report = sourceRows.map((row, index) => scenario === 'rejected' && index === 1
    ? { ...row, amountRaw: (BigInt(row.amountRaw) + 1_000_000n).toString() }
    : row);
  const submitted = await write(registryNode, registry, provider, 'submitReport', [terms.jobId, hashReport(input, report)]);
  const decision = await verifyReport(input, report, fetchTransfers);
  if (decision.passed !== (scenario === 'accepted')) throw new Error('Unexpected verification result');
  const decided = await write(registryNode, registry, verifier, 'recordDecision', [terms.jobId, decision.reportHash, decision.checksHash, decision.passed]);

  let settlement: TransactionReceipt;
  if (decision.passed) {
    const log = parseEventLogs({ abi: [deliveryVerified], logs: decided.logs, strict: true }).find((entry) => (
      entry.address.toLowerCase() === registry.address.toLowerCase() && entry.args.jobId === terms.jobId &&
      entry.args.reportHash === decision.reportHash && entry.args.checksHash === decision.checksHash
    ));
    if (!log) throw new Error('No matching verification event on the registry network');
    const decisionRef = keccak256(encodeAbiParameters([
      { type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'uint256' },
    ], [BigInt(chainId), registry.address, decided.transactionHash, BigInt(log.logIndex)]));
    const signature = await paymentNode.wallet.signTypedData({
      account: verifier,
      domain: { name: 'ProofThenPay Escrow', version: '1', chainId: paymentChainId, verifyingContract: escrow.address },
      types: { ReleaseApproval: [
        { name: 'jobId', type: 'bytes32' }, { name: 'termsHash', type: 'bytes32' }, { name: 'reportHash', type: 'bytes32' },
        { name: 'decisionRef', type: 'bytes32' }, { name: 'validUntil', type: 'uint64' },
      ] },
      primaryType: 'ReleaseApproval',
      message: { jobId: terms.jobId, termsHash, reportHash: decision.reportHash, decisionRef, validUntil: terms.refundAfter },
    });
    settlement = await write(paymentNode, escrow, provider, 'release', [decision.reportHash, decisionRef, terms.refundAfter, signature]);
  } else {
    await paymentNode.evm.setNextBlockTimestamp({ timestamp: terms.refundAfter });
    settlement = await write(paymentNode, escrow, provider, 'refundExpired', []);
  }

  const destination = decision.passed ? provider : buyer;
  const recorded = await write(registryNode, registry, verifier, 'recordSettlement', [terms.jobId, !decision.passed,
    transferRef(settlement, paymentToken.address, escrow.address, destination, principal)]);
  const [finalJob, escrowState] = await Promise.all([
    registryNode.reader.readContract({ ...registry, functionName: 'getJob', args: [terms.jobId] }) as Promise<{ state: number }>,
    paymentNode.reader.readContract({ ...escrow, functionName: 'state' }),
  ]);
  if (Number(finalJob.state) !== (decision.passed ? 6 : 7) || Number(escrowState) !== (decision.passed ? 1 : 2)) {
    throw new Error('Registry and escrow do not agree on the final outcome');
  }

  return {
    scenario, mode: 'anvil', chainId, paymentChainId, principalRaw: principal.toString(), decision, input, report,
    state: decision.passed ? 'paid' : 'refunded', jobId: terms.jobId,
    contracts: { registry: registry.address, escrow: escrow.address, token: paymentToken.address },
    steps: [
      { kind: 'register', chainId, hash: registered.transactionHash },
      { kind: 'fund', chainId: paymentChainId, hash: funding.transactionHash },
      { kind: 'report', chainId, hash: submitted.transactionHash },
      { kind: 'decision', chainId, hash: decided.transactionHash },
      { kind: 'settle', chainId: paymentChainId, hash: settlement.transactionHash },
      { kind: 'record', chainId, hash: recorded.transactionHash },
    ],
  };
}

const evidence = { accepted: await run('accepted'), rejected: await run('rejected') };
await mkdir('.data', { recursive: true });
const temporary = `.data/chain-evidence.${process.pid}.json`;
await writeFile(temporary, `${JSON.stringify(evidence, null, 2)}\n`);
await rename(temporary, '.data/chain-evidence.json');
for (const job of Object.values(evidence)) {
  console.log(`${job.scenario}: ${job.state}; ${job.steps.find((step) => step.kind === 'settle')?.hash}`);
}
console.log(`Local registry ${chainId} / settlement ${paymentChainId}: evidence saved to .data/chain-evidence.json (test token, no HSP)`);
