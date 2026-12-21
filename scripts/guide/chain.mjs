import { readFileSync } from 'node:fs';

// Each pass has its own conversation. Between tickets we charge the previous
// lead context once, with the historical one-hour write and read prices.
export function chainTotals({ ratesPerMillionUsd: rates, runs }) {
  const close = (x, y) => Math.abs(x - y) < 1e-8;
  const count = (x) => Number.isSafeInteger(x) && x >= 0;
  const cost = (tokens) =>
    Object.entries(rates).reduce((n, [key, rate]) => n + tokens[key] * rate, 0) / 1e6;
  if (!runs.length || runs.length % 2) throw Error('Expected complete pairs');
  const ids = runs[0].steps.map((s) => s.id);
  if (ids.length !== 8 || new Set(ids).size !== 8) throw Error('Expected eight distinct steps');
  return runs.map((run, i) => {
    const { steps } = run;
    if (
      run.side !== (i % 2 ? 'relais' : 'plain') ||
      run.pair !== Math.floor(i / 2) + 1 ||
      !Number.isFinite(run.closingUsd) ||
      run.closingUsd < 0 ||
      steps.length !== ids.length ||
      steps.some((s, j) => s.id !== ids[j])
    )
      throw Error('The chain pairs do not cover the same steps in order');
    for (const step of steps) {
      if (
        !Object.keys(rates).every((key) => count(step[key])) ||
        ![step.messages, step.requests, step.leadRequests, step.leadLast, step.peak].every(count) ||
        !step.requests ||
        step.leadLast > step.peak ||
        !Number.isFinite(step.usd) ||
        !close(cost(step), step.usd) ||
        step.leadRequests > step.requests ||
        !Number.isFinite(step.approvalWindowUsd) ||
        !Number.isFinite(step.leadUsd) ||
        step.approvalWindowUsd < 0 ||
        step.approvalWindowUsd > step.leadUsd + 1e-8 ||
        step.leadUsd > step.usd + 1e-8
      )
        throw Error('Check prices, roles and totals for ' + step.id);
    }
    const sum = (key) => steps.reduce((n, s) => n + s[key], 0);
    // The historical data omits reader costs and per-step approval counts.
    if (run.order !== undefined || run.spentUsd !== undefined || run.readerUsd !== undefined) {
      const approval = run.approvalTokens;
      if (approval || sum('approvalRequests')) {
        if (
          !approval ||
          !Object.keys(rates).every((key) => count(approval[key]) && approval[key] <= sum(key)) ||
          !close(cost(approval), sum('approvalWindowUsd'))
        )
          throw Error('Check the approval tokens for pair ' + run.pair);
      }
      if (
        !Number.isFinite(run.spentUsd) ||
        !Number.isFinite(run.readerUsd) ||
        run.readerUsd < 0 ||
        !close(run.spentUsd, run.closingUsd + run.readerUsd) ||
        run.passed !== steps.filter((s) => s.passed).length ||
        run.corrections !== sum('corrections') ||
        steps.some(
          (s) =>
            typeof s.passed !== 'boolean' ||
            !count(s.corrections) ||
            !count(s.approvalRequests) ||
            s.approvalRequests > s.leadRequests ||
            !count(s.approvalMessages) ||
            (s.approvalRequests === 0) !== (s.approvalWindowUsd === 0) ||
            s.approvalMessages + s.corrections + 1 > s.messages,
        )
      )
        throw Error('Check the closing cost, reader, approvals and corrections for pair ' + run.pair);
    }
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

function prices({ l, lang }) {
  const number = new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n) => l(number.format(n) + ' $', '$' + number.format(n));
}

// Keep both guide pages on the same pair of controls. Only round after averaging.
export function chainComparison(kit) {
  const money = prices(kit);
  const rows = chainTotals(chainData);
  const relais = rows.filter((run) => run.version === '0.15.1');
  if (relais.length !== 2) throw Error('Expected two runs of Relais 0.15.1');
  const controls = relais.map((run) => rows.find((r) => r.pair === run.pair && r.side === 'plain'));
  const mean = (runs) => money((runs[0].closed + runs[1].closed) / 2);
  return {
    plain: mean(controls),
    relais: mean(relais),
    approvals: money(relais[0].approvals + relais[1].approvals),
  };
}

export function chainChart({ l, lang, choices, p }) {
  const runs = chainTotals(chainData);
  const money = prices({ l, lang });
  const options = [
    [
      'measured',
      l('Mesuré', 'Measured'),
      l(
        'Coût des requêtes des huit étapes, accords compris. Les lecteurs indépendants sont exclus des trois vues.',
        'Requests across eight steps, including approvals. All three views exclude independent readers.',
      ),
    ],
    [
      'closed',
      l('Clôture', 'At close'),
      l(
        'Totaux à la fermeture des sessions, résumés automatiques compris. Un compactage ajoute environ 0,21 $ à Relais dans la paire 2.',
        'Totals at session close, including automatic summaries. A compaction adds about $0.21 to Relais in pair 2.',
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
    return `<section class="chain-pair"><h3>${l('Paire', 'Pair')} ${n}</h3>${row(plain)}${row(relais)}</section>`;
  };
  return choices(
    l('Coût des huit tickets', 'Cost of eight tickets'),
    options.map(([key, label, description]) => [
      label,
      `<div class="chain-chart" data-chain="${key}">${runs
        .filter((run) => run.side === 'plain')
        .map((run) => pair(key, run.pair))
        .join('')}</div>`,
      p(description),
    ]),
    'chain-cost',
  );
}
