const get = (id) => document.getElementById(id);
const switches = [...document.querySelectorAll('[data-scenario]')];
const integer = new Intl.NumberFormat('en-US');
const verdicts = {
  ok: 'Match', missing: 'Missing', unexpected: 'Unexpected',
  token: 'Wrong token', sender: 'Wrong sender', recipient: 'Wrong recipient', amount: 'Mismatch',
};
let selected = 'accepted';
let evidence;
let loading;

function text(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function amount(raw) {
  if (raw === undefined) return '—';
  const value = BigInt(raw);
  const fraction = (value % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${integer.format(value / 1_000_000n)}.${fraction}`;
}

function shortHash(hash) {
  return `${hash.slice(0, 7)}…${hash.slice(-4)}`;
}

function render(data) {
  const accepted = data.decision.passed;
  const paymentChainId = data.paymentChainId ?? data.chainId;
  const passed = data.decision.checks.filter(({ code }) => code === 'ok').length;
  const label = accepted ? 'Released to provider' : 'Refunded to buyer';
  get('hero-receipt').dataset.result = data.scenario;
  get('hero-outcome').textContent = accepted ? 'Verified delivery' : 'Delivery mismatch';
  get('hero-amount').textContent = amount(data.principalRaw);
  get('hero-caption').textContent = label;
  get('hero-checks').textContent = `${passed} of ${data.decision.checks.length} passed`;
  get('hero-registry').textContent = data.chainId;
  get('hero-settlement').textContent = paymentChainId;
  get('result-status').dataset.result = data.scenario;
  get('result-label').textContent = label;
  get('registry-chain').textContent = data.chainId;
  get('escrow-chain').textContent = paymentChainId;

  const rows = data.decision.checks.map(({ key, expected, reported, code }) => {
    const row = text('tr', undefined, code === 'ok' ? '' : 'row-bad');
    const hash = text('code', shortHash(key.txHash));
    hash.title = `${key.txHash} · log ${key.logIndex}`;
    const cell = text('td');
    cell.append(hash);
    row.append(cell, text('td', amount(reported?.amountRaw)), text('td', amount(expected?.amountRaw)),
      text('td', verdicts[code], code === 'ok' ? 'check-good' : 'check-bad'));
    return row;
  });
  get('checks').replaceChildren(...rows);

  const labels = {
    register: 'Job terms recorded', fund: 'Escrow funded with test tokens', report: 'Provider report submitted',
    decision: accepted ? 'Delivery verified' : 'Amount mismatch recorded', settle: label, record: 'Settlement linked to the registry',
  };
  get('timeline').replaceChildren(...data.steps.map(({ kind, chainId, hash }) => {
    const item = text('li', labels[kind]);
    if (hash) item.append(text('code', `${chainId ?? data.chainId} · ${hash}`));
    return item;
  }));

  const fields = [
    ['Report hash', data.decision.reportHash], ['Checks hash', data.decision.checksHash],
    ['Registry', `${data.chainId} · ${data.contracts.registry}`], ['Escrow', `${paymentChainId} · ${data.contracts.escrow}`],
  ];
  get('proof-fields').replaceChildren(...fields.flatMap(([name, value]) => [text('dt', name), text('dd', value)]));
}

async function select(scenario) {
  selected = scenario;
  for (const button of switches) button.setAttribute('aria-pressed', String(button.dataset.scenario === scenario));
  get('demo-frame').setAttribute('aria-busy', 'true');
  get('demo-error').hidden = true;
  get('download').disabled = true;
  try {
    loading ??= fetch('/assets/evidence.json').then((response) => {
      if (!response.ok) throw new Error('Replay unavailable');
      return response.json();
    });
    evidence = await loading;
    if (selected !== scenario) return;
    render(evidence[scenario]);
    get('download').disabled = false;
  } catch {
    loading = undefined;
    if (selected !== scenario) return;
    get('result-label').textContent = 'Replay unavailable';
    get('demo-error').textContent = 'The recorded evidence could not be loaded. Select a scenario to retry.';
    get('demo-error').hidden = false;
  } finally {
    if (selected === scenario) get('demo-frame').setAttribute('aria-busy', 'false');
  }
}

for (const button of switches) button.addEventListener('click', () => { void select(button.dataset.scenario); });
get('download').addEventListener('click', () => {
  if (!evidence?.[selected]) return;
  const content = new Blob([JSON.stringify(evidence[selected], null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(content);
  const link = text('a');
  link.href = url;
  link.download = `proofthenpay-${selected}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
void select(selected);
