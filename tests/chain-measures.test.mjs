import test from 'node:test';
import assert from 'node:assert/strict';
import { chainData, chainTotals, latestChain } from '../scripts/guide/chain.mjs';

test('The guide prices all eight steps and only the seven gaps inside each session', () => {
  const rows = chainTotals(chainData);
  const dollars = (key) => rows.map((r) => +r[key].toFixed(7));
  assert.deepEqual(
    dollars('measured'),
    [
      7.9504552, 13.2077416, 9.037933, 9.137753, 9.993413, 7.8799016, 9.054741, 8.8424518, 8.5316666,
      7.6481398, 9.853194, 7.7790224,
    ],
  );
  assert.deepEqual(
    dollars('closed'),
    [
      7.9506446, 13.2077416, 9.0381224, 9.3518554, 9.9936024, 7.8799016, 9.0549304, 8.8424518, 8.9284946,
      8.320921, 10.2787766, 7.7790224,
    ],
  );
  assert.deepEqual(
    dollars('paused'),
    [
      17.0456374, 17.8613698, 19.2029476, 18.9139376, 20.3336, 16.7531192, 19.2773352, 18.3031888,
      18.2024108, 17.2070242, 20.274267, 17.031749,
    ],
  );
  assert.deepEqual(
    dollars('approvals'),
    [0, 1.8428426, 0, 0.7777872, 0, 0.6374018, 0, 0.6889332, 0, 0.363704, 0, 0.3508872],
  );
  assert.deepEqual(
    rows.map((r) => [r.requests, r.agents, r.messages]),
    [
      [91, 0, 8],
      [242, 159, 24],
      [97, 0, 8],
      [121, 0, 16],
      [104, 0, 8],
      [112, 0, 16],
      [97, 0, 8],
      [121, 0, 16],
      [76, 0, 8],
      [88, 0, 16],
      [110, 0, 8],
      [91, 0, 16],
    ],
  );
  for (const run of chainData.runs) assert.deepEqual([run.passed, run.corrections], [8, 0]);
});

test('The chart rejects an unpaired step or a total inconsistent with the recorded tokens', () => {
  const data = structuredClone(chainData);
  assert.throws(() => chainTotals({ ...data, runs: data.runs.slice(0, -1) }), /complete pairs/);
  const extra = structuredClone(data);
  extra.runs[0].steps.push(extra.runs[0].steps[0]);
  assert.throws(() => chainTotals(extra), /eight distinct/);
  const stale = structuredClone(data);
  stale.runs[1].steps[0].leadLast = stale.runs[1].steps[0].peak + 1;
  assert.throws(() => chainTotals(stale), /prices/);
  data.runs[1].steps[0].cacheRead++;
  assert.throws(() => chainTotals(data), /prices/);
  data.runs[1].steps.reverse();
  assert.throws(() => chainTotals(data), /same steps/);
});

test('The repeated comparison separates the readers and keeps the actual run order', () => {
  const cases = chainData.runs.slice(4, 8);
  assert.deepEqual(
    cases.map((run) => run.order),
    [1, 2, 4, 3],
  );
  for (const run of cases) {
    assert.ok(run.readerUsd > 0);
    assert.ok(Math.abs(run.spentUsd - run.readerUsd - run.closingUsd) < 1e-8);
    assert.ok(run.steps.every((step) => step.approvalMessages === (run.side === 'relais' ? 1 : 0)));
  }
  const reads = cases.reduce((total, r) => total + (r.approvalTokens?.cacheRead ?? 0), 0);
  assert.equal(reads, 5728015);
  const [first, a, second, b] = cases;
  const difference = (a.closingUsd + b.closingUsd) / (first.closingUsd + second.closingUsd) - 1;
  assert.equal((difference * 100).toFixed(1), '-12.2');
  const higher = (control, run) =>
    run.steps.flatMap((step, i) => (step.usd > control.steps[i].usd ? [i + 1] : []));
  assert.deepEqual(higher(first, a), []);
  assert.deepEqual(higher(second, b), [5, 6, 7]);
  const mismatch = structuredClone(chainData);
  mismatch.runs[5].approvalTokens.cacheRead--;
  assert.throws(() => chainTotals(mismatch), /approval tokens/);
  const changed = structuredClone(chainData);
  changed.runs[4].spentUsd -= changed.runs[4].readerUsd;
  assert.throws(() => chainTotals(changed), /reader/);
  const approvals = structuredClone(chainData);
  approvals.runs[5].steps[0].approvalRequests = 0;
  assert.throws(() => chainTotals(approvals), /approvals/);
});

test('The two latest pairs count one request per approval and no hidden suggestion since 0.18.2', () => {
  const [, a, control, b] = chainData.runs.slice(8);
  assert.deepEqual([a.version, b.version], ['0.18.1', '0.18.3']);
  for (const run of [a, b]) assert.ok(run.steps.every((step) => step.approvalRequests === 1));
  const unseen = (run) => run.closingUsd - run.steps.reduce((n, step) => n + step.usd, 0);
  assert.deepEqual(
    [a, control, b].map((run) => Math.abs(unseen(run)).toFixed(4)),
    ['0.6728', '0.4256', '0.0000'],
  );
  const { controls, average, version } = latestChain(chainData);
  assert.equal(version, '0.18.3');
  assert.equal((average.total.change * 100).toFixed(1), '-24.3');
  assert.deepEqual(
    [controls.count, controls.lowest, controls.highest, +controls.average.toFixed(7)],
    [6, 7.9506446, 10.2787766, 9.2074285],
  );
});

test('The latest result pairs each run with its own control and keeps costly tickets visible', () => {
  const input = structuredClone(chainData);
  input.runs.length = 8;
  const { average, version, trials, approvals } = latestChain(input);
  assert.equal(version, '0.15.1');
  assert.equal(trials.length, 2);
  assert.equal(average.total.plain.toFixed(7), '9.5242664');
  assert.equal(average.total.relais.toFixed(7), '8.3611767');
  assert.equal((average.total.change * 100).toFixed(1), '-12.2');
  assert.equal(approvals.toFixed(7), '1.3263350');
  assert.deepEqual(
    average.steps.map((s) => (s.change * 100).toFixed(1)),
    ['-4.4', '-10.4', '-15.2', '-18.7', '2.6', '-20.4', '0.2', '-14.8'],
  );
  assert.deepEqual(
    trials.map((t) => t.steps.filter((s) => s.change > 0).length),
    [0, 3],
  );
  input.runs.at(-1).version = '0.17.1';
  const latest = latestChain(input);
  assert.equal(latest.version, '0.17.1');
  assert.deepEqual(latest.average, trials[1]);
  assert.equal(latest.trials.length, 1);
  input.runs.at(-1).steps[0].passed = false;
  input.runs.at(-1).passed--;
  assert.throws(() => latestChain(input), /quality/);
});
