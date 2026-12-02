import {
  isAddress, isHash, keccak256, parseAbiItem, parseEventLogs, toHex,
  type Address, type Hash, type PublicClient,
} from 'viem';

export const transferEvent = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

export type TransferKey = { txHash: Hash; logIndex: number };
export type JobInput = { chainId: number; items: TransferKey[] };
export type Transfer = TransferKey & { token: Address; from: Address; to: Address; amountRaw: string };
export type Check = {
  key: TransferKey;
  code: 'ok' | 'missing' | 'unexpected' | 'token' | 'sender' | 'recipient' | 'amount';
  expected?: Transfer;
  reported?: Transfer;
};
export type Verification = { passed: boolean; reportHash: Hash; checksHash: Hash; checks: Check[] };
export type Scenario = 'accepted' | 'rejected';
export type DemoEvidence = {
  scenario: Scenario;
  mode: 'fixture' | 'anvil';
  chainId: number;
  paymentChainId?: number;
  principalRaw: string;
  decision: Verification;
  state: 'paid' | 'refunded';
  input: JobInput;
  report: Transfer[];
  steps: { kind: 'register' | 'fund' | 'report' | 'decision' | 'settle' | 'record'; hash?: Hash; chainId?: number }[];
  contracts?: { registry: Address; escrow: Address; token: Address };
  jobId?: Hash;
};

export function hashJson(value: unknown): Hash {
  return keccak256(toHex(JSON.stringify(value)));
}

const keyId = ({ txHash, logIndex }: TransferKey) => `${txHash.toLowerCase()}:${logIndex}`;

function normalizeKey(key: TransferKey): TransferKey {
  if (!isHash(key.txHash) || !Number.isSafeInteger(key.logIndex) || key.logIndex < 0) {
    throw new Error('Invalid transaction hash or log index');
  }
  return { txHash: key.txHash.toLowerCase() as Hash, logIndex: key.logIndex };
}

export function normalizeInput(input: JobInput): JobInput {
  const items = input.items.map(normalizeKey).sort((left, right) => keyId(left).localeCompare(keyId(right)));
  if (!Number.isSafeInteger(input.chainId) || input.chainId <= 0 || items.length !== 3 || new Set(items.map(keyId)).size !== 3) {
    throw new Error('A job requires three distinct transfer logs on one chain');
  }
  return { chainId: input.chainId, items };
}

function normalizeTransfer(row: Transfer): Transfer {
  if (![row.token, row.from, row.to].every((address) => isAddress(address, { strict: false })) ||
      typeof row.amountRaw !== 'string' || !/^\d{1,78}$/.test(row.amountRaw) || BigInt(row.amountRaw) >= 2n ** 256n) {
    throw new Error('Malformed ERC-20 transfer');
  }
  return {
    ...normalizeKey(row),
    token: row.token.toLowerCase() as Address,
    from: row.from.toLowerCase() as Address,
    to: row.to.toLowerCase() as Address,
    amountRaw: BigInt(row.amountRaw).toString(),
  };
}

export function normalizeReport(report: Transfer[]): Transfer[] {
  if (report.length > 12) throw new Error('Report is too large');
  const rows = report.map(normalizeTransfer).sort((left, right) => keyId(left).localeCompare(keyId(right)));
  if (new Set(rows.map(keyId)).size !== rows.length) throw new Error('Duplicate transfer in report');
  return rows;
}

export function hashReport(input: JobInput, report: Transfer[]): Hash {
  return hashJson({ input: normalizeInput(input), rows: normalizeReport(report) });
}

function compare(expected: Transfer, reported: Transfer): Check['code'] {
  if (expected.token !== reported.token) return 'token';
  if (expected.from !== reported.from) return 'sender';
  if (expected.to !== reported.to) return 'recipient';
  return expected.amountRaw === reported.amountRaw ? 'ok' : 'amount';
}

export type ReadTransfers = (input: JobInput) => Promise<Transfer[]>;

export async function verifyReport(input: JobInput, report: Transfer[], readTransfers: ReadTransfers): Promise<Verification> {
  const scopedInput = normalizeInput(input);
  const claimedRows = normalizeReport(report);
  const expectedRows = normalizeReport(await readTransfers(scopedInput));
  const actual = new Map(expectedRows.map((row) => [keyId(row), row]));
  const claimed = new Map(claimedRows.map((row) => [keyId(row), row]));
  if (actual.size !== scopedInput.items.length || scopedInput.items.some((key) => !actual.has(keyId(key)))) {
    throw new Error('The source did not return the requested transfer logs');
  }

  const checks: Check[] = scopedInput.items.map((key) => {
    const id = keyId(key);
    const expected = actual.get(id)!;
    const reported = claimed.get(id);
    return { key, code: reported ? compare(expected, reported) : 'missing', expected, reported };
  });
  for (const reported of claimedRows) {
    if (!actual.has(keyId(reported))) checks.push({ key: normalizeKey(reported), code: 'unexpected', reported });
  }
  return {
    passed: checks.every((check) => check.code === 'ok'),
    reportHash: hashReport(scopedInput, claimedRows),
    checksHash: hashJson(checks),
    checks,
  };
}

export function transfersFromReceipt(receipt: Awaited<ReturnType<PublicClient['getTransactionReceipt']>>): Transfer[] {
  if (receipt.status !== 'success') throw new Error(`Reverted transaction ${receipt.transactionHash}`);
  return parseEventLogs({ abi: [transferEvent], logs: receipt.logs, strict: true }).map((event) => ({
    txHash: receipt.transactionHash,
    logIndex: event.logIndex,
    token: event.address,
    from: event.args.from,
    to: event.args.to,
    amountRaw: event.args.value.toString(),
  }));
}

export function rpcTransferReader(client: Pick<PublicClient, 'getChainId' | 'getTransactionReceipt'>): ReadTransfers {
  return async (input) => {
    if (await client.getChainId() !== input.chainId) throw new Error('The receipt RPC is on the wrong chain');
    return Promise.all(input.items.map(async ({ txHash, logIndex }) => {
      const receipt = await client.getTransactionReceipt({ hash: txHash });
      const transfer = transfersFromReceipt(receipt).find((row) => row.logIndex === logIndex);
      if (!transfer) throw new Error(`ERC-20 Transfer log ${logIndex} not found in ${txHash}`);
      return transfer;
    }));
  };
}

const sample = Array.from({ length: 3 }, (_, index) => ({
  txHash: `0x${String(index + 1).repeat(64)}` as Hash,
  logIndex: 0,
  token: '0x0000000000000000000000000000000000000001' as Address,
  from: '0x0000000000000000000000000000000000000002' as Address,
  to: '0x0000000000000000000000000000000000000003' as Address,
  amountRaw: ['12000000', '18400000', '24000000'][index],
}));

export async function fixtureEvidence(scenario: Scenario): Promise<DemoEvidence> {
  const input = { chainId: 31337, items: sample.map(normalizeKey) };
  const report = sample.map((row, index) => scenario === 'rejected' && index === 1
    ? { ...row, amountRaw: '19400000' }
    : row);
  return {
    scenario, mode: 'fixture', chainId: input.chainId, principalRaw: '60000',
    decision: await verifyReport(input, report, async () => sample),
    state: scenario === 'accepted' ? 'paid' : 'refunded',
    input, report,
    steps: ['register', 'fund', 'report', 'decision', 'settle', 'record'].map((kind) => ({ kind })) as DemoEvidence['steps'],
  };
}
