import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createPublicClient, createWalletClient, defineChain, encodeAbiParameters, encodeDeployData, encodeFunctionData, http,
  isHash, keccak256, parseAbi, parseAbiItem, parseEther, parseEventLogs, stringToHex, TransactionReceiptNotFoundError,
  type Abi, type Address, type Chain, type Hash, type Hex, type TransactionReceipt,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  hashJson, normalizeInput, rpcTransferReader, transfersFromReceipt, verifyReport, type JobInput, type Transfer,
} from '../app/evidence.ts';
import { connectHsp, HspToolError, object } from '../app/hsp.ts';
import { checkQaAttribution, confirmQaFunding, qaAttributionFromHsp, qaGatewayPaymentStatus, type QaFundingPolicy } from '../app/qa-funding.ts';
import { readQaWallet } from '../app/qa-wallet.ts';

const directory = '.data/hsp/ptp-jobescrow-qa-01';
const hsk = defineChain({
  id: 133, name: 'HSK Testnet', nativeCurrency: { name: 'HSK', symbol: 'HSK', decimals: 18 },
  rpcUrls: { default: { http: ['https://testnet.hsk.xyz'] } },
  blockExplorers: { default: { name: 'HSK Testnet Explorer', url: 'https://testnet-explorer.hskchain.net' } },
  testnet: true,
});
const registry = '0x93544Cb84a3877b97cd00A7926B9fFA9601E1e7E';
const token = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
const registryRuntime = '0x7c111dafb2a454779ac3387e21608142521f625e344905cd4926b6a7fe970219';
const principal = 1_000_000n;

async function node(chain: Chain) {
  const transport = http(chain.rpcUrls.default.http[0], { timeout: 12_000, retryCount: 0 });
  const reader = createPublicClient({ chain, transport });
  if (!chain.testnet || await reader.getChainId() !== chain.id) throw new Error(`Unexpected ${chain.name} RPC`);
  return { chain, transport, reader };
}

type QaNode = Awaited<ReturnType<typeof node>>;
type Request = { to?: Address; data?: Hex; value?: bigint };
type Pending = { chainId: number; from: Address; requestHash: Hash; txHash: Hash; signedTx: Hex };

async function save(name: string, data: unknown) {
  await writeFile(`${directory}/${name}`, `${JSON.stringify(data, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2)}\n`, { flag: 'wx' });
}

async function read<T>(name: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(`${directory}/${name}`, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function replaceRecord(name: string, data: unknown) {
  const pending = `${name}.${process.pid}`;
  await save(pending, data);
  await rename(`${directory}/${pending}`, `${directory}/${name}`);
}

async function transact(name: string, qa: QaNode, account: PrivateKeyAccount, { to, data, value = 0n }: Request) {
  const file = `${name}.transaction.local.json`;
  const requestHash = hashJson([to ?? null, data ?? null, value.toString()]);
  const signer = createWalletClient({ account, chain: qa.chain, transport: qa.transport });
  let pending = await read<Pending>(file);
  if (!pending) {
    const request = await signer.prepareTransactionRequest({ to, data, value });
    const price = request.maxFeePerGas ?? request.gasPrice;
    if (request.chainId !== qa.chain.id || price === undefined || request.gas === undefined) {
      throw new Error(`${name}: missing testnet gas parameters`);
    }
    const gasCap = request.gas * price;
    if (gasCap > parseEther('0.01') || gasCap + value >= await qa.reader.getBalance({ address: account.address })) {
      throw new Error(`${name}: insufficient balance or testnet gas budget`);
    }
    const signedTx = await signer.signTransaction(request);
    pending = { chainId: qa.chain.id, from: account.address, requestHash, txHash: keccak256(signedTx), signedTx };
    await save(file, pending);
  }
  if (pending.chainId !== qa.chain.id || pending.from !== account.address || pending.requestHash !== requestHash ||
      !isHash(pending.txHash) || keccak256(pending.signedTx) !== pending.txHash) {
    throw new Error(`${name}: transaction differs from the saved attempt`);
  }
  const { txHash, signedTx } = pending;
  const existing = await qa.reader.getTransactionReceipt({ hash: txHash }).catch((error: unknown) => {
    if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
    return undefined;
  });
  if (!existing) {
    // The request may already be pending after a timeout. Retry the same signed transaction.
    await signer.sendRawTransaction({ serializedTransaction: signedTx }).catch(() => undefined);
  }
  const receipt = await qa.reader.waitForTransactionReceipt({ hash: txHash, checkReplacement: false, confirmations: 2, timeout: 90_000 });
  if (receipt.status !== 'success' || receipt.transactionHash !== txHash || receipt.from.toLowerCase() !== account.address.toLowerCase()) {
    throw new Error(`${name}: unsuccessful transaction ${txHash}`);
  }
  console.log(`${qa.chain.name} ${name}: ${txHash}`);
  return receipt;
}

type Artifact = { abi: Abi; bytecode: { object: Hex } };

async function artifact(name: 'JobRegistry' | 'JobEscrow' | 'DemoToken'): Promise<Artifact> {
  return JSON.parse(await readFile(new URL(`../out/${name}.sol/${name}.json`, import.meta.url), 'utf8')) as Artifact;
}

async function deploy(name: 'JobEscrow' | 'DemoToken', qa: QaNode, account: PrivateKeyAccount, args: readonly unknown[]) {
  const { abi, bytecode } = await artifact(name);
  const data = encodeDeployData({ abi, bytecode: bytecode.object, args });
  const receipt = await transact(`deploy-${name}`, qa, account, { data });
  if (!receipt.contractAddress) throw new Error(`${name}: missing deployed contract address`);
  return { address: receipt.contractAddress, abi, hash: receipt.transactionHash };
}

type RoleKeys = { provider: Hex; verifier: Hex };
type Deadlines = { fundBy: string; deliverBy: string; refundAfter: string };
type Prepared = {
  terms: { jobId: Hash; buyer: Address; provider: Address; verifier: Address; principal: string; inputHash: Hash };
  termsHash: Hash; deadlines: Deadlines; escrow: Address; input: JobInput; report: Transfer[];
};
type Roles = { buyer: PrivateKeyAccount; provider: PrivateKeyAccount; verifier: PrivateKeyAccount };
type HspOrder = { flowId: string; requestId: string };

const command = process.argv.slice(2).join(' ');
const settling = command === 'settle' || command === 'settle --qa-onchain-finality';
if (command !== 'prepare' && command !== 'verify-funding' && !settling) {
  throw new Error('Usage: npm run escrow:qa -- prepare|verify-funding|settle');
}
await mkdir(directory, { recursive: true });
const [registryNode, paymentNode] = await Promise.all([node(hsk), node(sepolia)]);
const code = await registryNode.reader.getBytecode({ address: registry });
if (!code || keccak256(code) !== registryRuntime) throw new Error('Unexpected HSK registry bytecode');
if (command === 'verify-funding') {
  const { funding } = await verifyJobFunding(registryNode, paymentNode, false);
  console.log(JSON.stringify(funding, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2));
} else {
  const buyer = readQaWallet();
  const roleFile = 'roles.local.json';
  let keys = await read<RoleKeys>(roleFile);
  if (!keys) {
    if (settling) throw new Error('Prepare the escrow and its QA accounts first');
    keys = { provider: generatePrivateKey(), verifier: generatePrivateKey() };
    await save(roleFile, keys);
  }
  const provider = privateKeyToAccount(keys.provider);
  const verifier = privateKeyToAccount(keys.verifier);
  if (new Set([buyer.address, provider.address, verifier.address]).size !== 3) throw new Error('QA requires three separate accounts');
  const roles = { buyer, provider, verifier };
  if (settling) await settle(registryNode, paymentNode, roles);
  else await prepare(registryNode, paymentNode, roles);
}

async function prepare(registryNode: QaNode, paymentNode: QaNode, { buyer, provider, verifier }: Roles) {
  const sourceToken = await deploy('DemoToken', registryNode, buyer, []);
  const items = [];
  for (const amount of [12_000_000n, 18_400_000n, 24_000_000n]) {
    const data = encodeFunctionData({ abi: sourceToken.abi, functionName: 'transfer', args: [provider.address, amount] });
    const receipt = await transact(`source-transfer-${amount}`, registryNode, buyer, { to: sourceToken.address, data });
    const transfer = transfersFromReceipt(receipt).find((row) => row.token.toLowerCase() === sourceToken.address.toLowerCase() &&
      row.from.toLowerCase() === buyer.address.toLowerCase() && row.to.toLowerCase() === provider.address.toLowerCase() &&
      BigInt(row.amountRaw) === amount);
    if (!transfer) throw new Error('Missing source transfer');
    items.push({ txHash: transfer.txHash, logIndex: transfer.logIndex });
  }
  for (const [label, account] of [['provider', provider], ['verifier', verifier]] as const) {
    await transact(`fund-${label}-gas`, registryNode, buyer, { to: account.address, value: parseEther('0.003') });
  }

  const input = normalizeInput({ chainId: hsk.id, items });
  const reader = rpcTransferReader(registryNode.reader);
  const report = await reader(input);
  const decision = await verifyReport(input, report, reader);
  if (!decision.passed) throw new Error('The source report did not pass the independent receipt check');
  let deadlines = await read<Deadlines>('deadlines.json');
  if (!deadlines) {
    const [hskBlock, sepoliaBlock] = await Promise.all([registryNode.reader.getBlock(), paymentNode.reader.getBlock()]);
    const start = hskBlock.timestamp > sepoliaBlock.timestamp ? hskBlock.timestamp : sepoliaBlock.timestamp;
    deadlines = { fundBy: (start + 43_200n).toString(), deliverBy: (start + 86_400n).toString(), refundAfter: (start + 129_600n).toString() };
    await save('deadlines.json', deadlines);
  }
  const terms = {
    jobId: keccak256(stringToHex(`proofthenpay:hsp-qa:01:${buyer.address}`)), buyer: buyer.address, provider: provider.address,
    verifier: verifier.address, registryChainId: BigInt(hsk.id), registry, paymentChainId: BigInt(sepolia.id), token, principal,
    fundBy: BigInt(deadlines.fundBy), deliverBy: BigInt(deadlines.deliverBy), refundAfter: BigInt(deadlines.refundAfter),
    inputHash: hashJson(input), verifierVersion: keccak256(stringToHex('receipt-verifier-v1')),
  };
  const escrow = await deploy('JobEscrow', paymentNode, buyer, [terms]);
  const { abi: registryAbi } = await artifact('JobRegistry');
  const registration = await transact('register-job', registryNode, buyer, { to: registry,
    data: encodeFunctionData({ abi: registryAbi, functionName: 'register', args: [terms, escrow.address] }) });
  const [job, termsHash] = await Promise.all([
    registryNode.reader.readContract({ address: registry, abi: registryAbi, functionName: 'getJob', args: [terms.jobId] }) as
      Promise<{ termsHash: Hash; escrow: Address }>,
    paymentNode.reader.readContract({ ...escrow, functionName: 'termsHash' }) as Promise<Hash>,
  ]);
  if (job.termsHash !== termsHash || job.escrow.toLowerCase() !== escrow.address.toLowerCase()) {
    throw new Error('The registered terms do not match the Sepolia escrow');
  }
  const prepared = { terms, termsHash, deadlines, registry, escrow: escrow.address, sourceToken: sourceToken.address, input, report,
    decision, deployedTx: escrow.hash, registeredTx: registration.transactionHash };
  await save('prepared.json', prepared).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
  console.log(`Prepared QA job ${terms.jobId} with Sepolia escrow ${escrow.address}`);
}

function exactTransfer(receipt: TransactionReceipt, from: Address, to: Address, value: bigint) {
  const rows = transfersFromReceipt(receipt).filter((row) => row.token.toLowerCase() === token.toLowerCase() &&
    row.from.toLowerCase() === from.toLowerCase() && row.to.toLowerCase() === to.toLowerCase() &&
    BigInt(row.amountRaw) === value);
  if (rows.length !== 1) throw new Error(`Missing unique USDC Transfer in ${receipt.transactionHash}`);
  return rows[0];
}

function transferRef(transfer: Transfer) {
  return { chainId: BigInt(sepolia.id), txHash: transfer.txHash, logIndex: BigInt(transfer.logIndex) };
}

async function savedAttribution(policy: QaFundingPolicy) {
  const saved = await read('hsp-funding-attribution.json');
  if (saved) return checkQaAttribution(saved, policy);
  const legacySafe = await read<Record<string, unknown>>('hsp-attributed.json');
  if (legacySafe) {
    const transfer = object(legacySafe.transfer, 'prior HSP transfer');
    if (transfer.txHash !== legacySafe.txHash) throw new Error('Prior HSP transfer refers to another transaction');
    return checkQaAttribution({ ...legacySafe, token: transfer.token, payer: transfer.from, payTo: transfer.to }, policy);
  }
  const legacyFinal = await read<HspOrder & { txHash: Hash }>('funding-final.json');
  if (legacyFinal) {
    return checkQaAttribution({ ...legacyFinal, paymentRequestId: legacyFinal.requestId, merchant: policy.merchant,
      jobId: policy.jobId, chainId: policy.chainId, hspStatus: 'payment-finalized', attributionVerified: true,
      token: policy.token, payer: policy.payer, payTo: policy.payTo }, policy);
  }
}

async function verifyJobFunding(registryNode: QaNode, paymentNode: QaNode, wait: boolean) {
  const job = await read<Prepared>('prepared.json');
  if (!job) throw new Error('Prepare the escrow before checking the HSP order');
  const { escrow, terms, termsHash, deadlines, input } = job;
  if (terms.principal !== principal.toString() || terms.inputHash !== hashJson(normalizeInput(input))) {
    throw new Error('The prepared job does not match the QA price or input');
  }
  const [{ abi: registryAbi }, { abi: escrowAbi }] = await Promise.all([artifact('JobRegistry'), artifact('JobEscrow')]);
  const registered = await registryNode.reader.readContract({ address: registry, abi: registryAbi,
    functionName: 'getJob', args: [terms.jobId] }) as { termsHash: Hash; escrow: Address; terms: {
      buyer: Address; provider: Address; verifier: Address; paymentChainId: bigint; token: Address;
      principal: bigint; inputHash: Hash; fundBy: bigint; refundAfter: bigint;
    } };
  const escrowTermsHash = await paymentNode.reader.readContract({ address: escrow, abi: escrowAbi, functionName: 'termsHash' });
  const agreed = registered.terms;
  if (registered.termsHash !== termsHash || escrowTermsHash !== termsHash || registered.escrow.toLowerCase() !== escrow.toLowerCase() ||
      agreed.buyer.toLowerCase() !== terms.buyer.toLowerCase() || agreed.provider.toLowerCase() !== terms.provider.toLowerCase() ||
      agreed.verifier.toLowerCase() !== terms.verifier.toLowerCase() || agreed.paymentChainId !== BigInt(sepolia.id) ||
      agreed.token.toLowerCase() !== token.toLowerCase() || agreed.principal !== principal ||
      agreed.inputHash !== terms.inputHash || agreed.fundBy !== BigInt(deadlines.fundBy) || agreed.refundAfter !== BigInt(deadlines.refundAfter)) {
    throw new Error('Live job terms differ from the prepared escrow');
  }

  const order = await read<HspOrder>('../ptp-jobescrow-qa-01.json');
  const attempt = await read<{ flowId: string; authorizedRaw: string }>('../ptp-jobescrow-qa-01.submitting');
  if (!order || !attempt) throw new Error('The approved HSP payment for this job has not been submitted');
  if (order.flowId !== attempt.flowId || !/^\d{7}$/.test(attempt.authorizedRaw)) throw new Error('Unexpected HSP payment attempt');
  const authorized = BigInt(attempt.authorizedRaw);
  if (authorized < principal || authorized > 2n * principal) throw new Error('HSP payment is outside the QA test amount');

  const policy: QaFundingPolicy = {
    chainId: sepolia.id, payer: terms.buyer.toLowerCase() as Address, payTo: escrow.toLowerCase() as Address,
    token: token.toLowerCase() as Address, maxAuthorizationRaw: attempt.authorizedRaw, paymentRequestId: order.requestId,
    flowId: order.flowId, merchant: 'ProofThenPay', jobId: terms.jobId, authorized, fundBy: agreed.fundBy,
  };
  const funding = await verifyHspFunding(paymentNode, policy, wait);
  return { job, registryAbi, escrowAbi, funding, authorized };
}

async function verifyHspFunding(paymentNode: QaNode, policy: QaFundingPolicy, wait: boolean) {
  const terminalFile = 'hsp-funding-terminal.json';
  if (await read(terminalFile)) throw new Error('HSP previously reported a terminal failure for this order');
  let cached = await savedAttribution(policy);
  const backup = createPublicClient({ chain: sepolia,
    transport: http('https://ethereum-sepolia-rpc.publicnode.com', { timeout: 12_000, retryCount: 1 }) });
  const deadline = Date.now() + 30 * 60_000;
  const hsp = await connectHsp();
  try {
    do {
      let gatewayError: number | undefined;
      const reply = await hsp.call('query_payment', { flow_id: policy.flowId, expected_merchant_name: policy.merchant })
        .catch((error: unknown) => {
          if (!(error instanceof HspToolError) || error.gatewayCode !== 30001 || !cached) throw error;
          gatewayError = error.gatewayCode;
          return undefined;
        });
      const status = reply && qaGatewayPaymentStatus(reply);
      if (status && /^payment-(?:failed|rejected|expired|cancelled|canceled|invalid)$/.test(status)) {
        await replaceRecord(terminalFile, { flowId: policy.flowId, status });
        throw new Error(`HSP reported ${status}; settlement stopped`);
      }
      const observed = reply && qaAttributionFromHsp(reply, policy);
      if (observed) {
        if (cached && cached.txHash !== observed.txHash) throw new Error('HSP reported a different transaction for this order');
        if (cached?.hspStatus !== observed.hspStatus) {
          await replaceRecord('hsp-funding-attribution.json', { ...observed, attributionVerified: true,
            token: policy.token, payer: policy.payer, payTo: policy.payTo });
        }
        cached = observed;
      }
      const attribution = observed ?? (gatewayError === 30001 ? cached : undefined);
      if (attribution) {
        const proof = await confirmQaFunding([paymentNode.reader, backup], attribution.txHash, policy);
        if (proof) {
          if (await read(terminalFile)) throw new Error('HSP reported a terminal failure for this order');
          const verified = { attribution, ...proof, gatewayError };
          await replaceRecord('funding-verification.json', verified);
          return verified;
        }
      }
      if (wait) await delay(20_000);
    } while (wait && Date.now() < deadline);
    throw new Error('Awaiting HSP attribution and finalized funding on both Sepolia RPCs');
  } finally {
    await hsp.close();
  }
}

async function settle(registryNode: QaNode, paymentNode: QaNode, { buyer, provider, verifier }: Roles) {
  const { job, registryAbi, escrowAbi, funding, authorized } = await verifyJobFunding(registryNode, paymentNode, true);
  const { escrow, terms, termsHash, deadlines, input, report } = job;
  if (terms.buyer !== buyer.address || terms.provider !== provider.address || terms.verifier !== verifier.address) {
    throw new Error('The prepared job does not match the QA accounts');
  }
  const { attribution, transfer: deposit, gatewayError } = funding;
  const payment = { flowId: attribution.flowId, requestId: attribution.paymentRequestId, txHash: attribution.txHash };
  const decision = await verifyReport(input, report, rpcTransferReader(registryNode.reader));
  if (!decision.passed) throw new Error('The live receipt check rejected the prepared provider report');

  const registryCall = (name: string, account: PrivateKeyAccount, args: readonly unknown[]) => transact(name, registryNode, account,
    { to: registry, data: encodeFunctionData({ abi: registryAbi, functionName: name, args }) });
  const funded = await registryCall('recordFunding', verifier, [terms.jobId, transferRef(deposit)]);
  const submitted = await registryCall('submitReport', provider, [terms.jobId, decision.reportHash]);
  const decided = await registryCall('recordDecision', verifier, [terms.jobId, decision.reportHash, decision.checksHash, true]);
  const event = parseAbiItem('event DeliveryVerified(bytes32 indexed jobId, bytes32 indexed reportHash, bytes32 checksHash)');
  const verified = parseEventLogs({ abi: [event], logs: decided.logs, strict: true }).find((log) =>
    log.address.toLowerCase() === registry.toLowerCase() && log.args.jobId === terms.jobId &&
    log.args.reportHash === decision.reportHash && log.args.checksHash === decision.checksHash);
  if (!verified) throw new Error('Expected the HSK DeliveryVerified event');
  const decisionRef = keccak256(encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'uint256' }],
    [BigInt(hsk.id), registry, decided.transactionHash, BigInt(verified.logIndex)],
  ));
  const validUntil = BigInt(deadlines.refundAfter);
  const signature = await verifier.signTypedData({
    domain: { name: 'ProofThenPay Escrow', version: '1', chainId: sepolia.id, verifyingContract: escrow },
    types: { ReleaseApproval: [
      { name: 'jobId', type: 'bytes32' }, { name: 'termsHash', type: 'bytes32' }, { name: 'reportHash', type: 'bytes32' },
      { name: 'decisionRef', type: 'bytes32' }, { name: 'validUntil', type: 'uint64' },
    ] },
    primaryType: 'ReleaseApproval',
    message: { jobId: terms.jobId, termsHash, reportHash: decision.reportHash, decisionRef, validUntil },
  });
  const released = await transact('release', paymentNode, buyer, { to: escrow, data: encodeFunctionData({
    abi: escrowAbi, functionName: 'release', args: [decision.reportHash, decisionRef, validUntil, signature],
  }) });
  const payout = exactTransfer(released, escrow, provider.address, principal);
  const recorded = await registryCall('recordSettlement', verifier, [terms.jobId, false, transferRef(payout)]);
  let residual: Transfer | undefined;
  if (authorized > principal) {
    const swept = await transact('sweepResidual', paymentNode, buyer, { to: escrow,
      data: encodeFunctionData({ abi: escrowAbi, functionName: 'sweepResidual' }) });
    residual = exactTransfer(swept, escrow, buyer.address, authorized - principal);
  }
  const [end, escrowState, balance] = await Promise.all([
    registryNode.reader.readContract({ address: registry, abi: registryAbi, functionName: 'getJob', args: [terms.jobId] }) as
      Promise<{ state: number }>,
    paymentNode.reader.readContract({ address: escrow, abi: escrowAbi, functionName: 'state' }),
    paymentNode.reader.readContract({ address: token, abi: parseAbi(['function balanceOf(address) view returns (uint256)']),
      functionName: 'balanceOf', args: [escrow] }),
  ]);
  if (Number(end.state) !== 6 || Number(escrowState) !== 1 || balance !== 0n) throw new Error('Expected settled job with empty escrow');
  const evidence = { jobId: terms.jobId, registry, escrow, payment, deposit, payout, residual, decision,
    fundingFinality: { mode: 'sepolia-finalized', hspStatus: attribution.hspStatus, gatewayError },
    fundingRecordedTx: funded.transactionHash, reportTx: submitted.transactionHash, decisionTx: decided.transactionHash,
    settlementRecordedTx: recorded.transactionHash };
  await save('settled.json', evidence).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
  console.log(`Settled QA job ${terms.jobId}; provider payout ${payout.txHash}`);
}
