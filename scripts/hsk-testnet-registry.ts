import { mkdir, readFile, writeFile } from 'node:fs/promises';
import {
  createPublicClient, createWalletClient, defineChain, formatUnits, http, isHash, keccak256,
  parseUnits, type Address, type Hash, type Hex,
} from 'viem';
import { readQaWallet } from '../app/qa-wallet.ts';

const explorer = 'https://testnet-explorer.hskchain.net';
const chain = defineChain({
  id: 133, name: 'HSK Testnet', nativeCurrency: { name: 'HSK', symbol: 'HSK', decimals: 18 },
  rpcUrls: { default: { http: ['https://testnet.hsk.xyz'] } },
  blockExplorers: { default: { name: 'HSK Testnet Explorer', url: explorer } },
  testnet: true,
});
const deploymentPath = '.data/hsp/hsk-testnet-registry.json';
const executionFeeLimit = parseUnits('0.02', 18);
type Deployment = { chainId: number; txHash: Hash; deployer: Address; runtimeHash: Hash };

const transport = http(chain.rpcUrls.default.http[0], { timeout: 10_000, retryCount: 0 });
const reader = createPublicClient({ chain, transport });

async function deploymentRecord(): Promise<Deployment | undefined> {
  try {
    const record = JSON.parse(await readFile(deploymentPath, 'utf8')) as Deployment;
    if (record.chainId !== chain.id || !isHash(record.txHash) || !isHash(record.runtimeHash)) {
      throw new Error('Invalid recorded HSK testnet transaction');
    }
    return record;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function confirm(record: Deployment) {
  const receipt = await reader.waitForTransactionReceipt({ hash: record.txHash, timeout: 45_000, confirmations: 2 });
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error('HSK testnet registry deployment reverted');
  const code = await reader.getBytecode({ address: receipt.contractAddress });
  if (!code || keccak256(code) !== record.runtimeHash || receipt.from.toLowerCase() !== record.deployer.toLowerCase()) {
    throw new Error('Deployed registry does not match the expected bytecode or signer');
  }

  const result = {
    ...record,
    contract: receipt.contractAddress,
    block: receipt.blockNumber.toString(),
    executionFeeHsk: formatUnits(receipt.gasUsed * receipt.effectiveGasPrice, 18),
    contractUrl: `${explorer}/address/${receipt.contractAddress}`,
    transactionUrl: `${explorer}/tx/${record.txHash}`,
  };
  console.log(JSON.stringify(result, null, 2));
}

const flag = process.argv[2];
if (flag && flag !== '--broadcast') throw new Error('Usage: npm run registry:testnet -- [--broadcast]');
if (await reader.getChainId() !== chain.id) throw new Error('Refusing to run outside HSK testnet chain 133');
const existing = await deploymentRecord();
if (existing) {
  await confirm(existing);
} else {
  const deployer = readQaWallet();
  const artifact = JSON.parse(await readFile(new URL('../out/JobRegistry.sol/JobRegistry.json', import.meta.url), 'utf8')) as {
    bytecode: { object: Hex }; deployedBytecode: { object: Hex };
  };
  const wallet = createWalletClient({ account: deployer, chain, transport });
  const request = await wallet.prepareTransactionRequest({ data: artifact.bytecode.object, value: 0n });
  const price = request.maxFeePerGas ?? request.gasPrice;
  if (request.gas === undefined || price === undefined) throw new Error('Unable to quote testnet execution gas');
  const balance = await reader.getBalance({ address: deployer.address });
  const executionFee = request.gas * price;
  console.log(JSON.stringify({
    chainId: chain.id, deployer: deployer.address, gas: request.gas.toString(),
    nativeBalanceHsk: formatUnits(balance, 18), maxExecutionFeeHsk: formatUnits(executionFee, 18),
    broadcast: flag === '--broadcast',
  }, null, 2));
  if (executionFee > executionFeeLimit || executionFee >= balance) {
    throw new Error('HSK testnet registry deployment exceeds the execution budget or available balance');
  }
  if (flag === '--broadcast') {
    const signed = await wallet.signTransaction(request);
    const record = { chainId: chain.id, txHash: keccak256(signed), deployer: deployer.address,
      runtimeHash: keccak256(artifact.deployedBytecode.object) };
    await mkdir('.data/hsp', { recursive: true });
    await writeFile(deploymentPath, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
    await wallet.sendRawTransaction({ serializedTransaction: signed });
    await confirm(record);
  }
}
