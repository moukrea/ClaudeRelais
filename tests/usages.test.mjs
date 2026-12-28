import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  usageBrief,
  usageCases,
  usageCells,
  usageData,
  usageNotes,
  usageRows,
  usageSummary,
  usageTable,
  verdict,
} from '../scripts/guide/usages.mjs';

// What the pages of the guide give a table, without the icons they need built.
const en = { lang: 'en', l: (_, english) => english, p: (text) => text };
const fr = { lang: 'fr', l: (french) => french, p: (text) => text };
// A page may type its spaces and its bold text otherwise.
const bare = (text) => text.replaceAll('\u00a0', ' ').replaceAll('*', '');

test('Every pass adds up from its counters, says what ran and hides no failed step', () => {
  // Nothing else in the file: no draft, no result set aside.
  assert.deepEqual(Object.keys(usageData), ['ratesPerMillionUsd', 'runs']);
  for (const run of usageData.runs) {
    const name = [run.case, run.side, run.model, run.effort].join(' ');
    const rates = usageData.ratesPerMillionUsd[run.model];
    // Haiku charges more for a long prompt, which totals cannot tell apart. Nor
    // can they tell the tokens of a subagent that ran on another model.
    for (const other of run.also ?? []) assert.ok(usageData.ratesPerMillionUsd[other], name);
    if (run.model !== 'claude-haiku-5-5' && !run.also) {
      const usd = Object.entries(rates).reduce((n, [key, rate]) => n + run[key] * rate, 0) / 1e6;
      assert.ok(Math.abs(usd - run.measuredUsd) < 1e-6, name);
    }
    assert.ok(run.closingUsd >= run.measuredUsd - 1e-6, name);
    assert.equal(run.failed?.length ?? 0, run.steps - run.passed, name);
    assert.match(run.claude, /^\d+\.\d+\.\d+$/, name);
    assert.match(run.extensions + ' ' + run.memory, /^(own own|none off)$/, name);
    const relais = run.side === 'relais';
    assert.equal(/^\d+\.\d+\.\d+$/.test(run.version), relais, name);
    assert.equal(/^[0-9a-f]{12}$/.test(run.relais), relais, name);
  }
});

test('The tables written in the pages match the published passes', () => {
  const rows = usageRows(usageData);
  const uses = Object.values(usageCases).flat();
  for (const [suffix, k] of [
    ['', en],
    ['.fr', fr],
  ]) {
    // The README quotes both short tables and their summary, the page of the
    // benchmark the full one and what to know before reading it.
    for (const [name, tables, sentences] of [
      ['README', usageBrief(k, rows), [usageSummary(k, rows)]],
      ['docs/benchmarks/README', [usageCells(k, rows)], [usageSummary(k, rows), ...usageNotes(k, rows)]],
    ]) {
      const expected = tables.map((table) => table.map((row) => row.map(bare)));
      const page = bare(readFileSync(new URL(`../${name}${suffix}.md`, import.meta.url), 'utf8'));
      const written = page
        .split('\n')
        .filter((line) => line.startsWith('|'))
        .map((line) => line.split('|').map((cell) => cell.trim()))
        .map((cells) => cells.slice(1, -1));
      for (const [header] of expected)
        assert.ok(written.map(String).includes(String(header)), name + suffix);
      // Every row about a known use, so that a withdrawn pass leaves none behind.
      const found = written.filter(([first]) => uses.some((use) => first.startsWith(use)));
      assert.deepEqual(
        found,
        expected.flatMap(([, ...table]) => table),
        name + suffix,
      );
      for (const sentence of sentences) assert.ok(page.includes(bare(sentence)), name + suffix);
    }
  }
});

test('No page shows a result of an earlier version', () => {
  const [{ version }] = usageRows(usageData);
  for (const name of ['README', 'docs/benchmarks/README', 'docs/guide', 'bench/README'])
    for (const suffix of name.startsWith('bench') ? [''] : ['', '.fr']) {
      const page = readFileSync(new URL(`../${name}${suffix}.md`, import.meta.url), 'utf8');
      const quoted = page.match(/Relais 0\.\d+(\.\d+)?/g) ?? [];
      assert.deepEqual(
        quoted.filter((words) => words !== 'Relais ' + version),
        [],
        name + suffix,
      );
    }
});

test('Suggested replies are part of what short requests save', () => {
  const short = usageRows(usageData).filter((row) => row.scenario === 'everyday' && row.change < 0);
  assert.ok(short.length);
  for (const { effort, plain, relais } of short) {
    const gap = (cost) => plain[cost].average - relais[cost].average;
    assert.ok(gap('measured') < gap('closing'), effort);
  }
});

// One pass of nine steps, before what a test changes in it.
const pass = (side, closingUsd, more) => ({
  ...{ case: 'everyday', side, model: 'claude-opus-5-6', effort: 'high', claude: '2.1.355' },
  ...(side === 'relais' && { version: '0.18.3', relais: '60485c007b33' }),
  ...{ extensions: 'none', memory: 'off', steps: 9, passed: 9 },
  ...{ measuredUsd: closingUsd, closingUsd, ...more },
});
const cells = (k, ...runs) => usageCells(k, usageRows({ runs })).slice(1);

test('A percentage needs ranges that stay apart and the same share of steps', () => {
  const plain = [pass('plain', 2.54), pass('plain', 3.43, { measuredUsd: 2.6 })];
  const [between] = cells(en, ...plain, pass('relais', 2.68));
  assert.deepEqual(between.slice(2), [
    ...['$2.99 (2 runs, $2.54 to $3.43)', '$2.68 (1 run)'],
    ...['no clear difference', '4% more', '18 of 18 · 9 of 9'],
  ]);
  const [below] = cells(fr, ...plain, pass('relais', 2));
  assert.deepEqual(below.slice(2).map(bare), [
    ...['2,99 $ (2 passages, de 2,54 à 3,43 $)', '2,00 $ (1 passage)'],
    ...['33 % de moins', '22 % de moins', '18 sur 18 · 9 sur 9'],
  ]);
  // Two runs at the same price have no range to show.
  const [same] = cells(en, pass('plain', 1.276), pass('plain', 1.278), pass('relais', 1));
  assert.equal(same[2], '$1.28 (2 runs at $1.28)');
  const undone = pass('relais', 2, { passed: 3 });
  assert.deepEqual(cells(en, ...plain, undone)[0].slice(4, 6), Array(2).fill('not comparable'));
  assert.deepEqual(cells(fr, ...plain, undone)[0].slice(4, 6), Array(2).fill('non comparable'));
  // Two single passes never overlap, and still differ by chance.
  const single = (usd) => cells(en, pass('plain', 2), pass('relais', usd))[0][4];
  assert.deepEqual([1.75, 1.6, 2.4].map(single), ['no clear difference', '20% less', '20% more']);
  // Fewer steps, all passed, is less work too.
  const partial = pass('relais', 2, { steps: 5, passed: 5 });
  assert.equal(cells(en, ...plain, partial)[0][4], 'not comparable');
  // In the guide only a saving is green.
  const table = (...runs) => usageTable(en, usageRows({ runs }));
  assert.match(table(...plain, pass('relais', 2)), /<td class="less">33% less<small>22% less without/);
  for (const other of [pass('relais', 2.68), pass('relais', 4), undone])
    assert.doesNotMatch(table(...plain, other), /class="less"/);
});

test('The summary keeps apart what is unclear and what does not compare', () => {
  const both = (scenario, plain, relais, more) => [
    pass('plain', plain, { case: scenario }),
    pass('relais', relais, { case: scenario, ...more }),
  ];
  const runs = [
    ...[both('everyday', 2, 1), both('chain', 2, 1.9), both('long', 2, 1, { passed: 3 })].flat(),
  ];
  const summary = (k, list) => bare(usageSummary(k, usageRows({ runs: list })));
  const start = 'Relais 0.18.3 costs less in 1 of the 3 situations measured, by 50%.';
  const unclear = ' In one other, the gap is too small or too variable to tell.';
  const last =
    ' In a last one, the two sides did not pass the same share of steps, so their prices do not compare.';
  assert.equal(summary(en, runs), start + unclear + last);
  assert.match(
    summary(fr, runs),
    /Dans une dernière, les deux côtés .* leurs prix ne se comparent pas\.$/,
  );
  // When every step passed on one side, the sentence says which.
  const missed = [...runs.slice(0, 4), ...both('long', 2, 1)].map((run) =>
    run.case === 'long' && run.side === 'plain' ? { ...run, passed: run.steps - 1 } : run,
  );
  assert.match(
    summary(en, missed),
    /In a last one, Claude Code alone missed steps and Relais none, so /,
  );
  assert.match(summary(fr, missed), /Claude Code seul a manqué des étapes et Relais aucune/);
  assert.doesNotMatch(summary(en, runs.slice(0, 4)), /compare/);
});

test('From four passes a side, ranks settle a gap that a few prices cross', () => {
  const plain = [4, 5, 6, 7, 8, 9];
  // The published table of the test: with 4 and 6 passes, two crossings at most.
  assert.equal(verdict(plain, [1, 2, 3, 3.5]), 'apart');
  assert.equal(verdict(plain, [1, 2, 3, 5.5]), 'ranked');
  assert.equal(verdict(plain, [1, 2, 3, 6.5]), 'unclear');
  assert.equal(verdict(plain, [1, 2, 4.5, 4.6]), 'ranked');
  // A dearer side is settled the same way, and an equal price counts as crossed.
  assert.equal(verdict([1, 2, 3, 5.5], plain), 'ranked');
  assert.equal(verdict(plain, [1, 2, 3, 6]), 'unclear');
  // Three passes are too few for ranks, however far apart the averages are.
  assert.equal(verdict(plain, [1, 1, 4.5]), 'unclear');
  assert.equal(verdict([4, 5, 6, 7], [1, 1, 1, 4.5]), 'unclear');
  assert.equal(verdict([4, 5, 6, 7], [1, 1, 1, 3]), 'apart');
});

test('A row holds both sides, one version of each tool and the same options', () => {
  const sides = [pass('plain', 2), pass('relais', 1)];
  const refused = (runs, why) => assert.throws(() => usageRows({ runs }), why);
  refused([sides[0]], /Both sides/);
  refused(
    [...sides, pass('relais', 1, { version: '0.18.4', relais: 'other' })],
    /Two versions of Relais/,
  );
  const updated = { claude: '2.1.356' };
  refused([...sides, pass('plain', 2, updated)], /Other versions of Claude Code/);
  // An update in the middle of the passes is fine as long as both sides had it.
  const both = usageRows({ runs: [...sides, pass('plain', 2, updated), pass('relais', 1, updated)] });
  assert.deepEqual(both[0].claude, ['2.1.355', '2.1.356']);
  assert.match(usageNotes(en, both)[0], /on Claude Code 2\.1\.355 and 2\.1\.356\./);
  refused([{ ...sides[0], case: 'other' }], /Unknown case/);
  // The version is typed or printed. Only the digest tells which binary ran, in any row.
  const rebuilt = [pass('plain', 6), pass('relais', 6, { relais: 'ceba4d867f0f' })];
  refused([...sides, ...rebuilt.map((run) => ({ ...run, case: 'heavy' }))], /Two builds of Relais/);
  const own = { extensions: 'own', memory: 'own' };
  refused([...sides, pass('plain', 4, own)], /Both sides/);
  const rows = cells(en, ...sides, pass('plain', 4, own), pass('relais', 1, own));
  assert.deepEqual(
    rows.map((row) => [row[0], row[4]]),
    [
      ['Short requests and questions', '50% less'],
      ['Short requests and questions, with plugins in Claude Code alone', '75% less'],
    ],
  );
});
