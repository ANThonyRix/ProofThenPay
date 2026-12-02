import { BaseError, formatUnits, parseUnits, recoverTypedDataAddress, TransactionReceiptNotFoundError, type Address, type EIP1193Provider, type Hash } from 'viem';
import { hashJson, hashReport, rpcTransferReader, verifyReport, type JobInput, type Transfer } from '../evidence.ts';
import {
  address, confirmEscrow, deployEscrow, draftTerms, escrow, hash, hasWalletError, paymentChain, paymentClient, paymentReceipt, proofOfTransfer,
  readJob, registry, registryChain, registryClient, releaseApproval, states, usdc, validatedInput, walletOn,
  type Job, type Network, type Terms,
} from './chain.ts';

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => element<HTMLButtonElement>(id);
const walletSelect = element<HTMLSelectElement>('wallet-provider');
const readTransfers = rpcTransferReader({ getChainId: paymentClient.getChainId,
  getTransactionReceipt: ({ hash }) => paymentReceipt(hash) });
async function paymentReader(input: JobInput) {
  for (let attempt = 0; ; attempt++) {
    try { return await readTransfers(input); }
    catch (error) {
      if (!(error instanceof TransactionReceiptNotFoundError) || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
  }
}
const sample = [
  '0x887e49b8886a39475af2f370c2e1c5e257e7148d832d3d2dd0aa9decd30e7b95 158',
  '0x499fa91931d2b256576f608ef492eaf56eb6b2ee481ca07b9f4339d885725791 83',
  '0x97d10d19bbd44f1b4a5ae60a9f32fd46368e4554434ed78d8b98a61ef2b0d506 189',
];

type Step = 'deploy' | 'register' | 'fund' | 'accept' | 'submit' | 'verify' | 'release' | 'refund' | 'record' | 'sweep';
type Transaction = { step: Step; chainId: number; hash: Hash };
type Session = {
  input?: JobInput; terms?: Terms; escrow?: Address; pending?: Transaction; last?: Transaction;
  funding?: Hash; decision?: Hash; settlement?: Hash; report?: Transfer[];
};
const savedFields = ['registryChainId', 'paymentChainId', 'principal', 'fundBy', 'deliverBy', 'refundAfter'];
const asJson = (value: unknown) => JSON.stringify(value, (_, field) => typeof field === 'bigint' ? field.toString() : field);
const key = (id: Hash) => `proofthenpay-testnet:${id}`;
function recalled(id: Hash): Session {
  const data = localStorage.getItem(key(id));
  return data ? JSON.parse(data, (field, value) => savedFields.includes(field) ? BigInt(value) : value) : {};
}

let activeId: Hash | undefined;
let session: Session = {};
let job: Job | undefined;
let mode: number | undefined;
let chainTime = 0n;
let balance = 0n;
let busy = false;
let selectedWallet: EIP1193Provider | undefined;
let account: Address | undefined;
let networkId: number | undefined;
let releaseWalletListeners: (() => void) | undefined;
const wallets = new Map<string, { name: string; provider: EIP1193Provider }>();

function persist() {
  if (!activeId) throw new Error('Open a job first.');
  localStorage.setItem(key(activeId), asJson(session));
}

function jobLink() {
  const link = new URL('/testnet', location.origin);
  const fragment = new URLSearchParams({ job: activeId! });
  if (session.input) fragment.set('refs', asJson(session.input));
  link.hash = fragment.toString();
  return link.toString();
}

function updateStatus(id: string, message: string, isError = false) {
  const target = element(id);
  target.textContent = message;
  target.dataset.error = String(isError);
  target.hidden = !message;
}

const status = (message: string, isError = false) => updateStatus('workspace-status', message, isError);
const openStatus = (message: string, isError = false) => updateStatus('open-status', message, isError);

function describe(error: unknown) {
  if (hasWalletError(error, 4001)) return 'Request declined in the wallet.';
  if (hasWalletError(error, -32002)) return 'A wallet request is already open. Open your wallet and finish or cancel that request.';
  if (hasWalletError(error, 4200)) return 'This wallet cannot switch networks from the site. Select the required testnet in your wallet, then try again.';
  if (error instanceof BaseError) return error.shortMessage;
  return error instanceof Error ? error.message : 'The request failed. Try again.';
}

function execute(task: () => Promise<void>, report = status) {
  return async () => {
    if (busy) return;
    busy = true;
    document.querySelectorAll<HTMLButtonElement>('.workspace button').forEach((control) => { control.disabled = true; });
    status('');
    try {
      await task();
      return true;
    } catch (error) {
      report(describe(error), true);
      return false;
    }
    finally {
      busy = false;
      document.querySelectorAll<HTMLButtonElement>('.workspace button').forEach((control) => { control.disabled = false; });
      render();
    }
  };
}

function addWallet(id: string, name: string, provider: EIP1193Provider) {
  if (!provider || typeof provider.request !== 'function' || [...wallets.values()].some((entry) => entry.provider === provider)) return;
  wallets.set(id, { name, provider });
  const option = new Option(name, id);
  walletSelect.add(option);
  if (!busy) renderWallet();
}

function renderWallet() {
  button('connect').hidden = Boolean(account);
  button('connect').disabled = busy || wallets.size === 0;
  button('disconnect').hidden = !account;
  walletSelect.hidden = wallets.size < 2 || Boolean(account);
  element('wallet-label').hidden = walletSelect.hidden;
  const current = networkId === registryChain.id ? registryChain.name : networkId === paymentChain.id ? paymentChain.name : 'switches to a testnet when needed';
  element('wallet-status').textContent = account ? `${account} · ${current}` : wallets.size ? 'Connect to sign testnet transactions.' : 'Install an EVM browser wallet or open this page in its browser.';
  button('prepare').disabled = busy || !account;
}

async function synchronize(provider: EIP1193Provider) {
  const [accounts, chainId] = await Promise.all([
    provider.request({ method: 'eth_accounts' }), provider.request({ method: 'eth_chainId' }),
  ]);
  if (selectedWallet !== provider) return;
  account = accounts.length ? address(accounts[0]) : undefined;
  networkId = Number(chainId);
  if (!busy) render();
}

function requireAccount() {
  if (!selectedWallet || !account) throw new Error('Connect your wallet first.');
  return { provider: selectedWallet, account };
}

async function refresh() {
  if (!activeId) return;
  const current = await readJob(activeId);
  if (!current) {
    if (session.terms) return;
    throw new Error('This job was not found on HSK testnet. Check the link or ask the buyer to register the job and share its link.');
  }
  if (session.input && hashJson(session.input) !== current.terms.inputHash) throw new Error('The transfer references do not match the registered job.');
  const [state, latest, funds] = await Promise.all([
    paymentClient.readContract({ ...escrow(current.escrow), functionName: 'state' }), paymentClient.getBlock(),
    paymentClient.readContract({ ...usdc, functionName: 'balanceOf', args: [current.escrow] }),
  ]);
  job = current;
  mode = Number(state);
  chainTime = latest.timestamp;
  balance = funds;
  session.terms = undefined;
  persist();
}

async function finishPending() {
  const pending = session.pending;
  if (!pending) return;
  const client = pending.chainId === paymentChain.id ? paymentClient : registryClient;
  let cancelled = false;
  const receipt = await client.waitForTransactionReceipt({ hash: pending.hash, timeout: 30_000, onReplaced(result) {
    const previous = result.replacedTransaction;
    const next = result.transaction;
    cancelled = previous.from !== next.from || previous.to !== next.to || previous.input !== next.input || previous.value !== next.value;
  } });
  if (cancelled || receipt.status !== 'success') {
    session.pending = undefined;
    persist();
    throw new Error(cancelled ? 'The wallet replaced this transaction with a different request. Refresh the job.' : 'The transaction reverted. Review the job before trying again.');
  }
  if (pending.step === 'deploy') {
    if (!receipt.contractAddress || !session.terms) throw new Error('The escrow address could not be recovered.');
    await confirmEscrow(receipt.contractAddress, session.terms);
    session.escrow = receipt.contractAddress;
  }
  if (pending.step === 'fund') session.funding = receipt.transactionHash;
  if (pending.step === 'verify') session.decision = receipt.transactionHash;
  if (pending.step === 'release' || pending.step === 'refund') session.settlement = receipt.transactionHash;
  session.last = { ...pending, hash: receipt.transactionHash };
  session.pending = undefined;
  persist();
  if (pending.step !== 'deploy') await refresh();
  status('Transaction confirmed.');
}

async function transaction(step: Step, chain: Network, role: Address, send: (wallet: Awaited<ReturnType<typeof walletOn>>) => Promise<Hash>) {
  const locked = async () => {
    if (!activeId) throw new Error('Open a job first.');
    if (recalled(activeId).pending) throw new Error('Check the pending transaction before sending another.');
    const connected = requireAccount();
    if (connected.account !== role) throw new Error('Switch to the wallet assigned to this role.');
    persist();
    const wallet = await walletOn(connected.provider, role, chain, status);
    status(`Confirm the ${chain.name} transaction in your wallet.`);
    const txHash = await send(wallet);
    session.pending = { step, chainId: chain.id, hash: txHash };
    persist();
    status('Transaction submitted. Waiting for a receipt…');
    await finishPending();
  };
  const name = `proofthenpay-job:${activeId}`;
  if (navigator.locks) await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('This job is already being updated in another tab.');
    await locked();
  });
  else await locked();
}

async function open(value: string) {
  let id: Hash;
  let input: JobInput | undefined;
  if (value.startsWith('0x')) id = hash(value);
  else {
    const url = new URL(value, location.href);
    if (url.origin !== location.origin || !['/testnet', '/testnet.html'].includes(url.pathname)) throw new Error('Paste a ProofThenPay job link or the full 0x job ID.');
    const fragment = new URLSearchParams(url.hash.slice(1));
    const jobId = fragment.get('job');
    if (!jobId) throw new Error('This link has no job ID. Ask the buyer to share it using Copy job link.');
    id = hash(jobId);
    const references = fragment.get('refs');
    if (references) {
      try { input = validatedInput(JSON.parse(references)); }
      catch { throw new Error('This job link has invalid transfer references. Ask the buyer for a new copy.'); }
    }
  }
  const previous = { activeId, session, job, mode, chainTime, balance };
  const saved = recalled(id);
  activeId = id;
  session = saved;
  if (input) session.input = input;
  job = undefined;
  mode = undefined;
  try {
    if (!session.pending) await refresh();
    persist();
    history.replaceState(null, '', jobLink());
  } catch (error) {
    ({ activeId, session, job, mode, chainTime, balance } = previous);
    throw error;
  }
}

async function openJob(value: string) {
  const opened = await execute(async () => {
    openStatus('Loading job…');
    await open(value);
    openStatus('Job opened.');
  }, openStatus)();
  if (opened) {
    const heading = element('record-title');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }
}

function appendText(parent: HTMLElement, tag: string, value: string) {
  const node = document.createElement(tag);
  node.textContent = value;
  parent.append(node);
  return node;
}

const time = (date: bigint) => new Date(Number(date) * 1000).toLocaleString();
function render() {
  renderWallet();
  element('record-empty').hidden = Boolean(activeId);
  element('record').hidden = !activeId;
  button('share').hidden = !job;
  button('refresh').hidden = !activeId;
  const fields = element('record-fields');
  const actions = element('job-actions');
  fields.replaceChildren();
  actions.replaceChildren();
  if (!activeId) return;
  const state = session.pending ? 'Transaction pending' : mode === 1 ? 'Paid' : mode === 2 ? 'Refunded'
    : job ? states[job.state] : 'Draft';
  element('record-state').textContent = state;
  const terms = job?.terms ?? session.terms;
  const details = { Job: activeId, Escrow: job?.escrow ?? session.escrow, Buyer: terms?.buyer,
    Provider: terms?.provider, Verifier: terms?.verifier, Amount: terms && `${formatUnits(terms.principal, 6)} test USDC`,
    'Fund by': terms && time(terms.fundBy), 'Deliver by': terms && time(terms.deliverBy),
    'Refund from': terms && time(terms.refundAfter), 'Registry stage': job && states[job.state],
    Balance: job && `${formatUnits(balance, 6)} test USDC` };
  for (const [label, value] of Object.entries(details)) {
    if (value === undefined) continue;
    const row = document.createElement('div');
    appendText(row, 'dt', label);
    appendText(row, 'dd', value);
    fields.append(row);
  }
  const latest = session.pending ?? session.last;
  const txLink = element<HTMLAnchorElement>('last-transaction');
  txLink.hidden = !latest;
  if (latest) {
    const chain = latest.chainId === paymentChain.id ? paymentChain : registryChain;
    txLink.href = `${chain.blockExplorers.default.url}/tx/${latest.hash}`;
  }
  if (session.pending) {
    action('Check pending transaction', finishPending);
    const note = appendText(actions, 'p', 'If the wallet replaced the transaction, enter its replacement hash.');
    note.className = 'field-help';
    const replacement = inputField('Replacement hash');
    action('Check replacement', async () => {
      const pending = session.pending!;
      const client = pending.chainId === paymentChain.id ? paymentClient : registryClient;
      const [oldTx, newTx] = await Promise.all([
        client.getTransaction({ hash: pending.hash }), client.getTransaction({ hash: hash(replacement.value.trim()) }),
      ]);
      if (oldTx.from !== newTx.from || oldTx.to !== newTx.to || oldTx.nonce !== newTx.nonce || oldTx.input !== newTx.input || oldTx.value !== newTx.value) {
        throw new Error('The replacement must use the same sender, nonce, recipient, and transaction data.');
      }
      session.pending = { ...pending, hash: newTx.hash };
      persist();
      await finishPending();
    });
    return;
  }
  if (!account || !terms) {
    if (!account) appendText(actions, 'p', 'Connect a wallet to take part in this job.');
    return;
  }
  if (!job && terms.buyer === account) {
    if (!session.escrow) action('Deploy escrow · Sepolia', () => transaction('deploy', paymentChain, terms.buyer, (wallet) => deployEscrow(wallet, terms)));
    else if (networkId !== registryChain.id) {
      action('Switch to HSK testnet', async () => {
        const { provider } = requireAccount();
        await walletOn(provider, terms.buyer, registryChain, status);
        await synchronize(provider);
        status('HSK testnet is selected. Select Register job to send the transaction.');
      });
      const actions = element('job-actions');
      const help = appendText(actions, 'p', 'Open your wallet to approve the switch. You can also select HSK testnet directly in the wallet.');
      help.className = 'field-help';
      const guide = appendText(actions, 'a', 'HSK testnet network settings') as HTMLAnchorElement;
      guide.className = 'workspace-link';
      guide.href = 'https://docs.hskchain.net/docs/Build-on-HashKey-Chain/network-info';
      guide.target = '_blank';
      guide.rel = 'noopener';
    }
    else action('Register job · HSK', async () => {
      const target = session.escrow!;
      status('Checking the draft for registration…');
      const block = await registryClient.getBlock();
      if (block.timestamp >= terms.fundBy) throw new Error('Fund by has passed. Prepare a new job to start a new funding window.');
      await confirmEscrow(target, terms);
      await transaction('register', registryChain, terms.buyer, (wallet) => wallet.writeContract({ ...registry, functionName: 'register', args: [terms, target] }));
    });
    return;
  }
  if (job) renderJobActions(job);
}

function action(label: string, task: () => Promise<void>, primary = true) {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = `button ${primary ? 'primary' : 'secondary'}`;
  control.textContent = label;
  control.disabled = busy;
  control.addEventListener('click', execute(task));
  element('job-actions').append(control);
}

function inputField(label: string, value = '') {
  const field = appendText(element('job-actions'), 'label', label);
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 66;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = '0x…';
  input.value = value;
  field.append(input);
  return input;
}

function activeInput() {
  if (!session.input) throw new Error('Open the shared job link containing the transfer references.');
  return session.input;
}

const downloadReport = () => {
  if (!session.report) throw new Error('Generate a report first.');
  const url = URL.createObjectURL(new Blob([asJson({ jobId: activeId, report: session.report })], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `proofthenpay-report-${activeId?.slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

function renderJobActions(current: Job) {
  const { terms } = current;
  const target = escrow(current.escrow);
  const verify = account === terms.verifier;
  const buy = account === terms.buyer;
  const provide = account === terms.provider;
  const hsk = (step: Step, functionName: string, args: unknown[]) => transaction(step, registryChain,
    step === 'submit' ? terms.provider : terms.verifier, (wallet) => wallet.writeContract({ ...registry, functionName, args }));

  if (mode === 0 && current.state === 1 && buy && chainTime < terms.fundBy && balance === 0n) {
    action('Fund with test USDC · Sepolia', () => transaction('fund', paymentChain, terms.buyer, async (wallet) => {
      const [funds, latest] = await Promise.all([
        paymentClient.readContract({ ...usdc, functionName: 'balanceOf', args: [current.escrow] }), paymentClient.getBlock(),
      ]);
      if (funds !== 0n || latest.timestamp >= terms.fundBy) throw new Error('Funding already exists or the funding deadline passed. Refresh the job.');
      return wallet.writeContract({ ...usdc, functionName: 'transfer', args: [current.escrow, terms.principal] });
    }));
  }
  if (session.funding) appendText(element('job-actions'), 'p', `Funding receipt ${session.funding}`).className = 'field-help';
  if (mode === 0 && current.state === 1 && verify) {
    const proof = inputField('Sepolia funding transaction', session.funding);
    action('Confirm funding · HSK', async () => {
      const reference = await proofOfTransfer(current, hash(proof.value.trim()), 'fund');
      session.funding = reference.txHash;
      await hsk('accept', 'recordFunding', [terms.jobId, reference]);
    });
  }
  if (mode === 0 && current.state === 2 && provide) {
    action('Submit transfer report · HSK', async () => {
      const input = activeInput();
      session.report = await paymentReader(input);
      const reportHash = hashReport(input, session.report);
      persist();
      await hsk('submit', 'submitReport', [terms.jobId, reportHash]);
    });
  }
  if (provide && session.report) action('Download report for verifier', async () => downloadReport(), false);
  if (mode === 0 && current.state === 3 && verify) {
    const label = appendText(element('job-actions'), 'label', 'Provider report JSON');
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'application/json,.json';
    label.append(fileInput);
    action('Verify report · HSK', async () => {
      const file = fileInput.files?.[0];
      const input = activeInput();
      if (!file || file.size > 16_384) throw new Error('Choose a provider report JSON under 16 KB.');
      const data = JSON.parse(await file.text());
      if (data.jobId !== terms.jobId || !Array.isArray(data.report) || hashReport(input, data.report) !== current.reportHash) {
        throw new Error('The file does not match the submitted report.');
      }
      const decision = await verifyReport(input, data.report, paymentReader);
      await hsk('verify', 'recordDecision', [terms.jobId, decision.reportHash, decision.checksHash, decision.passed]);
    });
  }
  if (mode === 0 && current.state === 4 && verify && chainTime < terms.refundAfter) {
    const decision = inputField('HSK verification transaction', session.decision);
    action('Authorize payout · Sepolia', async () => {
      const approval = await releaseApproval(current, hash(decision.value.trim()));
      await transaction('release', paymentChain, terms.verifier, async (wallet) => {
        const signature = await wallet.signTypedData(approval);
        if (await recoverTypedDataAddress({ ...approval, signature }) !== terms.verifier) throw new Error('The verifier signature does not match the job.');
        return wallet.writeContract({ ...target, functionName: 'release', args: [approval.message.reportHash,
          approval.message.decisionRef, approval.message.validUntil, signature] });
      });
    });
  }
  if (mode === 0 && buy && chainTime >= terms.refundAfter) {
    action('Refund escrow · Sepolia', () => transaction('refund', paymentChain, terms.buyer,
      (wallet) => wallet.writeContract({ ...target, functionName: 'refundExpired' })));
  }
  if ((mode === 1 || mode === 2) && verify && current.state !== 6 && current.state !== 7) {
    const settled = inputField('Sepolia settlement transaction', session.settlement);
    const refunded = mode === 2;
    action('Record settlement · HSK', async () => {
      const reference = await proofOfTransfer(current, hash(settled.value.trim()), refunded ? 'refund' : 'release');
      await hsk('record', 'recordSettlement', [terms.jobId, refunded, reference]);
    });
  }
  if (mode !== 0 && buy && balance > 0n) action('Return remaining USDC · Sepolia', () => transaction('sweep', paymentChain,
    terms.buyer, (wallet) => wallet.writeContract({ ...target, functionName: 'sweepResidual' })), false);
  if (!element('job-actions').children.length) appendText(element('job-actions'), 'p', 'No action is available for this wallet at the current job stage.');
}

for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-workspace-jump]')) {
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const target = element(link.dataset.workspaceJump!);
    event.preventDefault();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  });
}

element('connect').addEventListener('click', execute(async () => {
  const selection = wallets.get(walletSelect.value);
  if (!selection) throw new Error('No browser wallet was found.');
  const provider = selection.provider;
  await provider.request({ method: 'eth_requestAccounts' });
  selectedWallet = provider;
  await synchronize(provider);
  releaseWalletListeners?.();
  const update = () => { if (selectedWallet === provider) void synchronize(provider).catch(() => { account = undefined; render(); }); };
  const disconnect = () => { if (selectedWallet === provider) { account = undefined; render(); } };
  provider.on?.('accountsChanged', update);
  provider.on?.('chainChanged', update);
  provider.on?.('disconnect', disconnect);
  releaseWalletListeners = () => {
    provider.removeListener?.('accountsChanged', update);
    provider.removeListener?.('chainChanged', update);
    provider.removeListener?.('disconnect', disconnect);
  };
}));
element('disconnect').addEventListener('click', () => {
  releaseWalletListeners?.();
  releaseWalletListeners = undefined;
  selectedWallet = undefined;
  account = undefined;
  render();
});
element('use-sample').addEventListener('click', () => { element<HTMLTextAreaElement>('references').value = sample.join('\n'); });
element('refresh').addEventListener('click', execute(async () => { if (session.pending) await finishPending(); else await refresh(); }));
element('share').addEventListener('click', execute(async () => { await navigator.clipboard.writeText(jobLink()); status('Job link copied.'); }));
element('open-form').addEventListener('input', () => { if (!busy) openStatus(''); });
element<HTMLFormElement>('open-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = String(new FormData(event.currentTarget as HTMLFormElement).get('job')).trim();
  void openJob(value);
});
element<HTMLFormElement>('create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget as HTMLFormElement);
  void execute(async () => {
    const { account: buyer } = requireAccount();
    const amount = String(data.get('amount')).trim();
    const hours = Number(data.get('hours'));
    if (!/^\d{1,8}(?:\.\d{1,6})?$/.test(amount) || Number(amount) <= 0 || !Number.isInteger(hours) || hours < 2 || hours > 72) {
      throw new Error('Enter a positive USDC amount with up to six decimal places and a delivery window of 2–72 hours.');
    }
    const lines = String(data.get('references')).trim().split(/\r?\n/);
    const items = lines.map((line) => {
      const [txHash, index, extra] = line.trim().split(/\s+/);
      if (extra || !/^\d+$/.test(index ?? '')) throw new Error('Each reference needs a transaction hash and a numeric log index.');
      return { txHash: hash(txHash), logIndex: Number(index) };
    });
    const input = validatedInput({ chainId: paymentChain.id, items });
    await paymentReader(input);
    const terms = await draftTerms(buyer, address(String(data.get('provider')).trim()), address(String(data.get('verifier')).trim()), parseUnits(amount, 6), hours, input);
    activeId = terms.jobId;
    session = { terms, input };
    job = undefined;
    mode = undefined;
    persist();
    history.replaceState(null, '', jobLink());
    status('Draft ready. Review the roles and deadlines before deploying escrow.');
  })();
});

window.addEventListener('eip6963:announceProvider', (event) => {
  const detail = (event as CustomEvent<{ info: { uuid: string; name: string }; provider: EIP1193Provider }>).detail;
  if (detail?.info?.uuid && detail.info.name) addWallet(detail.info.uuid, detail.info.name, detail.provider);
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
const legacy = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
if (legacy && !wallets.size) addWallet('injected', 'Browser wallet', legacy);
render();
if (new URLSearchParams(location.hash.slice(1)).has('job')) void openJob(location.href);
