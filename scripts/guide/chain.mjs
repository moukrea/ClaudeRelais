import { readFileSync } from 'node:fs';

// Each pass has its own conversation. Between tickets we charge the previous
// lead context once, with the historical one-hour write and read prices.
export function chainTotals({ ratesPerMillionUsd: rates, runs }) {
  const close = (x, y) => Math.abs(x - y) < 1e-8;
  const ids = runs[0].steps.map((s) => s.id);
  if (new Set(ids).size !== 8 || runs.length !== 4)
    throw Error('Expected two paired runs through eight distinct steps');
  return runs.map((run, i) => {
    const { steps } = run;
    if (
      run.side !== (i % 2 ? 'relais' : 'plain') ||
      run.pair !== Math.floor(i / 2) + 1 ||
      steps.length !== ids.length ||
      steps.some((s, j) => s.id !== ids[j])
    )
      throw Error('The chain pairs do not cover the same steps in order');
    for (const step of steps) {
      const priced = Object.entries(rates).reduce((n, [key, rate]) => n + step[key] * rate, 0) / 1e6;
      if (
        !close(priced, step.usd) ||
        step.leadRequests > step.requests ||
        step.approvalWindowUsd > step.leadUsd + 1e-8 ||
        step.leadUsd > step.usd + 1e-8
      )
        throw Error('Check prices, roles and totals for ' + step.id);
    }
    const sum = (key) => steps.reduce((n, s) => n + s[key], 0);
    const carried = steps.slice(0, -1).reduce((n, s) => n + s.leadLast, 0);
    const measured = sum('usd');
    return {
      pair: run.pair,
      side: run.side,
      version: run.version,
      measured,
      closed: run.closingUsd,
      paused: measured + (carried * (rates.cache60 - rates.cacheRead)) / 1e6,
      messages: sum('messages'),
      requests: sum('requests'),
      approvals: sum('approvalWindowUsd'),
      agents: sum('requests') - sum('leadRequests'),
    };
  });
}

export const chainData = JSON.parse(
  readFileSync(new URL('../../docs/benchmarks/chain.json', import.meta.url), 'utf8'),
);

export function chainChart({ l, lang, choices, p }) {
  const runs = chainTotals(chainData);
  const number = new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (n) => l(number.format(n) + ' $', '$' + number.format(n));
  const options = [
    [
      'measured',
      l('Mesuré', 'Measured'),
      l(
        'Coût des requêtes enregistrées pendant les huit étapes, accords compris. Les résumés automatiques apparaissent à la clôture.',
        'Recorded requests across eight steps, including approvals. Automatic summaries appear at session close.',
      ),
    ],
    [
      'closed',
      l('Clôture', 'At close'),
      l(
        'Totaux à la fermeture des sessions. Un compactage ajoute environ 0,21 $ au second essai avec Relais.',
        'Totals at session close. A compaction adds about $0.21 to the second Relais run.',
      ),
    ],
    [
      'paused',
      l('Pauses', 'Pauses'),
      l(
        'Estimation avec sept pauses de plus d’une heure. Le contexte est réécrit entre deux tickets. Ce calcul exclut les compactages.',
        'Estimate with seven gaps longer than one hour. Each gap rewrites the previous context. This calculation excludes compactions.',
      ),
    ],
  ];
  const limit = Math.ceil(Math.max(...runs.flatMap((run) => options.map(([key]) => run[key]))));
  const pair = (key, n) => {
    const [plain, relais] = runs.filter((r) => r.pair === n);
    const row = (run) =>
      `<div class="chain-row ${run.side}"><span>${run.version ? 'Relais ' + run.version : 'Claude Code'}</span><b>${money(run[key])}</b><div aria-hidden="true"><i style="width:${((run[key] / limit) * 100).toFixed(2)}%"></i></div></div>`;
    return `<section class="chain-pair"><h3>${l('Essai', 'Pair')} ${n}</h3>${row(plain)}${row(relais)}</section>`;
  };
  return choices(
    l('Coût des huit tickets', 'Cost of eight tickets'),
    options.map(([key, label, description]) => [
      label,
      `<div class="chain-chart" data-chain="${key}">${pair(key, 1)}${pair(key, 2)}</div>`,
      p(description),
    ]),
    'chain-cost',
  );
}
