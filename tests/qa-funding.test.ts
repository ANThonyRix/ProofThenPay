import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, encodeEventTopics, type Hash } from 'viem';
import { transferEvent } from '../app/evidence.ts';
import { confirmQaFunding, qaAttributionFromHsp, type QaFundingPolicy } from '../app/qa-funding.ts';

const txHash = `0x${'1'.repeat(64)}` as Hash;
const blockHash = `0x${'2'.repeat(64)}` as Hash;
const otherBlock = `0x${'3'.repeat(64)}` as Hash;
const policy: QaFundingPolicy = {
  jobId: `0x${'4'.repeat(64)}`, flowId: 'flow', paymentRequestId: 'request', merchant: 'ProofThenPay', chainId: 11155111,
  token: '0x0000000000000000000000000000000000000001', payer: '0x0000000000000000000000000000000000000002',
  payTo: '0x0000000000000000000000000000000000000003', maxAuthorizationRaw: '1000201', authorized: 1000201n, fundBy: 100n,
};

const payment = {
  status: 'payment-safe', tx_signature: txHash, chain: 'eip155:11155111', token_address: policy.token,
  payer_address: policy.payer, to_pay_address: policy.payTo,
};
const reply = { attribution_verified: true, merchant_name: policy.merchant, flow_id: policy.flowId,
  payment_request_id: policy.paymentRequestId, payment };

test('accepts HSP payment-safe only as attribution for the exact order', () => {
  assert.equal(qaAttributionFromHsp({ data: reply }, policy)?.hspStatus, 'payment-safe');
  assert.equal(qaAttributionFromHsp({ ...reply, payment: { ...payment, status: 'payment-included' } }, policy), undefined);
  assert.throws(() => qaAttributionFromHsp({ ...reply, attribution_verified: false }, policy), /does not match/);
  assert.throws(() => qaAttributionFromHsp({ ...reply, payment_request_id: 'another-order' }, policy), /does not match/);
  assert.throws(() => qaAttributionFromHsp({ ...reply, payment: { ...payment, to_pay_address: policy.payer } }, policy), /does not match/);
});

function rpc({ finalized = 10n, hash = blockHash, canonicalHash, amount = policy.authorized,
  timestamp = 90n, chainId = policy.chainId }: { finalized?: bigint; hash?: Hash; canonicalHash?: Hash;
    amount?: bigint; timestamp?: bigint; chainId?: number } = {}) {
  const log = {
    address: policy.token, logIndex: 5,
    topics: encodeEventTopics({ abi: [transferEvent], eventName: 'Transfer', args: { from: policy.payer, to: policy.payTo } }),
    data: encodeAbiParameters([{ type: 'uint256' }], [amount]),
  };
  return {
    getChainId: async () => chainId,
    getTransactionReceipt: async () => ({ status: 'success', transactionHash: txHash, blockHash: hash, blockNumber: 10n, logs: [log] }),
    getBlock: async ({ blockTag }: { blockTag?: string }) => blockTag === 'finalized'
      ? { number: finalized }
      : { hash: canonicalHash ?? hash, number: 10n, timestamp },
  } as unknown as Parameters<typeof confirmQaFunding>[0][number];
}

test('requires the same exact timely transfer in canonical finalized blocks on both Sepolia RPCs', async () => {
  const proof = await confirmQaFunding([rpc(), rpc({ finalized: 11n })], txHash, policy);
  assert.equal(proof?.transfer.amountRaw, policy.authorized.toString());
  assert.deepEqual(proof?.finalizedBlocks, [10n, 11n]);
  assert.equal(await confirmQaFunding([rpc(), rpc({ finalized: 9n })], txHash, policy), undefined);
  await assert.rejects(confirmQaFunding([rpc(), rpc({ canonicalHash: otherBlock })], txHash, policy), /not canonical/);
  await assert.rejects(confirmQaFunding([rpc(), rpc({ hash: otherBlock })], txHash, policy), /RPCs disagree/);
  await assert.rejects(confirmQaFunding([rpc(), rpc({ amount: 1000000n })], txHash, policy), /approved USDC transfer/);
  await assert.rejects(confirmQaFunding([rpc(), rpc({ timestamp: 101n })], txHash, policy), /missed the escrow deadline/);
  await assert.rejects(confirmQaFunding([rpc(), rpc({ chainId: 1 })], txHash, policy), /Unexpected funding RPC chain/);
});
