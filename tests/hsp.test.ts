import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { checkQuote, connectHspTransport, finalizedTransferHash, HspToolError, hspToolNames, type QuotePolicy } from '../app/hsp.ts';

const policy: QuotePolicy = {
  chainId: 11155111,
  token: '0x0000000000000000000000000000000000000001',
  payer: '0x0000000000000000000000000000000000000002',
  payTo: '0x0000000000000000000000000000000000000003',
  maxAuthorizationRaw: '60100', paymentRequestId: 'sample-request',
};
const now = Date.parse('2026-11-27T16:00:00Z');
const fixture = () => ({
  payer: policy.payer, pay_to: policy.payTo, quote_expires_at: '2026-11-27T16:05:00Z',
  token_total_raw: '60002', payment_request_id: policy.paymentRequestId,
  eip712: {
    domain: { chainId: policy.chainId, verifyingContract: policy.token },
    primaryType: 'TransferWithAuthorization',
    types: { TransferWithAuthorization: [
      { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
      { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
    ] },
    message: { from: policy.payer, to: policy.payTo, value: '60002', validAfter: '0', validBefore: String(now / 1000 + 300), nonce: `0x${'1'.repeat(64)}` },
  },
});

test('accepts only an unexpired matching EIP-3009 HSP quote', () => {
  assert.equal(checkQuote(fixture(), policy, now).total, 60002n);
  assert.throws(() => checkQuote(fixture(), policy, now + 300_000), /expired/);
  assert.throws(() => checkQuote(fixture(), { ...policy, chainId: 133 }, now), /wrong chain/);
  assert.throws(() => checkQuote(fixture(), { ...policy, maxAuthorizationRaw: '60000' }, now), /approved limit/);
});

test('checks the HSP hexadecimal EIP-712 chain ID against the selected testnet', () => {
  const quote = fixture();
  const eip712 = { ...quote.eip712, domain: { ...quote.eip712.domain, chainId: '0xaa36a7' } };
  assert.equal(checkQuote({ ...quote, eip712 }, policy, now).total, 60002n);
  eip712.domain.chainId = '0x85';
  assert.throws(() => checkQuote({ ...quote, eip712 }, policy, now), /wrong chain/);
});

test('refuses tampered typed data or another order', () => {
  const quote = fixture();
  quote.eip712.message.to = policy.payer;
  assert.throws(() => checkQuote(quote, policy, now), /wrong payer or recipient/);
  assert.throws(() => checkQuote({ ...fixture(), payment_request_id: 'other' }, policy, now), /different order/);
  const wrongType = fixture();
  wrongType.eip712.types.TransferWithAuthorization[2].type = 'uint128';
  assert.throws(() => checkQuote(wrongType, policy, now), /unexpected/);
});

test('does not count payment-safe or unattributed payments as finalized', () => {
  const hash = `0x${'2'.repeat(64)}`;
  const payment = { status: 'payment-safe', tx_signature: hash, chain_id: policy.chainId, payer_address: policy.payer, to_pay_address: policy.payTo };
  assert.equal(finalizedTransferHash({ attribution_verified: true, payment }, policy), undefined);
  payment.status = 'payment-finalized';
  assert.equal(finalizedTransferHash({ attribution_verified: false, payment }, policy), undefined);
  assert.equal(finalizedTransferHash({ attribution_verified: true, payment }, policy), hash);
});

test('verifies the HSP payment chain from its CAIP-2 identifier', () => {
  const hash = `0x${'2'.repeat(64)}`;
  const payment = { status: 'payment-finalized', tx_signature: hash, chain: 'eip155:11155111',
    payer_address: policy.payer, to_pay_address: policy.payTo };
  const reply = { attribution_verified: true, payment };
  assert.equal(finalizedTransferHash(reply, policy), hash);
  assert.throws(() => finalizedTransferHash({ ...reply, payment: { ...payment, chain_id: 133 } }, policy), /does not match/);
  assert.throws(() => finalizedTransferHash({ ...reply, payment: { ...payment, chain: 'eip155:133' } }, policy), /does not match/);
});

test('runs the QA tool sequence over MCP without outbound network', async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = new Server({ name: 'local-hsp-simulator', version: '0.1.0' }, { capabilities: { tools: {} } });
  const observed: string[] = [];
  const outputs = {
    create_order: { flow_id: 'local-flow', payment_request_id: policy.paymentRequestId },
    prepare_payment: { ...fixture(), payment_payload: { payload: {} }, payment_mandate_contents: {}, cart_hash: 'test' },
    finalize_payment: { payment_mandate_json: { fixture: true } },
    submit_payment: { status: 'payment-submitted' },
    query_payment: { attribution_verified: true, payment: { status: 'payment-safe' } },
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: hspToolNames.map((name) => ({ name, inputSchema: { type: 'object' } })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    observed.push(params.name);
    if (params.name === 'query_payment' && params.arguments?.flow_id === 'unavailable') {
      return { isError: true, content: [{ type: 'text', text: 'gateway code 30001: payment invalid' }] };
    }
    const output = outputs[params.name as keyof typeof outputs];
    if (!output) return { isError: true, content: [{ type: 'text', text: 'Unexpected tool' }] };
    if (params.name === 'submit_payment') assert.deepEqual(params.arguments, { payment_mandate_json: { fixture: true } });
    const content = [{ type: 'text' as const, text: JSON.stringify(output) }];
    return params.name === 'create_order' ? { content } : { content, structuredContent: output };
  });

  await server.connect(serverSide);
  try {
    const gateway = await connectHspTransport(clientSide);
    try {
      const order = await gateway.call('create_order');
      const quote = await gateway.call('prepare_payment', { flow_id: order.flow_id });
      assert.equal(checkQuote(quote, policy, now).total, 60002n);
      const mandate = await gateway.call('finalize_payment', { payment_payload: quote.payment_payload });
      await gateway.call('submit_payment', { payment_mandate_json: mandate.payment_mandate_json });
      const pending = await gateway.call('query_payment', { flow_id: order.flow_id });
      assert.equal(finalizedTransferHash(pending, policy), undefined);
      await assert.rejects(gateway.call('query_payment', { flow_id: 'unavailable' }), (error: unknown) =>
        error instanceof HspToolError && error.gatewayCode === 30001);
      assert.deepEqual(observed, [...Object.keys(outputs), 'query_payment']);
    } finally {
      await gateway.close();
    }
  } finally {
    await server.close();
  }
});
