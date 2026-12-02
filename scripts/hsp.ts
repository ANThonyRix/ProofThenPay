import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createPublicClient, http, parseAbi, type TypedDataDefinition } from 'viem';
import { address, checkQuote, connectHsp, field, finalizedTransferHash, object, type JsonObject, type QuotePolicy } from '../app/hsp.ts';
import { transfersFromReceipt } from '../app/evidence.ts';
import { readQaWallet } from '../app/qa-wallet.ts';

const help = 'Usage: npm run hsp -- doctor [checkout.local.json] | tools | config | create <checkout.local.json> | pay <checkout.local.json> | status <checkout.local.json>';
const [command, configPath] = process.argv.slice(2);
if (command === '--help' || !command) {
  console.log(help);
  process.exit(0);
}
if (!['doctor', 'tools', 'config', 'create', 'pay', 'status'].includes(command)) throw new Error(help);

type Checkout = QuotePolicy & { jobId: string; merchant: string; rpc: string; cart: JsonObject; minimumCreditRaw: string };

async function checkout(): Promise<Checkout> {
  if (!configPath) throw new Error(help);
  const data = object(JSON.parse(await readFile(configPath, 'utf8')), 'checkout file');
  const jobId = field(data, 'jobId');
  const chainId = Number(data.chainId);
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(jobId)) throw new Error('Invalid checkout jobId');
  if (![133, 84532, 11155111].includes(chainId)) throw new Error('Only HSK, Base and Ethereum QA testnets are supported');
  const rpc = field(data, 'rpc');
  if (new URL(rpc).protocol !== 'https:') throw new Error('The QA RPC URL must use HTTPS');
  const cap = field(data, 'maxAuthorizationRaw');
  if (!/^\d{1,78}$/.test(cap) || BigInt(cap) <= 0n || BigInt(cap) >= 2n ** 256n) throw new Error('Invalid QA authorization cap');
  const minimumCreditRaw = field(data, 'minimumCreditRaw');
  if (!/^\d{1,78}$/.test(minimumCreditRaw) || BigInt(minimumCreditRaw) <= 0n || BigInt(minimumCreditRaw) > BigInt(cap)) {
    throw new Error('Invalid minimum QA credit');
  }
  const payer = address(data, 'payer');
  const payTo = address(data, 'payTo');
  if (payer === payTo) throw new Error('The payer and recipient must differ');
  return {
    jobId, chainId, payer, payTo, rpc, token: address(data, 'token'), maxAuthorizationRaw: cap,
    merchant: field(data, 'merchant'), cart: object(data.cart, 'HSP Cart Mandate'), paymentRequestId: '', minimumCreditRaw,
  };
}

async function approve(message: string) {
  if (!stdin.isTTY) throw new Error('HSP payment actions require an interactive terminal');
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    if ((await rl.question(`${message}\nType YES to approve: `)).trim() !== 'YES') throw new Error('HSP action declined');
  } finally {
    rl.close();
  }
}

if (command === 'doctor') {
  let walletAddress: string | undefined;
  try { walletAddress = readQaWallet().address; } catch { /* The test wallet is optional during preflight. */ }
  const draftSaved = await access('.data/hsp/allowlist-request.txt').then(() => true, () => false);
  const config = configPath ? await checkout() : undefined;
  const walletMatchesCheckout = walletAddress && config
    ? walletAddress.toLowerCase() === config.payer
    : null;
  console.log(JSON.stringify({
    mode: 'local-preflight',
    allowlistConfirmedByOperator: process.env.HSP_QA_ALLOWLISTED === '1',
    allowlistDraftSaved: draftSaved,
    qaWalletReady: !!walletAddress,
    checkoutValidated: !!config,
    walletMatchesCheckout,
  }, null, 2));
  process.exit(0);
}

type Order = { flowId: string; requestId: string; policy: string };
const hsp = await connectHsp();
try {
  if (command === 'tools') {
    console.log(JSON.stringify(hsp.tools.map(({ name, inputSchema }) => ({ name, inputSchema })), null, 2));
  } else if (command === 'config') {
    console.log(JSON.stringify(await hsp.call('get_chain_config'), null, 2));
  } else {
    const config = await checkout();
    const directory = '.data/hsp';
    const reference = `${directory}/${config.jobId}`;
    const policy = JSON.stringify([config.chainId, config.token, config.payer, config.payTo, config.merchant,
      config.maxAuthorizationRaw, config.minimumCreditRaw]);
    const client = createPublicClient({ transport: http(config.rpc) });
    if (await client.getChainId() !== config.chainId) throw new Error('The payment RPC is on the wrong network');
    const status = async (order: Order) => hsp.call('query_payment', { flow_id: order.flowId, expected_merchant_name: config.merchant });

    if (command === 'create') {
      await approve(`Team: ${config.merchant}`);
      await approve(`Recipient: ${config.payTo}`);
      await approve(`Payer: ${config.payer}\nChain: ${config.chainId}\nToken: ${config.token}\nCart: ${JSON.stringify(config.cart)}`);
      await mkdir(directory, { recursive: true });
      await writeFile(`${reference}.creating`, 'Order creation started. Reconcile with HSP before retrying.\n', { flag: 'wx' });
      const result = await hsp.call('create_order', { merchant_name: config.merchant, pay_to: config.payTo, cart_mandate: config.cart });
      const order = { flowId: field(result, 'flow_id'), requestId: field(result, 'payment_request_id'), policy };
      await writeFile(`${reference}.json`, JSON.stringify(order), { flag: 'wx' });
      console.log(`Order created: ${order.flowId}`);
    } else {
      const order = JSON.parse(await readFile(`${reference}.json`, 'utf8')) as Order;
      if (order.policy !== policy) throw new Error('The checkout terms have changed');
      config.paymentRequestId = order.requestId;
      if (command === 'pay') {
        const wallet = readQaWallet();
        if (wallet.address.toLowerCase() !== config.payer) throw new Error('The selected signing wallet is not the payer');
        if (await readFile(`${reference}.submitting`).then(() => true, (error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
          return false;
        })) throw new Error('Payment already attempted. Use status to recover the same order.');
        const quote = await hsp.call('prepare_payment', { flow_id: order.flowId, payer: config.payer, protocol: 'eip3009' });
        const checked = checkQuote(quote, config);
        if (checked.total < BigInt(config.minimumCreditRaw)) throw new Error('The quote cannot cover the agreed amount');
        const balance = await client.readContract({
          abi: parseAbi(['function balanceOf(address account) view returns (uint256)']),
          address: config.token, functionName: 'balanceOf', args: [config.payer],
        });
        if (balance < checked.total) throw new Error('Insufficient QA token balance');
        const summary = `Payer: ${config.payer}\nRecipient: ${config.payTo}\nRaw token authorization: ${checked.total}\nChain: ${config.chainId}`;
        await approve(`Sign HSP authorization\n${summary}`);
        checkQuote(quote, config);
        const signature = await wallet.signTypedData(checked.typedData as unknown as TypedDataDefinition);
        const finalized = await hsp.call('finalize_payment', {
          signature, payment_payload: quote.payment_payload,
          payment_mandate_contents: quote.payment_mandate_contents, cart_hash: quote.cart_hash,
        });
        if (!finalized.payment_mandate_json) throw new Error('HSP did not return a finalized mandate');
        await approve(`Submit signed HSP QA payment\n${summary}`);
        checkQuote(quote, config);
        await writeFile(`${reference}.submitting`, JSON.stringify({ flowId: order.flowId, authorizedRaw: checked.total.toString() }), { flag: 'wx' });
        await hsp.call('submit_payment', { payment_mandate_json: finalized.payment_mandate_json });
        console.log(`Submitted order ${order.flowId}. Use status to check confirmation.`);
      } else {
        const reply = await status(order);
        const hash = finalizedTransferHash(reply, config);
        const result: JsonObject = { flowId: order.flowId, paymentRequestId: order.requestId, hsp: reply };
        if (hash) {
          const attempt = object(JSON.parse(await readFile(`${reference}.submitting`, 'utf8')), 'submission attempt');
          if (field(attempt, 'flowId') !== order.flowId) throw new Error('Submission attempt belongs to a different order');
          const authorized = BigInt(field(attempt, 'authorizedRaw'));
          const receipt = await client.getTransactionReceipt({ hash });
          const transfers = transfersFromReceipt(receipt).filter((row) => row.token.toLowerCase() === config.token &&
            row.from.toLowerCase() === config.payer && row.to.toLowerCase() === config.payTo);
          if (transfers.length !== 1) throw new Error('Cannot identify one matching ERC-20 payment log');
          const credited = BigInt(transfers[0].amountRaw);
          if (credited < BigInt(config.minimumCreditRaw) || credited > authorized) {
            throw new Error('The credited transfer does not match the authorized payment range');
          }
          result.verifiedTransfer = { ...transfers[0], chainId: config.chainId };
        }
        console.log(JSON.stringify(result, null, 2));
      }
    }
  }
} finally {
  await hsp.close();
}
