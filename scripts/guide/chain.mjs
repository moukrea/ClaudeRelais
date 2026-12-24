import { readFileSync } from 'node:fs';
import { models, verdict as judge } from './usages.mjs';

// What a control paid for the benchmark is no cost of the work. One carried the
// online memory of the account that measured it: the estimate is kept beside the raw
// total. Another changed account on its way, so that it wrote again what it would have
// read, and answered a correction that the judge was wrong to ask for.
export const aside = ({ movedTokens = 0, wrongCorrection = {} }) => {
  const { ratesPerMillionUsd: rates } = chainData;
  const answered = Object.entries(wrongCorrection).reduce(
    (n, [key, tokens]) => n + tokens * rates[key],
    0,
  );
  return (movedTokens * (rates.cache60 - rates.cacheRead) + answered) / 1e6;
};
export const own = (run) =>
  run.closingUsd - (run.memoryUsd ?? 0) - run.steps.reduce((n, step) => n + aside(step), 0);

// The first pairs ran on the model of the file. The later ones name theirs.
export const modelOf = ({ model }, run) => run.model ?? model;

// Each pass has its own conversation. Between tickets we charge the previous
// lead context once, with the historical one-hour write and read prices.
export function chainTotals(data) {
  const { ratesPerMillionUsd: rates, runs } = data;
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
      modelOf(data, run) !== modelOf(data, runs[i ^ 1]) ||
      !Number.isFinite(run.closingUsd) ||
      run.closingUsd < 0 ||
      !(own(run) > 0) ||
      own(run) > run.closingUsd ||
      steps.length !== ids.length ||
      steps.some((s, j) => s.id !== ids[j])
    )
      throw Error('The chain pairs do not cover the same steps in order');
    for (const step of steps) {
      if (
        !Object.keys(rates).every((key) => count(step[key])) ||
        ![step.messages, step.requests, step.leadRequests, step.leadLast, step.peak].every(count) ||
        !count(step.movedTokens ?? 0) ||
        step.movedTokens > step.cache60 ||
        (step.wrongCorrection &&
          (!step.corrections ||
            !Object.keys(rates).every(
              (key) => count(step.wrongCorrection[key]) && step.wrongCorrection[key] <= step[key],
            ))) ||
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

function prices({ l, lang }, digits = 2) {
  const number = new Intl.NumberFormat(lang, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return (n) => l(number.format(n) + ' $', '$' + number.format(n));
}

// A control only belongs to the run that started with the same project.
// Never mix earlier releases or other models into the latest result.
export function latestChain(data) {
  chainTotals(data);
  const { runs } = data;
  const { version } = runs.at(-1);
  const model = modelOf(data, runs.at(-1));
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Missing Relais version');
  const pairs = [];
  const latest = (run) => run?.version === version && modelOf(data, run) === model;
  for (let i = runs.length - 1; latest(runs[i]); i -= 2) {
    const pair = runs.slice(i - 1, i + 1);
    const corrected = (run) => run.steps.some((step) => step.corrections && !step.wrongCorrection);
    if (pair.some((run) => run.passed !== run.steps.length || corrected(run) || !run.closingUsd))
      throw Error('Review the quality and closing costs before comparing runs');
    pairs.unshift(pair);
  }
  const compare = (group) => {
    const mean = (side, read) => group.reduce((n, pair) => n + read(pair[side]), 0) / group.length;
    const cost = (read) => {
      const plain = mean(0, read);
      const relais = mean(1, read);
      if (!plain) throw Error('Missing comparison cost');
      return { plain, relais, change: (relais - plain) / plain };
    };
    return {
      total: cost(own),
      steps: group[0][0].steps.map(({ id }, i) => ({
        id,
        ...cost((run) => run.steps[i].usd - aside(run.steps[i])),
      })),
    };
  };
  // One control can be unusually cheap or costly: keep all of them in sight.
  const controls = runs.filter((run) => run.side === 'plain' && modelOf(data, run) === model).map(own);
  return {
    version,
    model,
    controls: {
      count: controls.length,
      lowest: Math.min(...controls),
      highest: Math.max(...controls),
      average: controls.reduce((n, usd) => n + usd, 0) / controls.length,
    },
    average: compare(pairs),
    trials: pairs.map((pair) => compare([pair])),
    // Every control of this model counts, those of earlier versions included.
    verdict: judge(
      controls,
      pairs.map(([, relais]) => own(relais)),
    ),
    approvals: pairs.reduce(
      (sum, [, run]) => sum + run.steps.reduce((n, step) => n + step.approvalWindowUsd, 0),
      0,
    ),
  };
}

export function chainComparison(kit) {
  const money = prices(kit);
  const { average, version, controls, trials, model, verdict } = latestChain(chainData);
  const settled = verdict !== 'unclear';
  const word = (count) => {
    const [fr, en] = [
      ['deux', 'trois', 'quatre', 'cinq', 'six'],
      ['two', 'three', 'four', 'five', 'six'],
    ].map((words) => words[count - 2]);
    if (!fr) throw Error('Review the guide: its texts describe two to six runs');
    return kit.l(fr, en);
  };
  const percent = new Intl.NumberFormat(kit.lang, { style: 'percent', maximumFractionDigits: 1 });
  // The pairs of the model before this one come first, with their own numbers.
  const earlier = chainData.runs.filter((run) => modelOf(chainData, run) !== model);
  const before = latestChain({ ...chainData, runs: earlier });
  return {
    plain: money(average.total.plain),
    relais: money(average.total.relais),
    version,
    model: models[model],
    trials: word(trials.length),
    settled,
    judged: kit.l(
      ...{
        apart: [
          'Les prix des deux côtés ne se recoupent pas.',
          'The prices of both sides do not overlap.',
        ],
        ranked: [
          `Quelques prix se recoupent, mais un test statistique face à nos ${word(controls.count)} passages sans Relais rend le hasard improbable (Mann-Whitney, moins de 5 %).`,
          `Some prices overlap, but a statistical test against our ${word(controls.count)} runs without Relais makes chance unlikely (Mann-Whitney, under 5%).`,
        ],
        unclear: [
          'Les prix des deux côtés se recoupent : **le hasard peut expliquer cet écart**.',
          'The prices of both sides overlap: **chance alone may explain this gap**.',
        ],
      }[verdict],
    ),
    before: {
      model: models[before.model],
      version: before.version,
      saving: percent.format(-before.average.total.change),
    },
    controls: {
      lowest: money(controls.lowest),
      highest: money(controls.highest),
      average: money(controls.average),
      saving: percent.format(1 - average.total.relais / controls.average),
    },
  };
}

const titles = {
  '01-loan-rules': ['Règles de prêt', 'Loan rules'],
  '02-late-fees': ['Pénalités de retard', 'Late fees'],
  '03-reservations': ['Réservations', 'Reservations'],
  '04-renewals': ['Renouvellements', 'Renewals'],
  '05-rules-card': ['Fiche à imprimer', 'Printable rules'],
  '06-suspensions': ['Suspensions', 'Suspensions'],
  '07-statement': ['Relevé de compte', 'Account statement'],
  '08-loan-terms': ['Conditions de prêt', 'Loan terms'],
};

export function chainChart(kit) {
  const { l, lang, choices } = kit;
  const { version, average, trials, model, verdict } = latestChain(chainData);
  const money = prices(kit);
  const precise = prices(kit, 3);
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 });
  const difference = (change) => {
    if (!change) return l('Même coût', 'Same cost');
    const value = Math.abs(change);
    const amount = value < 0.0005 ? '&lt; ' + percent.format(0.001) : percent.format(value);
    return change > 0
      ? l(`${amount} de plus`, `${amount} more`)
      : l(`${amount} de moins`, `${amount} less`);
  };
  const sign = (change) => (change < 0 ? 'lower' : change > 0 ? 'higher' : 'equal');
  const compare = ({ total, steps }, i) => {
    const { plain, relais, change } = total;
    const label = i ? l(`Essai ${i}`, `Run ${i}`) : l('Moyenne', 'Average');
    const row = (name, value, side) =>
      `<div class="chain-row ${side}"><span>${name}</span><b>${money(value)}</b><div aria-hidden="true"><i style="width:${((value / Math.max(plain, relais)) * 100).toFixed(2)}%"></i></div></div>`;
    const lower = steps.filter((s) => s.change < 0).length;
    const note = l(
      `Relais coûte moins cher sur ${lower} des ${steps.length} tickets.`,
      `Relais costs less on ${lower} of ${steps.length} tickets.`,
    );
    const delta = Math.abs(plain - relais);
    const gap =
      change > 0
        ? l(`${money(delta)} de surcoût`, `${money(delta)} extra`)
        : l(`${money(delta)} d’économie`, `${money(delta)} saved`);
    const ticket = (s) => {
      const price = s.change && money(s.plain) === money(s.relais) ? precise : money;
      return `<div class="chain-step">
        <dt>${l(...titles[s.id])}</dt>
        <dd class="chain-change ${sign(s.change)}">${difference(s.change)}</dd>
        <dd class="chain-figures"><span><span class="srOnly">Claude Code </span>${price(s.plain)}</span><span aria-hidden="true">→</span><strong><span class="srOnly">Relais </span>${price(s.relais)}</strong></dd>
      </div>`;
    };
    return [
      label,
      `<section class="chain-chart" data-chain="${i}">
      <h2>${l('8 tickets liés', '8 related tickets')} · Relais ${version} · ${models[model]}</h2>
      <div class="chain-total">${i || verdict !== 'unclear' ? `<strong class="${sign(change)}">${difference(change)}</strong><span>${gap}</span>` : `<strong>${l('Pas d’écart net', 'No clear difference')}</strong><span>${l(`${money(delta)} d’écart en moyenne. Les prix des deux côtés se recoupent.`, `${money(delta)} apart on average. The prices of both sides overlap.`)}</span>`}</div>
      ${row(l('Claude Code seul', 'Claude Code alone'), plain, 'plain')}
      ${row(l('Avec Relais', 'With Relais'), relais, 'relais')}
      <p class="chain-count">${note}</p>
      <h3>${l('Coût par ticket', 'Cost per ticket')}</h3>
      <p class="chain-key">Claude Code → ${l('avec Relais', 'with Relais')}</p>
      <dl>${steps.map(ticket).join('')}</dl>
    </section>`,
    ];
  };
  // An average of one run would only repeat it.
  if (trials.length === 1) return `<div class="chain-cost">${compare(average, 0)[1]}</div>`;
  return choices(
    l('Coût des huit tickets', 'Cost of eight tickets'),
    [average, ...trials].map(compare),
    'chain-cost',
  );
}
