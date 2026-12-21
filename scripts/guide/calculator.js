// Standalone proposal. All data comes from the embedded public fixture.
const { trials, routes, labels } = JSON.parse(document.getElementById('sample').textContent);
const en = document.documentElement.lang === 'en';
const l = (fr, english) => (en ? english : fr);
const byId = (id) => document.getElementById(id);
function choose(el, group) {
  for (const button of document.querySelectorAll(group))
    button.setAttribute('aria-pressed', String(button === el));
  document.dispatchEvent(new Event('relais:paint'));
}
function route(el) {
  choose(el, '[data-mode]');
  const data = routes[el.dataset.mode];
  ['route', 'job', 'reason', 'command', 'when'].forEach((id, i) => (byId(id).textContent = data[i]));
}
for (const button of document.querySelectorAll('[data-mode]')) button.onclick = () => route(button);
route(document.querySelector('[data-mode][aria-pressed="true"]'));
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const num = (x, k = 0) =>
  x.toLocaleString(en ? 'en-US' : 'fr-FR', { minimumFractionDigits: k, maximumFractionDigits: k });
const formatMetric = (v, k) => [num(v), l(num(v, 6) + ' $', '$' + num(v, 6)), num(v, 3) + ' s'][k];
let metric = 0;
function graph() {
  const filter = byId('case').value;
  const subset = trials.filter((t) => filter === 'all' || filter === t[1]);
  const values = labels.map((label) =>
    median(subset.filter((t) => t[0] === label[0]).map((t) => t[metric + 3])),
  );
  const bars = byId('bars');
  bars.replaceChildren();
  const block = (cls) => {
    const el = document.createElement('div');
    el.className = cls;
    return el;
  };
  labels.forEach((name, i) => {
    const row = block('bar-row ' + ['', 'ref', 'winner', ''][i]),
      label = block('bar-label'),
      rail = block('rail'),
      fill = block('fill');
    const amount = document.createElement('b');
    label.textContent = name;
    amount.textContent = formatMetric(values[i], metric);
    label.append(amount);
    fill.style.width = (100 * values[i]) / Math.max(...values) + '%';
    rail.append(fill);
    row.append(label, rail);
    bars.append(row);
  });
  const gains = subset
    .filter((t) => t[0] === 'X')
    .map(
      (t) =>
        1 -
        t[metric + 3] / subset.find((r) => r[0] === 'R' && r[1] === t[1] && r[2] === t[2])[metric + 3],
    );
  const gain = median(gains);
  byId('finding').textContent =
    l('Express face à R · ', 'Express vs R · ') +
    num(100 * Math.abs(gain), 2) +
    l(' % ', '% ') +
    (gain > 0 ? l('de moins', 'less') : l('de plus', 'more')) +
    l(' sur ', ' across ') +
    gains.length +
    l(' paires', ' pairs');
}
for (const el of document.querySelectorAll('[data-metric]'))
  el.onclick = () => {
    choose(el, '[data-metric]');
    metric = Number(el.dataset.metric);
    graph();
  };
byId('case').onchange = graph;
graph();
const sumCost = (arm) => trials.filter((t) => t[0] === arm).reduce((a, t) => a + t[4], 0);
function simulate() {
  const share = Number(byId('share').value),
    retry = Number(byId('retry').value);
  byId('portion').value = share + l(' %', '%');
  byId('fallback').value = retry + l(' %', '%');
  const result = share * (1 - sumCost('X') / sumCost('R') - retry / 100);
  byId('saving').textContent =
    (result < 0 ? '+' : result > 0 ? '−' : '') + num(Math.abs(result), 2) + l(' %', '%');
  for (const id of ['saving', 'direction']) byId(id).classList.toggle('extra', result < 0);
  byId('direction').textContent =
    result < 0
      ? l('de dépense supplémentaire simulée', 'simulated increase in total spend')
      : result > 0
        ? l('de dépense totale économisée en simulation', 'simulated savings on total spend')
        : l('de variation de la dépense totale', 'change in total spend');
}
byId('share').oninput = byId('retry').oninput = simulate;
simulate();
const switcher = byId('switch');
function crosslink() {
  switcher.hash = location.hash;
}
addEventListener('hashchange', crosslink);
crosslink();
