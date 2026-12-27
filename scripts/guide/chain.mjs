import { readFileSync } from 'node:fs';
import { difference, models, usageLabels } from './usages.mjs';

// The eight related tickets again, one by one: the counters of every step of
// the runs that the table of all uses averages.
export const chainData = JSON.parse(
  readFileSync(new URL('../../docs/benchmarks/chain.json', import.meta.url), 'utf8'),
);

const close = (x, y) => Math.abs(x - y) < 1e-8;
const count = (x) => Number.isSafeInteger(x) && x >= 0;

// Refuses a file whose prices, roles or steps do not add up.
export function chainTotals({ ratesPerMillionUsd: rates, runs }) {
  const cost = (tokens) =>
    Object.entries(rates).reduce((n, [key, rate]) => n + tokens[key] * rate, 0) / 1e6;
  const ids = runs[0]?.steps.map((step) => step.id) ?? [];
  if (ids.length !== 8 || new Set(ids).size !== 8) throw Error('Expected eight distinct steps');
  return runs.map((run) => {
    const { steps } = run;
    const name = [run.side, run.version, run.closingUsd].filter(Boolean).join(' ');
    if (
      !['plain', 'relais'].includes(run.side) ||
      /^\d+\.\d+\.\d+$/.test(run.version) !== (run.side === 'relais') ||
      !(run.closingUsd > 0) ||
      steps.length !== ids.length ||
      steps.some((step, i) => step.id !== ids[i])
    )
      throw Error('The runs do not cover the same steps in order · ' + name);
    for (const step of steps) {
      if (
        !Object.keys(rates).every((key) => count(step[key])) ||
        ![step.messages, step.requests, step.leadRequests, step.leadLast, step.peak].every(count) ||
        !step.requests ||
        step.leadLast > step.peak ||
        !close(cost(step), step.usd) ||
        step.leadRequests > step.requests ||
        !(step.approvalWindowUsd >= 0) ||
        step.approvalWindowUsd > step.leadUsd + 1e-8 ||
        step.leadUsd > step.usd + 1e-8
      )
        throw Error(`Check prices, roles and totals for ${step.id} · ${name}`);
      // An approval read by the hook costs nothing: no request, no price.
      if (
        typeof step.passed !== 'boolean' ||
        ![step.corrections, step.approvalRequests, step.approvalMessages].every(count) ||
        step.approvalRequests > step.leadRequests ||
        (step.approvalRequests === 0) !== (step.approvalWindowUsd === 0) ||
        step.approvalMessages + step.corrections + 1 > step.messages
      )
        throw Error(`Check approvals and corrections for ${step.id} · ${name}`);
    }
    const sum = (key) => steps.reduce((n, step) => n + step[key], 0);
    if (
      !(run.readerUsd >= 0) ||
      !close(run.spentUsd, run.closingUsd + run.readerUsd) ||
      run.passed !== steps.filter((step) => step.passed).length ||
      run.corrections !== sum('corrections')
    )
      throw Error('Check the closing cost, reader, approvals and corrections · ' + name);
    return {
      side: run.side,
      measured: sum('usd'),
      closed: run.closingUsd,
      messages: sum('messages'),
      requests: sum('requests'),
      approvals: sum('approvalWindowUsd'),
      agents: sum('requests') - sum('leadRequests'),
    };
  });
}

// Every run counts, on both sides. One control can be unusually cheap or
// costly, and choosing among them would choose the result.
export function chainResult(data) {
  chainTotals(data);
  const sides = ['plain', 'relais'].map((side) => data.runs.filter((run) => run.side === side));
  if (sides.some((runs) => !runs.length)) throw Error('Both sides are needed');
  const [version, other] = new Set(sides[1].map((run) => run.version));
  if (other) throw Error('Two versions of Relais');
  if (data.runs.some((run) => run.passed !== run.steps.length || run.corrections))
    throw Error('Review the quality of the runs before comparing them');
  const compare = (read) => {
    const prices = sides.map((runs) => runs.map(read));
    const [plain, relais] = prices.map((usd) => usd.reduce((n, value) => n + value, 0) / usd.length);
    // One ticket follows the rule of the whole: a percentage only when the gap is clear.
    return { plain, relais, change: difference(...prices) };
  };
  return {
    version,
    model: data.model,
    passes: sides.map((runs) => runs.length),
    total: compare((run) => run.closingUsd),
    steps: data.runs[0].steps.map(({ id }, i) => ({ id, ...compare((run) => run.steps[i].usd) })),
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

// The header and the rows of the table of the benchmark page, checked against it.
export function chainCells(kit, data = chainData) {
  const text = usageLabels(kit);
  const { steps } = chainResult(data);
  const heads = [
    ['Ticket', 'Ticket'],
    ['Claude Code seul', 'Claude Code alone'],
    ['Avec Relais', 'With Relais'],
    ['Écart', 'Difference'],
  ];
  return [
    heads.map((names) => kit.l(...names)),
    ...steps.map((step) => [
      ...[kit.l(...titles[step.id]), text.usd(step.plain), text.usd(step.relais)],
      text.change(step.change),
    ]),
  ];
}

export function chainChart(kit, data = chainData) {
  const { l } = kit;
  const text = usageLabels(kit);
  const { version, model, passes, total, steps } = chainResult(data);
  const sign = (change) => (change < -0.005 ? 'lower' : change > 0.005 ? 'higher' : 'equal');
  const runs = (n) => l(`${n} passage${n > 1 ? 's' : ''}`, `${n} run${n > 1 ? 's' : ''}`);
  const row = (name, value, side) =>
    `<div class="chain-row ${side}"><span>${name}</span><b>${text.usd(value)}</b><div aria-hidden="true"><i style="width:${((value / Math.max(total.plain, total.relais)) * 100).toFixed(2)}%"></i></div></div>`;
  const gap = text.usd(Math.abs(total.plain - total.relais));
  const clear = ({ change }) => change !== 'unclear';
  const headline = clear(total)
    ? `<strong class="${sign(total.change)}">${text.change(total.change)}</strong><span>${total.change < 0 ? l(`${gap} d’économie`, `${gap} saved`) : l(`${gap} de surcoût`, `${gap} extra`)}</span>`
    : `<strong>${l('Pas d’écart net', 'No clear difference')}</strong><span>${l(`${gap} d’écart en moyenne. Les prix des deux côtés se recoupent.`, `${gap} apart on average. The prices of both sides overlap.`)}</span>`;
  const settled = steps.filter(clear).length;
  const each = settled
    ? l(
        `Pris un par un, ${settled} ticket${settled > 1 ? 's' : ''} sur ${steps.length} montre${settled > 1 ? 'nt' : ''} un écart net.`,
        `Taken one by one, ${settled} of ${steps.length} tickets show${settled > 1 ? '' : 's'} a clear difference.`,
      )
    : l(
        'Pris un par un, aucun ticket ne montre d’écart net.',
        'Taken one by one, no ticket shows a clear difference.',
      );
  const ticket = (step) => `<div class="chain-step">
        <dt>${l(...titles[step.id])}</dt>
        <dd class="chain-change ${sign(step.change)}">${text.change(step.change)}</dd>
        <dd class="chain-figures"><span><span class="srOnly">Claude Code </span>${text.usd(step.plain)}</span><span aria-hidden="true">→</span><strong><span class="srOnly">Relais </span>${text.usd(step.relais)}</strong></dd>
      </div>`;
  return `<div class="chain-cost"><section class="chain-chart">
      <h2>${l('8 tickets liés', '8 related tickets')} · Relais ${version} · ${models[model]}</h2>
      <div class="chain-total">${headline}</div>
      ${row(l('Claude Code seul, ', 'Claude Code alone, ') + runs(passes[0]), total.plain, 'plain')}
      ${row(l('Avec Relais, ', 'With Relais, ') + runs(passes[1]), total.relais, 'relais')}
      <p class="chain-count">${each}</p>
      <h3>${l('Coût par ticket', 'Cost per ticket')}</h3>
      <p class="chain-key">Claude Code → ${l('avec Relais', 'with Relais')}</p>
      <dl>${steps.map(ticket).join('')}</dl>
    </section></div>`;
}
