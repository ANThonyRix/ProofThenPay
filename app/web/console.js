const $ = (id) => document.getElementById(id);
const buttons = [...document.querySelectorAll('[data-scenario]')];
const verdict = document.querySelector('.verdict');
const integer = new Intl.NumberFormat('ru-RU');
const codeLabels = {
  ok: 'Совпадает', missing: 'Нет в отчёте', unexpected: 'Лишняя строка',
  token: 'Другой токен', sender: 'Другой отправитель', recipient: 'Другой получатель', amount: 'Другая сумма',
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
  return `${integer.format(amount / 1_000_000n)},${fraction}`;
}

function shortHash(hash) {
  return `${hash.slice(0, 8)}…${hash.slice(-4)}`;
}

function render(evidence) {
  const { decision, mode } = evidence;
  const chain = mode === 'anvil';
  verdict.dataset.result = evidence.scenario;
  $('mode').textContent = chain ? 'Anvil · запись прогона' : 'Симуляция · локальные данные';
  $('decision-label').textContent = decision.passed ? 'Отчёт принят' : 'Отчёт отклонён';
  $('decision-title').textContent = decision.passed ? 'Оплата поставщику' : 'Возврат покупателю';
  $('decision-detail').textContent = decision.passed
    ? 'Все переводы совпали с записями. Условие выплаты выполнено.'
    : 'Сумма одного перевода отличается. По истечении срока средства возвращены покупателю.';
  $('amount-label').textContent = decision.passed ? 'Выплата из escrow' : 'Возврат из escrow';
  $('amount').textContent = tokenAmount(evidence.principalRaw);
  const matching = decision.checks.filter(({ code }) => code === 'ok').length;
  $('check-count').textContent = `${matching} из ${decision.checks.length} совпали`;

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
    register: 'Условия записаны в реестр', fund: 'Escrow пополнен тестовым токеном', report: 'Отчёт получен от поставщика',
    decision: decision.passed ? 'Проверка пройдена' : 'Проверка выявила расхождение',
    settle: decision.passed ? 'Средства выплачены поставщику' : 'Средства возвращены покупателю',
    record: 'Результат расчёта записан в реестр',
  };
  $('steps').replaceChildren(...evidence.steps.map((step) => {
    const item = element('li', undefined, step.kind === 'decision' ? `decision${decision.passed ? '' : ' bad'}` : '');
    const text = element('div', labels[step.kind]);
    if (step.hash) text.append(element('code', step.chainId ? `${step.chainId} · ${step.hash}` : step.hash));
    item.append(text);
    return item;
  }));

  const fields = [['Хеш отчёта', decision.reportHash], ['Хеш проверок', decision.checksHash]];
  if (evidence.contracts) fields.push(['Реестр', `${evidence.chainId} · ${evidence.contracts.registry}`],
    ['Escrow', `${evidence.paymentChainId ?? evidence.chainId} · ${evidence.contracts.escrow}`]);
  $('proof-fields').replaceChildren(...fields.flatMap(([key, value]) => [element('dt', key), element('dd', value)]));
  $('proof').hidden = false;
  $('footnote').textContent = chain
    ? `Локальная запись: реестр ${evidence.chainId}, расчёт ${evidence.paymentChainId ?? evidence.chainId}. Тестовый токен, без HSP.`
    : 'Симуляция на тестовых данных. Транзакции не отправлялись, HSP не вызывался.';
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
    $('decision-label').textContent = 'Ошибка загрузки';
    $('decision-title').textContent = 'Доказательства недоступны';
    $('decision-detail').textContent = 'Повторите загрузку, выбрав сценарий.';
    $('check-rows').replaceChildren();
    $('steps').replaceChildren();
    $('check-count').textContent = '';
    $('proof').hidden = true;
    $('error').textContent = 'Не удалось получить данные проверки.';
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
