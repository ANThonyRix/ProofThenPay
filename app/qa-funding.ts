import { isHash, TransactionReceiptNotFoundError, type Hash, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import { transfersFromReceipt } from './evidence.ts';
import { address, field, object, type JsonObject, type QuotePolicy } from './hsp.ts';

export type QaFundingPolicy = QuotePolicy & { flowId: string; merchant: string; jobId: Hash; authorized: bigint; fundBy: bigint };
export type QaAttribution = {
  flowId: string;
  paymentRequestId: string;
  merchant: string;
  jobId: Hash;
  chainId: number;
  txHash: Hash;
  hspStatus: 'payment-safe' | 'payment-finalized';
};

export function checkQaAttribution(value: unknown, policy: QaFundingPolicy): QaAttribution {
  const data = object(value, 'QA funding attribution');
  const { txHash, hspStatus } = data;
  if (policy.chainId !== sepolia.id || data.chainId !== policy.chainId || data.flowId !== policy.flowId ||
      data.paymentRequestId !== policy.paymentRequestId || data.merchant !== policy.merchant || data.jobId !== policy.jobId ||
      data.attributionVerified !== true || typeof txHash !== 'string' || !isHash(txHash) ||
      (hspStatus !== 'payment-safe' && hspStatus !== 'payment-finalized') ||
      address(data, 'token') !== policy.token || address(data, 'payer') !== policy.payer || address(data, 'payTo') !== policy.payTo) {
    throw new Error('HSP attribution does not match this Sepolia escrow order');
  }
  return { flowId: policy.flowId, paymentRequestId: policy.paymentRequestId, merchant: policy.merchant,
    jobId: policy.jobId, chainId: policy.chainId, txHash, hspStatus };
}

export function qaAttributionFromHsp(response: JsonObject, policy: QaFundingPolicy): QaAttribution | undefined {
  const reply = object(response.data ?? response, 'HSP payment status');
  if (!reply.payment) return undefined;
  const payment = object(reply.payment, 'HSP payment');
  if (payment.status !== 'payment-safe' && payment.status !== 'payment-finalized') return undefined;
  const chain = payment.chain ?? `eip155:${payment.chain_id}`;
  if (chain !== `eip155:${policy.chainId}` || (payment.chain_id !== undefined && String(payment.chain_id) !== String(policy.chainId))) {
    throw new Error('HSP attributed the payment to a different chain');
  }
  return checkQaAttribution({
    flowId: reply.flow_id, paymentRequestId: reply.payment_request_id, merchant: reply.merchant_name, jobId: policy.jobId,
    chainId: policy.chainId, attributionVerified: reply.attribution_verified, txHash: payment.tx_signature,
    hspStatus: payment.status, token: payment.token_address, payer: payment.payer_address, payTo: payment.to_pay_address,
  }, policy);
}

type FundingRpc = Pick<PublicClient, 'getBlock' | 'getChainId' | 'getTransactionReceipt'>;

async function finalizedDeposit(rpc: FundingRpc, hash: Hash, policy: QaFundingPolicy) {
  const [chainId, receipt, finalized] = await Promise.all([
    rpc.getChainId(),
    rpc.getTransactionReceipt({ hash }).catch((error: unknown) => {
      if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
      return undefined;
    }),
    rpc.getBlock({ blockTag: 'finalized' }),
  ]);
  if (chainId !== sepolia.id || chainId !== policy.chainId) throw new Error('Unexpected funding RPC chain');
  if (!receipt || receipt.blockNumber > finalized.number) return undefined;
  if (receipt.transactionHash !== hash) throw new Error('Funding receipt refers to another transaction');
  const canonical = await rpc.getBlock({ blockNumber: receipt.blockNumber });
  if (canonical.hash !== receipt.blockHash || canonical.number !== receipt.blockNumber) throw new Error('Funding block is not canonical');
  if (canonical.timestamp > policy.fundBy) throw new Error('Funding missed the escrow deadline');
  const transfers = transfersFromReceipt(receipt).filter((row) => row.token.toLowerCase() === policy.token &&
    row.from.toLowerCase() === policy.payer && row.to.toLowerCase() === policy.payTo);
  if (transfers.length !== 1 || BigInt(transfers[0].amountRaw) !== policy.authorized) {
    throw new Error('Finalized funding does not match the approved USDC transfer');
  }
  return { transfer: transfers[0], blockHash: receipt.blockHash, blockNumber: receipt.blockNumber, finalizedBlock: finalized.number };
}

export async function confirmQaFunding(rpcs: readonly [FundingRpc, FundingRpc], txHash: Hash, policy: QaFundingPolicy) {
  const [first, second] = await Promise.all(rpcs.map((rpc) => finalizedDeposit(rpc, txHash, policy)));
  if (!first || !second) return undefined;
  if (first.blockHash !== second.blockHash || first.blockNumber !== second.blockNumber ||
      first.transfer.logIndex !== second.transfer.logIndex) throw new Error('Sepolia RPCs disagree on the finalized transfer');
  return { transfer: first.transfer, blockHash: first.blockHash, blockNumber: first.blockNumber,
    finalizedBlocks: [first.finalizedBlock, second.finalizedBlock] };
}

export function qaGatewayPaymentStatus(response: JsonObject) {
  const reply = object(response.data ?? response, 'HSP payment status');
  if (reply.payment) return field(object(reply.payment, 'HSP payment'), 'status');
  return typeof reply.status === 'string' ? reply.status : undefined;
}
