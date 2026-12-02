import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { isAddress, isHash, type Address, type Hash } from 'viem';

export const hspToolNames = [
  'get_chain_config', 'create_order', 'get_order', 'prepare_payment',
  'finalize_payment', 'estimate_fee', 'submit_payment', 'query_payment',
] as const;

export type HspTool = (typeof hspToolNames)[number];
export type JsonObject = Record<string, unknown>;

export class HspToolError extends Error {
  readonly gatewayCode?: number;

  constructor(tool: HspTool, gatewayCode?: number) {
    super(`HSP tool failed: ${tool}${gatewayCode === undefined ? '' : ` (gateway code ${gatewayCode})`}`);
    this.name = 'HspToolError';
    this.gatewayCode = gatewayCode;
  }
}

export function object(value: unknown, name: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${name}`);
  return value as JsonObject;
}

export function field(data: JsonObject, key: string): string {
  const value = data[key];
  if (typeof value !== 'string' || !value.trim() || value.length > 1024) throw new Error(`Invalid ${key}`);
  return value;
}

export function address(data: JsonObject, key: string): Address {
  const value = field(data, key);
  if (!isAddress(value, { strict: false })) throw new Error(`Invalid ${key} address`);
  return value.toLowerCase() as Address;
}

function raw(value: unknown): bigint {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value) || BigInt(value) >= 2n ** 256n) {
    throw new Error('Expected an exact raw amount as a decimal string');
  }
  return BigInt(value);
}

export type QuotePolicy = {
  chainId: number;
  token: Address;
  payer: Address;
  payTo: Address;
  maxAuthorizationRaw: string;
  paymentRequestId: string;
};

export function checkQuote(quote: JsonObject, policy: QuotePolicy, now = Date.now()) {
  const typedData = object(quote.eip712, 'typed data');
  const domain = object(typedData.domain, 'typed data domain');
  const message = object(typedData.message, 'typed data message');
  const expiresAt = Date.parse(field(quote, 'quote_expires_at'));
  if (!Number.isFinite(expiresAt) || expiresAt <= now) throw new Error('HSP quote is expired');
  if (typedData.primaryType !== 'TransferWithAuthorization') throw new Error('Only EIP-3009 QA quotes are supported');
  const quoteChainId = typeof domain.chainId === 'string' && /^0x[0-9a-f]{1,64}$/i.test(domain.chainId)
    ? BigInt(domain.chainId).toString()
    : String(domain.chainId);
  if (quoteChainId !== String(policy.chainId) || address(domain, 'verifyingContract') !== policy.token) {
    throw new Error('The quote contains the wrong chain or token');
  }
  if (address(message, 'from') !== policy.payer || address(message, 'to') !== policy.payTo ||
      address(quote, 'payer') !== policy.payer || address(quote, 'pay_to') !== policy.payTo) {
    throw new Error('The quote contains the wrong payer or recipient');
  }
  const total = raw(quote.token_total_raw);
  if (total <= 0n || total !== raw(message.value) || total > raw(policy.maxAuthorizationRaw)) {
    throw new Error('The quote amount differs or exceeds the approved limit');
  }
  if (field(quote, 'payment_request_id') !== policy.paymentRequestId) throw new Error('The quote is for a different order');
  const timestamp = BigInt(Math.floor(now / 1000));
  if (raw(message.validAfter) >= timestamp || raw(message.validBefore) <= timestamp || !isHash(field(message, 'nonce'))) {
    throw new Error('The EIP-3009 authorization is outside its validity window');
  }
  const types = object(typedData.types, 'typed data types');
  const transferFields = types.TransferWithAuthorization;
  const expectedFields = ['from:address', 'to:address', 'value:uint256', 'validAfter:uint256', 'validBefore:uint256', 'nonce:bytes32'];
  if (!Array.isArray(transferFields) || transferFields.length !== expectedFields.length ||
      transferFields.some((entry, index) => {
        const item = object(entry, 'EIP-3009 type field');
        return `${item.name}:${item.type}` !== expectedFields[index];
      })) throw new Error('The quote uses an unexpected EIP-3009 type');
  return { typedData, total, expiresAt };
}

export function finalizedTransferHash(reply: JsonObject, policy: QuotePolicy): Hash | undefined {
  if (reply.attribution_verified !== true || !reply.payment) return undefined;
  const payment = object(reply.payment, 'payment');
  if (payment.status !== 'payment-finalized') return undefined;
  const hash = field(payment, 'tx_signature');
  const chain = payment.chain ?? `eip155:${payment.chain_id}`;
  if (!isHash(hash) || chain !== `eip155:${policy.chainId}` ||
      (payment.chain_id !== undefined && String(payment.chain_id) !== String(policy.chainId)) ||
      address(payment, 'payer_address') !== policy.payer || address(payment, 'to_pay_address') !== policy.payTo) {
    throw new Error('The finalized payment does not match this order');
  }
  return hash;
}

export async function connectHsp() {
  if (process.env.HSP_QA_ALLOWLISTED !== '1') {
    throw new Error('Set HSP_QA_ALLOWLISTED=1 only after HSP Operations confirms your public IP');
  }
  return connectHspTransport(new StreamableHTTPClientTransport(new URL('https://mcp-qa.hashkeymerchant.com/')));
}

export async function connectHspTransport(transport: Transport) {
  const client = new Client({ name: 'proof-then-pay', version: '0.1.0' });
  try {
    await client.connect(transport);
    const tools: Awaited<ReturnType<Client['listTools']>>['tools'] = [];
    let cursor: string | undefined;
    do {
      const result = await client.listTools(cursor ? { cursor } : undefined);
      tools.push(...result.tools);
      cursor = result.nextCursor;
    } while (cursor);
    const missing = hspToolNames.filter((name) => !tools.some((tool) => tool.name === name));
    if (missing.length) throw new Error(`Missing HSP tools: ${missing.join(', ')}`);

    async function call(name: HspTool, args: JsonObject = {}): Promise<JsonObject> {
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 25_000 });
      const content = Array.isArray(result.content) ? result.content : [];
      const text = content.find((entry) => entry.type === 'text');
      if (result.isError) {
        const code = /^gateway code (\d{1,6}):/i.exec(text?.text?.trim() ?? '')?.[1];
        throw new HspToolError(name, code === undefined ? undefined : Number(code));
      }
      if (result.structuredContent) return object(result.structuredContent, name);
      if (!text || typeof text.text !== 'string') throw new Error(`HSP returned no structured data for ${name}`);
      return object(JSON.parse(text.text), name);
    }
    return { tools, call, close: () => client.close() };
  } catch (error) {
    await client.close();
    throw error;
  }
}
