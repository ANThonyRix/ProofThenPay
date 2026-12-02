const $ = (id) => document.getElementById(id);
const buttons = [...document.querySelectorAll('[data-scenario]')];
const verdict = document.querySelector('.verdict');
const integer = new Intl.NumberFormat('en-US');
const codeLabels = {
  ok: 'Match', missing: 'Missing from report', unexpected: 'Unexpected transfer',
  token: 'Wrong token', sender: 'Wrong sender', recipient: 'Wrong recipient', amount: 'Amount mismatch',
};
let currentResult;
let activeRequest;

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function tokenAmount(raw) {
  if (raw === undefined) return '—';
  const amount = BigInt(raw);
  const fraction = (amount % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${integer.format(amount / 1_000_000n)}.${fraction}`;
}

function shortHash(hash) {
  return `${hash.slice(0, 8)}…${hash.slice(-4)}`;
}

function render(evidence) {
  const { decision, mode } = evidence;
  const chain = mode === 'anvil';
  verdict.dataset.result = evidence.scenario;
  $('mode').textContent = chain ? 'Recorded Anvil run' : 'Local simulation';
  $('decision-label').textContent = decision.passed ? 'Report accepted' : 'Report rejected';
  $('decision-title').textContent = decision.passed ? 'Provider paid' : 'Buyer refunded';
  $('decision-detail').textContent = decision.passed
    ? 'Every transfer matched its receipt, so the report qualified for payout.'
    : 'One amount differed from its receipt. The buyer reclaimed the escrow after expiry.';
  $('amount-label').textContent = decision.passed ? 'Escrow payout' : 'Escrow refund';
  $('amount').textContent = tokenAmount(evidence.principalRaw);
  const matching = decision.checks.filter(({ code }) => code === 'ok').length;
  $('check-count').textContent = `${matching} of ${decision.checks.length} matched`;

  $('check-rows').replaceChildren(...decision.checks.map(({ key, reported, expected, code }) => {
    const row = element('tr', undefined, code === 'ok' ? '' : 'failed');
    const hash = element('code', shortHash(key.txHash));
    hash.title = `${key.txHash} · log ${key.logIndex}`;
    const hashCell = element('td');
    hashCell.append(hash);
    row.append(hashCell, element('td', tokenAmount(reported?.amountRaw)), element('td', tokenAmount(expected?.amountRaw)),
      element('td', codeLabels[code], code === 'ok' ? 'status-ok' : 'status-bad'));
    return row;
  }));

  const labels = {
    register: 'Job terms recorded', fund: 'Escrow funded with test tokens', report: 'Provider submitted the report',
    decision: decision.passed ? 'Report verified' : 'Verification found a mismatch',
    settle: decision.passed ? 'Escrow paid the provider' : 'Escrow refunded the buyer',
    record: 'Settlement recorded in the registry',
  };
  $('steps').replaceChildren(...evidence.steps.map((step) => {
    const item = element('li', undefined, step.kind === 'decision' ? `decision${decision.passed ? '' : ' bad'}` : '');
    const text = element('div', labels[step.kind]);
    if (step.hash) text.append(element('code', step.chainId ? `${step.chainId} · ${step.hash}` : step.hash));
    item.append(text);
    return item;
  }));

  const fields = [['Report hash', decision.reportHash], ['Verification hash', decision.checksHash]];
  if (evidence.contracts) fields.push(['Registry', `${evidence.chainId} · ${evidence.contracts.registry}`],
    ['Escrow', `${evidence.paymentChainId ?? evidence.chainId} · ${evidence.contracts.escrow}`]);
  $('proof-fields').replaceChildren(...fields.flatMap(([key, value]) => [element('dt', key), element('dd', value)]));
  $('proof').hidden = false;
  $('footnote').textContent = chain
    ? `Recorded Anvil run. Registry chain ${evidence.chainId} · settlement chain ${evidence.paymentChainId ?? evidence.chainId}. Test tokens only.`
    : 'Local simulation using sample data. No transactions or HSP requests were sent.';
}

async function selectScenario(scenario) {
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  currentResult = undefined;
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.scenario === scenario));
  $('inspection').setAttribute('aria-busy', 'true');
  $('export').disabled = true;
  $('error').hidden = true;
  try {
    const response = await fetch(`/api/evidence?scenario=${scenario}`, { signal: controller.signal });
    if (!response.ok) throw new Error('Evidence request failed');
    const evidence = await response.json();
    if (controller.signal.aborted) return;
    render(evidence);
    currentResult = evidence;
    $('export').disabled = false;
  } catch (error) {
    if (controller.signal.aborted) return;
    verdict.dataset.result = 'error';
    $('decision-label').textContent = 'Loading failed';
    $('decision-title').textContent = 'Evidence unavailable';
    $('decision-detail').textContent = 'Select a scenario to try again.';
    $('check-rows').replaceChildren();
    $('steps').replaceChildren();
    $('check-count').textContent = '';
    $('proof').hidden = true;
    $('error').textContent = 'The verification data could not be loaded.';
    $('error').hidden = false;
  } finally {
    if (!controller.signal.aborted) $('inspection').setAttribute('aria-busy', 'false');
  }
}

for (const button of buttons) button.addEventListener('click', () => void selectScenario(button.dataset.scenario));
$('export').addEventListener('click', () => {
  if (!currentResult) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(currentResult, null, 2)], { type: 'application/json' }));
  const link = element('a');
  link.href = url;
  link.download = `proofthenpay-${currentResult.scenario}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
void selectScenario('accepted');
