import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chainCells, chainChart, chainData, chainResult, chainTotals } from '../scripts/guide/chain.mjs';
import { usageData, usageRows } from '../scripts/guide/usages.mjs';

const en = { lang: 'en', l: (_, english) => english };
const fr = { lang: 'fr', l: (french) => french };
const mean = (list) => list.reduce((n, value) => n + value, 0) / list.length;
const side = (data, name) => data.runs.filter((run) => run.side === name);
const changed = (change) => {
  const data = structuredClone(chainData);
  change(data);
  return data;
};

test('Every published run adds up and passed its eight steps', () => {
  // Nothing else in the file: no draft, no result set aside.
  const setup = ['case', 'claudeCode', 'model', 'effort', 'ratesPerMillionUsd', 'runs'];
  assert.deepEqual(Object.keys(chainData), setup);
  const totals = chainTotals(chainData);
  assert.equal(totals.length, chainData.runs.length);
  for (const [i, run] of chainData.runs.entries()) {
    assert.deepEqual([run.passed, run.corrections], [8, 0]);
    assert.equal(run.claudeCode, chainData.claudeCode);
    // What only shows at close is never negative.
    assert.ok(totals[i].closed >= totals[i].measured - 1e-6);
  }
});

test('The eight tickets are the same runs as in the table of all uses', () => {
  const same = usageData.runs.filter(
    (run) => run.case === 'chain' && run.model === chainData.model && run.effort === chainData.effort,
  );
  for (const name of ['plain', 'relais'])
    assert.deepEqual(
      side({ runs: same }, name)
        .map((run) => run.closingUsd)
        .sort(),
      side(chainData, name)
        .map((run) => run.closingUsd)
        .sort(),
    );
  const row = usageRows(usageData).find(
    ({ scenario, model, effort }) =>
      scenario === 'chain' && model === chainData.model && effort === chainData.effort,
  );
  const result = chainResult(chainData);
  assert.equal(result.version, row.version);
  assert.equal(result.total.relais, row.relais.closing.average);
  // Both pages must agree on the gap, or that there is none.
  assert.equal(result.total.change, row.change);
});

test('The chart rejects steps or prices that do not add up', () => {
  const refused = (change, why) => assert.throws(() => chainTotals(changed(change)), why);
  refused((data) => data.runs[0].steps.push(data.runs[0].steps[0]), /eight distinct/);
  refused((data) => data.runs[1].steps.reverse(), /same steps/);
  refused((data) => delete data.runs.at(-1).version, /same steps/);
  refused((data) => data.runs[1].steps[0].cacheRead++, /prices/);
  refused((data) => (data.runs[1].steps[0].leadLast = data.runs[1].steps[0].peak + 1), /prices/);
  refused((data) => data.runs.at(-1).steps[0].approvalRequests++, /approvals/);
  refused((data) => (data.runs[0].spentUsd += 0.01), /reader/);
  refused((data) => (data.runs[0].steps[0].passed = false), /corrections/);
});

test('The result averages every run on both sides and keeps to one version', () => {
  const { total, steps, passes } = chainResult(chainData);
  const [plain, relais] = ['plain', 'relais'].map((name) => side(chainData, name));
  assert.deepEqual(passes, [plain.length, relais.length]);
  const alone = mean(plain.map((run) => run.closingUsd));
  assert.ok(Math.abs(total.plain - alone) < 1e-9);
  assert.ok(Math.abs(steps[2].relais - mean(relais.map((run) => run.steps[2].usd))) < 1e-9);
  for (const { plain, relais, change } of [total, ...steps])
    assert.ok(change === 'unclear' || Math.abs(change - (relais / plain - 1)) < 1e-9);
  const refused = (change, why) => assert.throws(() => chainResult(changed(change)), why);
  refused((data) => (data.runs = side(data, 'plain')), /Both sides/);
  refused((data) => data.runs.push({ ...data.runs.at(-1), version: '0.1.0' }), /Two versions/);
  refused((data) => {
    const run = data.runs.at(-1);
    run.steps[0].passed = false;
    run.passed--;
  }, /quality/);
});

test('A gap that runs of both sides cross is never shown as a saving', () => {
  const level = (usd) => (data) => {
    // Only the closing price moves, so that every other total still adds up.
    for (const run of side(data, 'relais')) {
      run.closingUsd = usd;
      run.spentUsd = usd + run.readerUsd;
    }
  };
  const middle = mean(side(chainData, 'plain').map((run) => run.closingUsd));
  const same = changed(level(middle));
  assert.equal(chainResult(same).total.change, 'unclear');
  assert.match(chainChart(en, same), /<strong>No clear difference<\/strong>/);
  const cheaper = changed(level(middle / 2));
  assert.ok(Math.abs(chainResult(cheaper).total.change + 0.5) < 1e-9);
  assert.match(chainChart(en, cheaper), /<strong class="lower">50% less<\/strong>/);
  assert.match(chainChart(fr, cheaper), /class="lower">50\s% de moins</);
});

test('A single ticket follows the same rule, and the page says how many are clear', () => {
  const priced = (usd) =>
    changed((data) => {
      const { cacheRead } = data.ratesPerMillionUsd;
      // Only the first ticket changes price, through the counter that the price comes from.
      for (const run of side(data, 'relais')) {
        const [step] = run.steps;
        const read = Math.round((usd * 1e6) / cacheRead);
        Object.assign(step, { input: 0, cache5: 0, cache60: 0, output: 0, cacheRead: read });
        const cost = (read * cacheRead) / 1e6;
        Object.assign(step, { usd: cost, leadUsd: cost, approvalWindowUsd: 0, approvalRequests: 0 });
      }
    });
  const alone = side(chainData, 'plain').map((run) => run.steps[0].usd);
  const first = (data) => chainResult(data).steps[0].change;
  assert.equal(first(priced(mean(alone))), 'unclear');
  assert.ok(first(priced(Math.min(...alone) / 2)) < -0.3);
  const cheap = priced(Math.min(...alone) / 2);
  const clear = chainResult(cheap).steps.filter(({ change }) => change !== 'unclear').length;
  assert.match(chainChart(en, cheap), new RegExp(`${clear} of 8 tickets shows? a clear difference`));
  const steps = chainCells(en, priced(mean(alone)));
  assert.equal(steps[1].at(-1), 'no clear difference');
});

test('The cost of each ticket is the one written in the benchmark page', () => {
  for (const [suffix, k] of [
    ['', en],
    ['.fr', fr],
  ]) {
    const page = readFileSync(new URL(`../docs/benchmarks/README${suffix}.md`, import.meta.url), 'utf8');
    const rows = page
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) => line.split('|').slice(1, -1))
      .map((cells) => cells.map((cell) => cell.replace(/[\s*]+/g, ' ').trim()));
    const [header, ...expected] = chainCells(k).map((row) =>
      row.map((cell) => cell.replace(/\s+/g, ' ')),
    );
    const start = rows.findIndex((row) => String(row) === String(header));
    assert.ok(start >= 0, 'header' + suffix);
    assert.deepEqual(rows.slice(start + 2, start + 2 + expected.length), expected, suffix);
  }
});
