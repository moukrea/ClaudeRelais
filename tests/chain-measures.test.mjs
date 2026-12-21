import test from 'node:test';
import assert from 'node:assert/strict';
import { chainData, chainTotals } from '../scripts/guide/chain.mjs';

test('The guide prices all eight steps and only the seven gaps inside each session', () => {
  const rows = chainTotals(chainData);
  const dollars = (key) => rows.map((r) => +r[key].toFixed(7));
  assert.deepEqual(
    dollars('measured'),
    [7.9504552, 13.2077416, 9.037933, 9.137753, 9.993413, 7.8799016, 9.054741, 8.8424518],
  );
  assert.deepEqual(
    dollars('closed'),
    [7.9506446, 13.2077416, 9.0381224, 9.3518554, 9.9936024, 7.8799016, 9.0549304, 8.8424518],
  );
  assert.deepEqual(
    dollars('paused'),
    [17.0456374, 17.8613698, 19.2029476, 18.9139376, 20.3336, 16.7531192, 19.2773352, 18.3031888],
  );
  assert.deepEqual(dollars('approvals'), [0, 1.8428426, 0, 0.7777872, 0, 0.6374018, 0, 0.6889332]);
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
  const cases = chainData.runs.slice(4);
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
