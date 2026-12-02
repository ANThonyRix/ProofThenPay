import {
  BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, custom, defineChain, encodeAbiParameters, erc20Abi, fallback,
  getAddress, http, isAddress, isHash, keccak256, parseAbiItem, parseEventLogs, stringToHex, toHex,
  TransactionReceiptNotFoundError, type Abi, type Address, type EIP1193Provider, type Hash, type Hex, type TransactionReceipt,
} from 'viem';
import { sepolia } from 'viem/chains';
import { hashJson, normalizeInput, transfersFromReceipt, type JobInput } from '../evidence.ts';

declare const __TESTNET_CONTRACTS__: {
  escrowAbi: Abi; registryAbi: Abi; escrowBytecode: Hex; escrowRuntime: Hex;
  immutables: { start: number; length: number }[];
};
const artifacts = __TESTNET_CONTRACTS__;

export const registryChain = defineChain({
  id: 133, name: 'HSK testnet', nativeCurrency: { name: 'HashKey', symbol: 'HSK', decimals: 18 },
  rpcUrls: { default: { http: ['https://testnet.hsk.xyz'] } },
  blockExplorers: { default: { name: 'HSK Explorer', url: 'https://testnet-explorer.hskchain.net' } },
  testnet: true,
});
const sepoliaRpc = 'https://sepolia.gateway.tenderly.co';
const backupRpc = 'https://ethereum-sepolia-rpc.publicnode.com';
export const paymentChain = defineChain({ ...sepolia, rpcUrls: { default: { http: [sepoliaRpc, backupRpc] } } });
export const registryAddress = getAddress('0x93544cb84a3877b97cd00a7926b9ffa9601e1e7e');
export const usdcAddress = getAddress('0x1c7d4b196cb0c7b01d743fbc6116a902379c7238');
export const registryClient = createPublicClient({ chain: registryChain, transport: http() });
export const paymentClient = createPublicClient({ chain: paymentChain, transport: fallback([
  http(sepoliaRpc, { timeout: 8000, retryCount: 0 }), http(backupRpc, { timeout: 8000, retryCount: 0 }),
], { retryCount: 0 }) });
const receiptBackup = createPublicClient({ chain: paymentChain, transport: http(backupRpc, { timeout: 8000, retryCount: 0 }) });

export async function paymentReceipt(hash: Hash) {
  try { return await paymentClient.getTransactionReceipt({ hash }); }
  catch (error) {
    if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
    return receiptBackup.getTransactionReceipt({ hash });
  }
}
export const registry = { address: registryAddress, abi: artifacts.registryAbi };
export const usdc = { address: usdcAddress, abi: erc20Abi };
export const escrow = (address: Address) => ({ address, abi: artifacts.escrowAbi });

export type Terms = {
  jobId: Hash; buyer: Address; provider: Address; verifier: Address; registryChainId: bigint; registry: Address;
  paymentChainId: bigint; token: Address; principal: bigint; fundBy: bigint; deliverBy: bigint; refundAfter: bigint;
  inputHash: Hash; verifierVersion: Hash;
};
export type Job = { terms: Terms; escrow: Address; termsHash: Hash; reportHash: Hash; checksHash: Hash; state: number };
export type Network = typeof registryChain | typeof paymentChain;
export const states = ['', 'Awaiting funding', 'Funded', 'Report submitted', 'Report verified', 'Report rejected', 'Paid', 'Refunded'];

export function address(value: string) {
  if (!isAddress(value, { strict: false }) || /^0x0{40}$/i.test(value)) throw new Error('Enter a valid, nonzero wallet address.');
  return getAddress(value);
}

export function hash(value: string) {
  if (!isHash(value)) throw new Error('Enter a complete 0x transaction hash or job ID.');
  return value.toLowerCase() as Hash;
}

export function validatedInput(json: unknown) {
  const value = json as JobInput;
  if (value?.chainId !== paymentChain.id || !Array.isArray(value.items) || value.items.length !== 3) {
    throw new Error('Provide three Sepolia ERC-20 transfer references.');
  }
  const items = value.items.map((item) => ({ txHash: hash(String(item?.txHash ?? '')), logIndex: item?.logIndex }));
  return normalizeInput({ chainId: paymentChain.id, items });
}

function maskRuntime(code: Hex) {
  let masked = code.toLowerCase();
  for (const { start, length } of artifacts.immutables) {
    const offset = 2 + start * 2;
    masked = masked.slice(0, offset) + '0'.repeat(length * 2) + masked.slice(offset + length * 2);
  }
  return masked;
}

export async function confirmEscrow(target: Address, terms: Terms, expectedHash?: Hash) {
  const contract = escrow(target);
  const code = await paymentClient.getCode({ address: target });
  if (!code || code.length !== artifacts.escrowRuntime.length || maskRuntime(code) !== maskRuntime(artifacts.escrowRuntime)) {
    throw new Error('This address does not match the ProofThenPay escrow contract.');
  }
  const fields = {
    jobId: terms.jobId, termsHash: expectedHash, buyer: terms.buyer, provider: terms.provider,
    verifier: terms.verifier, token: terms.token, principal: terms.principal, refundAfter: terms.refundAfter,
  };
  await Promise.all(Object.entries(fields).map(async ([functionName, expected]) => {
    if (expected === undefined) return;
    const actual = await paymentClient.readContract({ ...contract, functionName });
    if (String(actual).toLowerCase() !== String(expected).toLowerCase()) throw new Error('Escrow terms do not match this job.');
  }));
}

export async function readJob(id: Hash) {
  let job: Job;
  try {
    job = await registryClient.readContract({ ...registry, functionName: 'getJob', args: [id] }) as Job;
  } catch (error) {
    const reverted = error instanceof BaseError && error.walk((cause) => cause instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName === 'UnknownJob') return undefined;
    throw error;
  }
  const { terms } = job;
  if (terms.jobId !== id || terms.registry !== registryAddress || terms.token !== usdcAddress ||
      terms.registryChainId !== BigInt(registryChain.id) || terms.paymentChainId !== BigInt(paymentChain.id)) {
    throw new Error('This job uses a different registry, token, or network.');
  }
  await confirmEscrow(job.escrow, terms, job.termsHash);
  return job;
}

export async function draftTerms(buyer: Address, provider: Address, verifier: Address, principal: bigint, hours: number, input: JobInput) {
  if (new Set([buyer, provider, verifier]).size !== 3) throw new Error('Buyer, provider, and verifier must use different addresses.');
  const [paymentBlock, registryBlock] = await Promise.all([paymentClient.getBlock(), registryClient.getBlock()]);
  const now = paymentBlock.timestamp > registryBlock.timestamp ? paymentBlock.timestamp : registryBlock.timestamp;
  const deliverBy = now + BigInt(hours * 3600);
  return {
    jobId: toHex(crypto.getRandomValues(new Uint8Array(32))), buyer, provider, verifier, registryChainId: BigInt(registryChain.id),
    registry: registryAddress, paymentChainId: BigInt(paymentChain.id), token: usdcAddress, principal, fundBy: now + 3600n,
    deliverBy, refundAfter: deliverBy + 3600n, inputHash: hashJson(input), verifierVersion: keccak256(stringToHex('proofthenpay-browser-v1')),
  } satisfies Terms;
}

export function hasWalletError(error: unknown, code: number) {
  for (let cause = error, depth = 0; cause && depth < 8; depth++) {
    const wrapped = cause as { code?: number; data?: { originalError?: { code?: number } }; cause?: unknown };
    if (Number(wrapped.code) === code || Number(wrapped.data?.originalError?.code) === code) return true;
    cause = wrapped.cause;
  }
  return false;
}

async function networkPrompt(request: Promise<unknown>, chain: Network) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`The wallet did not answer. Open it, finish any pending request, or select ${chain.name} manually.`)), 30_000);
    })]);
  } finally { clearTimeout(timer); }
}

export async function walletOn(provider: EIP1193Provider, account: Address, chain: Network, onNetworkPrompt: (message: string) => void) {
  const wallet = createWalletClient({ account, chain, transport: custom(provider, { retryCount: 0 }) });
  if (await wallet.getChainId() !== chain.id) {
    try {
      onNetworkPrompt(`Open your wallet and approve switching to ${chain.name}.`);
      await networkPrompt(wallet.switchChain({ id: chain.id }), chain);
    } catch (error) {
      if (!hasWalletError(error, 4902)) throw error;
      onNetworkPrompt(`Open your wallet and approve adding ${chain.name}.`);
      await networkPrompt(wallet.addChain({ chain }), chain);
      if (await wallet.getChainId() !== chain.id) {
        onNetworkPrompt(`Open your wallet and approve switching to ${chain.name}.`);
        await networkPrompt(wallet.switchChain({ id: chain.id }), chain);
      }
    }
  }
  if (await wallet.getChainId() !== chain.id || !(await wallet.getAddresses()).includes(account)) {
    throw new Error('Select the required network and account in your wallet.');
  }
  return wallet;
}

export const deployEscrow = (wallet: Awaited<ReturnType<typeof walletOn>>, terms: Terms) =>
  wallet.deployContract({ abi: artifacts.escrowAbi, bytecode: artifacts.escrowBytecode, args: [terms] });

export async function proofOfTransfer(job: Job, txHash: Hash, kind: 'fund' | 'release' | 'refund') {
  const receipt = await finalizedPayment(txHash);
  const { terms } = job;
  const from = kind === 'fund' ? terms.buyer : job.escrow;
  const to = kind === 'release' ? terms.provider : kind === 'refund' ? terms.buyer : job.escrow;
  const matches = transfersFromReceipt(receipt).filter((row) =>
    getAddress(row.token) === usdcAddress && getAddress(row.from) === from && getAddress(row.to) === to &&
    (kind === 'refund' ? BigInt(row.amountRaw) > 0n : BigInt(row.amountRaw) === terms.principal));
  if (matches.length !== 1) throw new Error('This receipt does not contain the expected USDC transfer.');
  if (kind === 'fund') {
    const block = await paymentClient.getBlock({ blockNumber: receipt.blockNumber });
    if (block.timestamp >= terms.fundBy) throw new Error('The funding transfer arrived after the deadline.');
  } else {
    const event = kind === 'release'
      ? parseAbiItem('event Released(bytes32 indexed jobId,bytes32 indexed reportHash,bytes32 indexed decisionRef,uint256 amount)')
      : parseAbiItem('event Refunded(bytes32 indexed jobId,uint256 amount)');
    const emitted = parseEventLogs({ abi: [event], logs: receipt.logs, strict: true }).some((log) =>
      getAddress(log.address) === job.escrow && log.args.jobId === terms.jobId && log.args.amount === BigInt(matches[0].amountRaw));
    if (!emitted) throw new Error('The escrow settlement event does not match this job.');
  }
  return { chainId: BigInt(paymentChain.id), txHash, logIndex: BigInt(matches[0].logIndex) };
}

async function finalizedPayment(txHash: Hash): Promise<TransactionReceipt> {
  const [receipt, finalized] = await Promise.all([
    paymentReceipt(txHash), paymentClient.getBlock({ blockTag: 'finalized' }),
  ]);
  if (receipt.status !== 'success') throw new Error('The payment transaction reverted.');
  if (receipt.blockNumber > finalized.number) throw new Error('Sepolia has not finalized this transfer yet. Try again after finalization.');
  if ((await paymentClient.getBlock({ blockNumber: receipt.blockNumber })).hash !== receipt.blockHash) {
    throw new Error('The payment receipt is no longer on the canonical chain.');
  }
  return receipt;
}

export async function releaseApproval(job: Job, txHash: Hash) {
  const receipt = await registryClient.getTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') throw new Error('The verification transaction reverted.');
  const event = parseAbiItem('event DeliveryVerified(bytes32 indexed jobId,bytes32 indexed reportHash,bytes32 checksHash)');
  const log = parseEventLogs({ abi: [event], logs: receipt.logs, strict: true }).find((entry) =>
    getAddress(entry.address) === registryAddress && entry.args.jobId === job.terms.jobId && entry.args.reportHash === job.reportHash &&
    entry.args.checksHash === job.checksHash);
  if (!log) throw new Error('Enter the HSK receipt that verified this report.');
  const decisionRef = keccak256(encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'uint256' }],
    [BigInt(registryChain.id), registryAddress, txHash, BigInt(log.logIndex)],
  ));
  return {
    domain: { name: 'ProofThenPay Escrow', version: '1', chainId: paymentChain.id, verifyingContract: job.escrow },
    types: { ReleaseApproval: [
      { name: 'jobId', type: 'bytes32' }, { name: 'termsHash', type: 'bytes32' }, { name: 'reportHash', type: 'bytes32' },
      { name: 'decisionRef', type: 'bytes32' }, { name: 'validUntil', type: 'uint64' },
    ] },
    primaryType: 'ReleaseApproval',
    message: { jobId: job.terms.jobId, termsHash: job.termsHash, reportHash: job.reportHash, decisionRef, validUntil: job.terms.refundAfter },
  } as const;
}
