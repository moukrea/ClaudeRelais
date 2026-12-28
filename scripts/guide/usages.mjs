import { readFileSync } from 'node:fs';

// Every way of working measured on both sides with the same requests and
// options. Each record is one pass: counters, prices and what ran, no text.
export const usageData = JSON.parse(
  readFileSync(new URL('../../docs/benchmarks/usages.json', import.meta.url), 'utf8'),
);

export const usageCases = {
  everyday: ['Demandes courtes et questions', 'Short requests and questions'],
  scoped: ['Six correctifs séparés', 'Six separate fixes'],
  chain: ['Huit tickets liés', 'Eight related tickets'],
  backlog: ['Treize travaux en un message', 'Thirteen pieces in one message'],
  orchestration: ['Travaux en parallèle', 'Work in parallel'],
  heavy: ['Conversation déjà lourde', 'Conversation already heavy'],
  long: ['Longue conversation', 'Long conversation'],
  shared: ['Liste laissée à deux postes', 'List left to two devices'],
};
// What the person does in each of them, in one line.
const about = {
  everyday: [
    'Neuf étapes : un bug mal décrit, des questions, un changement d’avis, un envoi.',
    'Nine steps: a vague bug report, questions, a change of mind, a push.',
  ],
  scoped: [
    'Six petits bugs sans lien, une conversation neuve pour chacun.',
    'Six small unrelated bugs, a new conversation for each.',
  ],
  chain: [
    'Huit demandes à la suite, chacune s’appuie sur les précédentes.',
    'Eight requests in a row, each one building on the last.',
  ],
  backlog: [
    'Toute une version demandée d’un coup, puis une dernière demande.',
    'A whole release asked for at once, then one more request.',
  ],
  orchestration: [
    'Quatre morceaux confiés aux sous-agents de Claude Code, puis une suite.',
    'Four pieces handed to the subagents of Claude Code, then a follow-up.',
  ],
  heavy: [
    '280\u00a0000 tokens déjà en contexte, puis deux gros changements.',
    '280,000 tokens already in context, then two large changes.',
  ],
  long: [
    'Dix-sept étapes et plusieurs compactages dans la même conversation.',
    'Seventeen steps and several compactions in the same conversation.',
  ],
  shared: [
    'Treize travaux, personne au clavier. En face, une session de Claude Code pour chacun.',
    'Thirteen pieces, nobody at the keyboard. Against one Claude Code session for each.',
  ],
};
export const models = {
  'claude-opus-5-6': 'Opus 5.6',
  'claude-fable-5-2': 'Fable 5.2',
  'claude-sonnet-5-6': 'Sonnet 5.6',
  'claude-haiku-5-5': 'Haiku 5.5',
};
const efforts = ['low', 'medium', 'high', 'xhigh', 'max'];
// The usual model and effort come first, then the list that runs by itself,
// then the other models and efforts.
const usual = ({ model, effort }) => model === 'claude-opus-5-6' && effort === 'high';
const kinds = [(row) => usual(row), (row) => row.scenario === 'shared', () => true];
const rank = (row) => [
  kinds.findIndex((kind) => kind(row)),
  Object.keys(usageCases).indexOf(row.scenario),
  Object.keys(models).indexOf(row.model),
  efforts.indexOf(row.effort),
];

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
// side by side. Only one version of Relais is published at a time, from a
// single build. A row without both sides, or whose sides ran on other versions
// of Claude Code, is refused too.
export function usageRows({ runs }) {
  const groups = new Map();
  let published;
  for (const run of runs) {
    const options = [run.extensions, run.memory, run.window ?? 0, run.awayMinutes ? 1 : 0];
    const key = [run.case, run.model, run.effort, ...options].join(' ');
    if (!usageCases[run.case] || !models[run.model] || !efforts.includes(run.effort))
      throw Error('Unknown case, model or effort · ' + key);
    if (!groups.has(key)) groups.set(key, { plain: [], relais: [] });
    groups.get(key)[run.side].push(run);
    if (run.side === 'plain') continue;
    const { version, relais } = run;
    published ??= { version, relais };
    if (published.version !== version) throw Error('Two versions of Relais · ' + key);
    if (published.relais !== relais) throw Error('Two builds of Relais under one version · ' + version);
  }
  const rows = [...groups.entries()].map(([key, { plain, relais }]) => {
    if (!plain.length || !relais.length) throw Error('Both sides are needed · ' + key);
    const { case: scenario, model, effort, awayMinutes: away, extensions } = plain[0];
    const { version } = relais[0];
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
        minutes: sum('minutes') / list.length,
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
  // The order of the file is the order of the passes, which tells nothing.
  return rows.sort((a, b) => {
    const [first, second] = [rank(a), rank(b)];
    const place = first.findIndex((n, i) => n !== second[i]);
    return place < 0 ? 0 : first[place] - second[place];
  });
}

export function usageLabels({ l, lang }) {
  const number = new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 });
  const usd = (n) => l(number.format(n) + ' $', '$' + number.format(n));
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
    about: ({ scenario }) => l(...about[scenario]),
    model: (row) => `${models[row.model]}, ${row.effort}`,
    usd,
    percent: (n) => percent.format(n),
    passes: ({ passes, closing: { lowest, highest } }) =>
      passes === 1
        ? l('1 passage', '1 run')
        : number.format(lowest) === number.format(highest)
          ? l(`${passes} passages à ${usd(lowest)}`, `${passes} runs at ${usd(lowest)}`)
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

// The whole table in two or three sentences, for a page that only quotes it.
export function usageSummary(kit, rows = usageRows(usageData)) {
  const { l } = kit;
  const text = usageLabels(kit);
  const saved = rows.filter(({ change }) => change < -0.005).map(({ change }) => -change);
  const dearer = rows.filter(({ change }) => change > 0.005).length;
  const incomplete = rows.filter(({ change }) => change === 'unequal');
  const unequal = incomplete.length;
  const complete = incomplete.every(({ relais }) => relais.passed === relais.steps);
  const others = rows.length - saved.length - dearer - unequal;
  if (!saved.length) throw Error('Review the guide: its texts announce a saving');
  const [low, high] = [Math.min(...saved), Math.max(...saved)].map(text.percent);
  const { version } = rows[0];
  const range =
    low === high ? l(`de ${low}`, `by ${low}`) : l(`de ${low} à ${high}`, `by ${low} to ${high}`);
  return [
    l(
      `Relais ${version} coûte moins cher dans ${saved.length} des ${rows.length} situations mesurées, ${range}.`,
      `Relais ${version} costs less in ${saved.length} of the ${rows.length} situations measured, ${range}.`,
    ),
    others
      ? l(
          `Dans ${others === 1 ? 'une autre' : `${others} autres`}, l’écart est trop petit ou trop variable pour conclure.`,
          `In ${others === 1 ? 'one other' : `${others} others`}, the gap is too small or too variable to tell.`,
        )
      : '',
    dearer
      ? l(
          `Il coûte plus cher dans ${dearer === 1 ? 'une situation' : `${dearer} situations`}.`,
          `It costs more in ${dearer === 1 ? 'one situation' : `${dearer} situations`}.`,
        )
      : '',
    unequal
      ? l(
          `Dans ${unequal === 1 ? 'une dernière' : `les ${unequal} dernières`}, ${complete ? 'Claude Code seul a manqué des étapes et Relais aucune' : 'les deux côtés n’ont pas réussi la même part des étapes'}\u00a0: leurs prix ne se comparent pas.`,
          `In ${unequal === 1 ? 'a last one' : `the last ${unequal}`}, ${complete ? 'Claude Code alone missed steps and Relais none' : 'the two sides did not pass the same share of steps'}, so their prices do not compare.`,
        )
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// What to read above and below the table: what a few passes can tell, then
// which part of the gap a setting of Claude Code gives without Relais.
export function usageNotes({ l, lang }, rows) {
  const list = new Intl.ListFormat(lang);
  const claude = list.format([...new Set(rows.flatMap((row) => row.claude))].sort());
  return [
    l(
      `Mesuré avec Relais ${rows[0].version}, sur Claude Code ${claude}. Quelques passages par côté donnent un ordre de grandeur, pas une preuve. Un pourcentage n’apparaît que si les deux fourchettes ne se recoupent pas et si les deux côtés ont réussi la même part des étapes. Avec un seul passage de chaque côté, il faut aussi au moins 15\u00a0% d’écart. Avec au moins quatre passages par côté, des prix peuvent se recouper si un test statistique rend le hasard improbable (Mann-Whitney, moins de 5\u00a0%).`,
      `Measured with Relais ${rows[0].version}, on Claude Code ${claude}. A few runs per side give an order of magnitude, not a proof. A percentage appears only when the two ranges do not overlap and both sides passed the same share of steps. With a single run on each side, the gap must also reach 15%. With at least four runs per side, some prices may overlap if a statistical test makes chance unlikely (Mann-Whitney, under 5%).`,
    ),
    l(
      'Relais désactive les réponses que Claude Code suggère en gris\u00a0: c’est une partie du gain sur les demandes courtes. Le tableau donne aussi l’écart sans elles. Pour avoir cette partie sans Relais, règle `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`.',
      'Relais turns off the replies that Claude Code suggests in grey: this is part of the saving on short requests. The table also gives the gap without them. To get this part without Relais, set `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`.',
    ),
  ];
}

// The kinds of work with the usual model, then the other models and efforts.
export const usageGroups = (rows) => {
  const other = (row) => rank(row)[0] === kinds.length - 1;
  return [rows.filter((row) => !other(row)), rows.filter(other)];
};

const heads = {
  use: ['Usage', 'Use'],
  model: ['Modèle et effort', 'Model and effort'],
  plain: ['Claude Code seul', 'Claude Code alone'],
  relais: ['Avec Relais', 'With Relais'],
  change: ['Coût avec Relais', 'Cost with Relais'],
  rest: ['Sans réponses suggérées ni compactages', 'Without suggested replies or compactions'],
  steps: ['Étapes réussies', 'Steps passed'],
};

// Both tables of the README: the total alone.
export function usageBrief(kit, rows) {
  const text = usageLabels(kit);
  return usageGroups(rows).map((group) => [
    [heads.use, heads.model, heads.plain, heads.relais, heads.change].map((names) => kit.l(...names)),
    ...group.map((row) => {
      const [alone, helped] = [row.plain, row.relais].map((side) => text.usd(side.closing.average));
      return [text.name(row), text.model(row), alone, helped, text.change(row.change)];
    }),
  ]);
}

// The header and the rows of the full table written in Markdown in the page of
// the benchmark, which is checked against these.
export function usageCells(kit, rows) {
  const text = usageLabels(kit);
  const cost = (side) => `${text.usd(side.closing.average)} (${text.passes(side)})`;
  return [
    Object.values(heads).map((names) => kit.l(...names)),
    ...rows.map((row) => [
      ...[text.name(row), text.model(row), cost(row.plain), cost(row.relais)],
      ...[text.change(row.change), text.change(row.measured)],
      `${text.steps(row.plain)} · ${text.steps(row.relais)}`,
    ]),
  ];
}

// The same table in the guide.
export function usageTable(kit, rows = usageRows(usageData)) {
  const { l } = kit;
  const text = usageLabels(kit);
  const [plain, relais] = ['Claude Code', l(...heads.relais)];
  // On a phone a row becomes a card, whose cells name themselves.
  const cell = (side, name) =>
    `<td data-label="${name}">${text.usd(side.closing.average)}<small>${text.passes(side)}</small><small>${text.steps(side)} ${l('étapes', 'steps')}</small></td>`;
  const change = ({ change, measured }) => {
    const rest = l('sans réponses suggérées ni compactages', 'without suggested replies or compactions');
    // The same words twice would add nothing.
    const more = measured === change ? '' : `<small>${text.change(measured)} ${rest}</small>`;
    return `<td class="${change < -0.005 ? 'less' : ''}">${text.change(change)}${more}</td>`;
  };
  return `<div class="tableWrap"><table class="measures usages">
  <thead><tr><th>${l(...heads.use)}</th><th>${plain}</th><th>${relais}</th><th>${l('Coût', 'Cost')}</th></tr></thead>
  <tbody>${rows
    .map(
      (row) =>
        `<tr><th>${text.name(row)}<small>${text.model(row)}</small></th>${cell(row.plain, plain)}${cell(row.relais, relais)}${change(row)}</tr>`,
    )
    .join('')}</tbody></table></div>`;
}

// One bar for each use. Its full length is the dearer side, so that a saving
// and an extra cost read the same way.
export function usageChart(kit, rows = usageRows(usageData)) {
  const { l } = kit;
  const text = usageLabels(kit);
  const tone = (n) => (n < -0.005 ? 'less' : n > 0.005 ? 'more' : '');
  const bar = (row, more) => {
    const [alone, helped] = [row.plain, row.relais].map((side) => side.closing.average);
    const share = (usd) => ((usd / Math.max(alone, helped)) * 100).toFixed(1) + '%';
    return `<li data-tip="Claude Code · ${text.passes(row.plain)}" data-tip-sub="Relais · ${text.passes(row.relais)}">
      <div class="use-name"><b>${more ? text.model(row) : text.name(row)}</b><small>${more ? text.name(row) : text.about(row)}</small></div>
      <div class="use-bar" aria-hidden="true"><i style="width:${share(alone)}"></i><i class="relais" style="width:${share(helped)}"></i></div>
      <div class="use-cost"><span class="srOnly">Claude Code </span>${text.usd(alone)} → <b><span class="srOnly">Relais </span>${text.usd(helped)}</b></div>
      <div class="use-change ${tone(row.change)}">${text.change(row.change)}</div>
    </li>`;
  };
  const key = `<p class="uses-key"><span><i></i>${l(...heads.plain)}</span><span><i class="relais"></i>${l(...heads.relais)}</span></p>`;
  const [work, others] = usageGroups(rows);
  const group = (title, list, more = false) =>
    list.length
      ? kit.section(title, `${key}<ul class="uses">${list.map((row) => bar(row, more)).join('')}</ul>`)
      : '';
  return (
    group(l('Selon le travail', 'By kind of work'), work) +
    group(l('Selon le modèle et l’effort', 'By model and effort'), others, true)
  );
}
