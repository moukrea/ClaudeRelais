import { readFileSync } from 'node:fs';

// The other ways of working, measured on both sides with the same requests and
// options. Each record is one pass: counters, prices and what ran, no text.
export const usageData = JSON.parse(
  readFileSync(new URL('../../docs/benchmarks/usages.json', import.meta.url), 'utf8'),
);

export const usageCases = {
  everyday: ['Demandes courtes et questions', 'Short requests and questions'],
  long: ['Longue conversation', 'Long conversation'],
  heavy: ['Conversation déjà lourde', 'Conversation already heavy'],
  orchestration: ['Travaux en parallèle', 'Work in parallel'],
  backlog: ['Treize travaux en un message', 'Thirteen pieces in one message'],
  chain: ['Huit tickets liés', 'Eight related tickets'],
};
export const models = {
  'claude-opus-5-6': 'Opus 5.6',
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-6': 'Sonnet 5.6',
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-fable-5-2': 'Fable 5.2',
};

// Two passes of one side can differ by more than this.
const chance = 0.15;

// In how many ways n prices can stand above m others u times in all.
function ways(n, m, u) {
  if (u < 0) return 0;
  return n && m ? ways(n - 1, m, u - m) + ways(n, m - 1, u) : Number(u === 0);
}

// When a pass of one side costs as much as one of the other, chance alone may
// explain the gap between the averages. From four passes a side, their ranks
// tell more than the extremes: the exact test of Mann and Whitney settles it
// when chance would sort them this well less than one time in twenty.
export function verdict(plain, relais) {
  const pairs = relais.flatMap((usd) => plain.map((other) => usd - other));
  const crossed = Math.min(...[1, -1].map((side) => pairs.filter((gap) => gap * side >= 0).length));
  if (!crossed) return 'apart';
  if (Math.min(plain.length, relais.length) < 4) return 'unclear';
  const count = pairs.map((_, u) => ways(relais.length, plain.length, u));
  const sum = (list) => list.reduce((n, value) => n + value, 0);
  // Every way counts, the one where no price crosses included.
  const all = sum(count) + ways(relais.length, plain.length, pairs.length);
  return (2 * sum(count.slice(0, crossed + 1))) / all < 0.05 ? 'ranked' : 'unclear';
}

// Two single passes never overlap, so a small gap between them says nothing.
export function difference(plain, relais) {
  const [alone, helped] = [plain, relais].map((usd) => usd.reduce((n, v) => n + v, 0) / usd.length);
  const change = helped / alone - 1;
  const small = plain.length + relais.length === 2 && Math.abs(change) < chance;
  return small || verdict(plain, relais) === 'unclear' ? 'unclear' : change;
}

// Passes of the same case, model, effort, options and absence are averaged,
// side by side. A row without both sides, with two versions of Relais, or whose
// sides ran on other versions of Claude Code, is refused. So are two builds of
// Relais that go by the same version.
export function usageRows({ runs }) {
  const groups = new Map();
  const builds = new Map();
  for (const run of runs) {
    const options = [run.extensions, run.memory, run.window ?? 0, run.awayMinutes ? 1 : 0];
    const key = [run.case, run.model, run.effort, ...options].join(' ');
    if (!usageCases[run.case] || !models[run.model]) throw Error('Unknown case or model · ' + key);
    if (!groups.has(key)) groups.set(key, { plain: [], relais: [] });
    groups.get(key)[run.side].push(run);
    if (run.side === 'plain') continue;
    const { version, relais } = run;
    if (!builds.has(version)) builds.set(version, relais);
    if (builds.get(version) !== relais)
      throw Error('Two builds of Relais under one version · ' + version);
  }
  return [...groups.entries()].map(([key, { plain, relais }]) => {
    if (!plain.length || !relais.length) throw Error('Both sides are needed · ' + key);
    const { case: scenario, model, effort, awayMinutes: away, extensions } = plain[0];
    const { version } = relais[0];
    if (relais.some((run) => run.version !== version)) throw Error('Two versions of Relais · ' + key);
    // Claude Code updates itself between two passes: each side needs both versions.
    const [claude, other] = [plain, relais].map((side) =>
      [...new Set(side.map((run) => run.claude))].sort(),
    );
    if (claude.join() !== other.join()) throw Error('Other versions of Claude Code · ' + key);
    const side = (list) => {
      const sum = (field) => list.reduce((n, run) => n + run[field], 0);
      const cost = (field) => {
        const prices = list.map((run) => run[field]);
        return {
          prices,
          average: sum(field) / list.length,
          lowest: Math.min(...prices),
          highest: Math.max(...prices),
        };
      };
      return {
        passes: list.length,
        steps: sum('steps'),
        passed: sum('passed'),
        closing: cost('closingUsd'),
        measured: cost('measuredUsd'),
      };
    };
    const [alone, helped] = [side(plain), side(relais)];
    // A pass that leaves work undone costs less for that reason alone.
    const equal = ['steps', 'passed'].every(
      (count) => alone[count] * helped.passes === helped[count] * alone.passes,
    );
    const change = (cost) => (equal ? difference(alone[cost].prices, helped[cost].prices) : 'unequal');
    return {
      ...{ scenario, model, effort, away, extensions, version, claude },
      ...{ plain: alone, relais: helped },
      ...{ change: change('closing'), measured: change('measured') },
    };
  });
}

export function usageLabels({ l, lang }) {
  const number = new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 });
  const usd = (n) => l(number.format(n) + ' $', '$' + number.format(n));
  const without = {
    unequal: l('non comparable', 'not comparable'),
    unclear: l('pas d’écart net', 'no clear difference'),
  };
  return {
    // Relais never loads the plugins of the person who measures.
    name: ({ scenario, away, extensions }) =>
      l(...usageCases[scenario]) +
      (away ? l(', une heure d’absence', ', an hour away') : '') +
      (extensions === 'own'
        ? l(', avec des plugins côté Claude Code seul', ', with plugins in Claude Code alone')
        : ''),
    model: (row) => `${models[row.model]}, ${row.effort}`,
    usd,
    passes: ({ passes, closing: { lowest, highest } }) =>
      passes === 1
        ? l('1 passage', '1 run')
        : l(
            `${passes} passages, de ${number.format(lowest)} à ${usd(highest)}`,
            `${passes} runs, ${usd(lowest)} to ${usd(highest)}`,
          ),
    change: (n) =>
      without[n] ??
      (Math.abs(n) < 0.005
        ? l('identique', 'same')
        : n < 0
          ? l(`${percent.format(-n)} de moins`, `${percent.format(-n)} less`)
          : l(`${percent.format(n)} de plus`, `${percent.format(n)} more`)),
    steps: ({ passed, steps }) => l(`${passed} sur ${steps}`, `${passed} of ${steps}`),
  };
}

// What to read above and below the table: what a few passes can tell, then
// which part of the gap a setting of Claude Code gives without Relais.
export function usageNotes({ l, lang }, rows) {
  const list = new Intl.ListFormat(lang);
  const versions = (tool) => list.format([...new Set(rows.flatMap((row) => row[tool]))].sort());
  return [
    l(
      `Mesuré avec Relais ${versions('version')}, sur Claude Code ${versions('claude')}. Quelques passages par côté donnent un ordre de grandeur, pas une preuve. Un pourcentage n’apparaît que si les deux fourchettes ne se recoupent pas et si les deux côtés ont réussi la même part des étapes. Avec un seul passage de chaque côté, il faut aussi au moins 15\u00a0% d’écart. Avec au moins quatre passages par côté, des prix peuvent se recouper si un test statistique rend le hasard improbable (Mann-Whitney, moins de 5\u00a0%).`,
      `Measured with Relais ${versions('version')}, on Claude Code ${versions('claude')}. A few runs per side give an order of magnitude, not a proof. A percentage appears only when the two ranges do not overlap and both sides passed the same share of steps. With a single run on each side, the gap must also reach 15%. With at least four runs per side, some prices may overlap if a statistical test makes chance unlikely (Mann-Whitney, under 5%).`,
    ),
    l(
      'Relais désactive les réponses que Claude Code suggère en gris. Cela explique au moins la moitié de l’écart sur les demandes courtes, sauf à l’effort max. `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` apporte ce gain sans Relais.',
      'Relais turns off the replies that Claude Code suggests in grey. This explains at least half of the gap on short requests, except at max effort. `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` gives this saving without Relais.',
    ),
  ];
}

// The table of the README: the usual model and effort, and the total alone. The
// eight tickets have a section of their own there.
export function usageBrief(kit, rows) {
  const text = usageLabels(kit);
  const head = [
    ['Usage', 'Use'],
    ['Claude Code seul', 'Claude Code alone'],
    ['Avec Relais', 'With Relais'],
    ['Coût avec Relais', 'Cost with Relais'],
  ];
  const usual = ({ scenario, model, effort }) =>
    scenario !== 'chain' && model === 'claude-opus-5-6' && effort === 'high';
  return [
    head.map((names) => kit.l(...names)),
    ...rows.filter(usual).map((row) => {
      const [alone, helped] = [row.plain, row.relais].map((side) => text.usd(side.closing.average));
      return [text.name(row), alone, helped, text.change(row.change)];
    }),
  ];
}

// The header and the rows of the full table written in Markdown in the page of
// the benchmark, which is checked against these.
export function usageCells(kit, rows) {
  const text = usageLabels(kit);
  const cost = (side) => `${text.usd(side.closing.average)} (${text.passes(side)})`;
  const head = [
    ['Usage', 'Use'],
    ['Modèle et effort', 'Model and effort'],
    ['Claude Code seul', 'Claude Code alone'],
    ['Avec Relais', 'With Relais'],
    ['Coût avec Relais', 'Cost with Relais'],
    ['Sans réponses suggérées ni compactages', 'Without suggested replies or compactions'],
    ['Étapes réussies', 'Steps passed'],
  ];
  return [
    head.map((names) => kit.l(...names)),
    ...rows.map((row) => [
      ...[text.name(row), text.model(row), cost(row.plain), cost(row.relais)],
      ...[text.change(row.change), text.change(row.measured)],
      `${text.steps(row.plain)} · ${text.steps(row.relais)}`,
    ]),
  ];
}

// The same table in the guide.
export function usageTable(kit, rows = usageRows(usageData)) {
  const { l, p } = kit;
  const text = usageLabels(kit);
  const [above, below] = usageNotes(kit, rows);
  const [plain, relais] = ['Claude Code', l('Avec Relais', 'With Relais')];
  // On a phone a row becomes a card, whose cells name themselves.
  const cell = (side, name) =>
    `<td data-label="${name}">${text.usd(side.closing.average)}<small>${text.passes(side)}</small><small>${text.steps(side)} ${l('étapes', 'steps')}</small></td>`;
  const change = ({ change, measured }) => {
    const rest = l('sans réponses suggérées ni compactages', 'without suggested replies or compactions');
    // The same words twice would add nothing.
    const more = measured === change ? '' : `<small>${text.change(measured)} ${rest}</small>`;
    return `<td class="${change < -0.005 ? 'less' : ''}">${text.change(change)}${more}</td>`;
  };
  return `${p(above)}<div class="tableWrap"><table class="measures usages">
  <thead><tr><th>${l('Usage', 'Use')}</th><th>${plain}</th><th>${relais}</th><th>${l('Coût', 'Cost')}</th></tr></thead>
  <tbody>${rows
    .map(
      (row) =>
        `<tr><th>${text.name(row)}<small>${text.model(row)}</small></th>${cell(row.plain, plain)}${cell(row.relais, relais)}${change(row)}</tr>`,
    )
    .join('')}</tbody></table></div>${p(below)}`;
}
