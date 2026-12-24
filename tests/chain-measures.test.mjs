import test from 'node:test';
import assert from 'node:assert/strict';
import { aside, chainData, chainTotals, latestChain, own } from '../scripts/guide/chain.mjs';

test('The guide prices all eight steps and only the seven gaps inside each session', () => {
  const rows = chainTotals(chainData);
  const dollars = (key) => rows.map((r) => +r[key].toFixed(7));
  assert.deepEqual(
    dollars('measured'),
    [
      7.9504552, 13.2077416, 9.037933, 9.137753, 9.993413, 7.8799016, 9.054741, 8.8424518, 8.5316666,
      7.6481398, 9.853194, 7.7790224, 9.4072882, 6.1758456, 9.2523766, 7.4642952, 9.2487724, 6.1407918,
      8.0348774, 5.7608714, 3.9188524, 4.3432174, 4.2388024, 4.3031284, 4.8094696, 4.0905812, 3.7726292,
      3.6712, 4.1450618, 3.7565946, 4.4087288, 3.5329468,
    ],
  );
  assert.deepEqual(
    dollars('closed'),
    [
      7.9506446, 13.2077416, 9.0381224, 9.3518554, 9.9936024, 7.8799016, 9.0549304, 8.8424518, 8.9284946,
      8.320921, 10.2787766, 7.7790224, 9.8221918, 6.1758456, 9.663357, 7.6216812, 9.6553602, 6.1407918,
      8.4299806, 5.7608714, 4.0786426, 4.3432174, 4.5274168, 4.3031284, 5.1301274, 4.0905812, 3.9243158,
      3.6712, 4.3011654, 3.7565946, 4.6627032, 3.5329468,
    ],
  );
  assert.deepEqual(
    dollars('paused'),
    [
      17.0456374, 17.8613698, 19.2029476, 18.9139376, 20.3336, 16.7531192, 19.2773352, 18.3031888,
      18.2024108, 17.2070242, 20.274267, 17.031749, 19.7750638, 14.0534322, 18.8145838, 16.7333238,
      18.9669016, 14.4099228, 17.422115, 13.9608398, 11.2975042, 12.2530258, 11.5669102, 12.1846072,
      13.2045706, 11.6178152, 10.9341134, 10.8949204, 11.6325392, 10.8475824, 12.4602788, 10.2178978,
    ],
  );
  assert.deepEqual(
    dollars('approvals'),
    [
      0, 1.8428426, 0, 0.7777872, 0, 0.6374018, 0, 0.6889332, 0, 0.363704, 0, 0.3508872, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ],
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
      [107, 0, 8],
      [70, 0, 16],
      [98, 0, 9],
      [84, 0, 16],
      [95, 0, 8],
      [63, 0, 16],
      [85, 0, 8],
      [55, 0, 16],
      [24, 0, 8],
      [22, 0, 17],
      [32, 0, 8],
      [29, 0, 16],
      [32, 0, 8],
      [25, 0, 17],
      [23, 0, 8],
      [22, 0, 16],
      [24, 0, 8],
      [21, 0, 16],
      [29, 0, 8],
      [24, 0, 17],
    ],
  );
  // The only correction was asked for by mistake: the judge refused a rule for its words.
  for (const { passed, corrections, steps } of chainData.runs)
    assert.deepEqual([passed, corrections], [8, steps.filter((step) => step.wrongCorrection).length]);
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

test('Approvals take one request, then none, and no suggestion hides since 0.18.2', () => {
  const [, a, control, b, last, c] = chainData.runs.slice(8);
  assert.deepEqual([a.version, b.version, c.version], ['0.18.1', '0.18.3', '0.20.0']);
  for (const run of [a, b]) assert.ok(run.steps.every((step) => step.approvalRequests === 1));
  for (const step of c.steps) assert.deepEqual([step.approvalMessages, step.approvalRequests], [1, 0]);
  const unseen = (run) => run.closingUsd - run.steps.reduce((n, step) => n + step.usd, 0);
  assert.deepEqual(
    [a, control, b, last, c].map((run) => Math.abs(unseen(run)).toFixed(4)),
    ['0.6728', '0.4256', '0.0000', '0.4149', '0.0000'],
  );
});

test('The latest result keeps to one model and says when both sides overlap', () => {
  const read = (data) => {
    const { model, version, average, verdict, controls } = latestChain(data);
    const spread = [controls.count, controls.lowest, controls.highest, +controls.average.toFixed(7)];
    return [model, version, (average.total.change * 100).toFixed(1), verdict, spread];
  };
  assert.deepEqual(read(chainData), [
    'claude-opus-5-6',
    '0.22.7',
    '-16.5',
    'ranked',
    [6, 3.9243158, 5.1301274, 4.4373952],
  ]);
  const earlier = { ...chainData, runs: chainData.runs.filter((run) => !run.model) };
  assert.deepEqual(read(earlier), [
    'claude-opus-5-5',
    '0.22.4',
    '-34.2',
    'apart',
    [10, 7.9506446, 9.9936024, 9.1745851],
  ]);
  // A control that costs no more than the dearest run with Relais.
  const close = structuredClone(earlier);
  const control = close.runs[18];
  control.closingUsd = 6.1;
  control.spentUsd = 6.1 + control.readerUsd;
  assert.equal(latestChain(close).verdict, 'unclear');
  const mixed = structuredClone(chainData);
  delete mixed.runs.at(-1).model;
  assert.throws(() => chainTotals(mixed), /same steps/);
});

test('A control does not count the online memory of the account that measured it', () => {
  const [control, run] = chainData.runs.slice(10, 12);
  assert.equal(control.memoryUsd, 0.38);
  const rate = chainData.ratesPerMillionUsd;
  const requests = control.steps.reduce((n, step) => n + step.requests, 0);
  const cost = (12700 * (rate.cache60 + requests * rate.cacheRead)) / 1e6;
  assert.ok(Math.abs(cost - control.memoryUsd) < 0.005, String(cost));
  assert.equal(((run.closingUsd / own(control) - 1) * 100).toFixed(1), '-21.4');
  const pairs = [4, 6, 8, 10, 12, 14, 16, 18].map((i) => chainData.runs.slice(i, i + 2));
  const [alone, helped] = [0, 1].map((side) => pairs.reduce((n, pair) => n + own(pair[side]), 0));
  assert.deepEqual([alone.toFixed(2), helped.toFixed(2)], ['74.76', '58.52']);
  assert.equal(((helped / alone - 1) * 100).toFixed(1), '-21.7');
  const wrong = structuredClone(chainData);
  wrong.runs[10].memoryUsd = 11;
  assert.throws(() => chainTotals(wrong), /same steps/);
});

test('A control does not count what the benchmark itself made it pay', () => {
  const [control, run] = chainData.runs.slice(14, 16);
  const [, step, corrected] = control.steps;
  assert.equal(step.movedTokens, 69935);
  // Without the change of account it would have read them.
  const { cache60, cacheRead } = chainData.ratesPerMillionUsd;
  const extra = (step.movedTokens * (cache60 - cacheRead)) / 1e6;
  assert.ok(Math.abs(aside(step) - extra) < 1e-9);
  assert.deepEqual([corrected.corrections, aside(corrected).toFixed(7)], [1, '0.1441164']);
  assert.ok(Math.abs(control.closingUsd - own(control) - extra - aside(corrected)) < 1e-9);
  assert.equal(((run.closingUsd / own(control) - 1) * 100).toFixed(1), '-15.1');
  const { average } = latestChain({ ...chainData, runs: chainData.runs.slice(0, 16) });
  assert.ok(Math.abs(average.steps[1].plain - (step.usd - extra)) < 1e-9);
  const wrong = structuredClone(chainData);
  wrong.runs[14].steps[1].movedTokens = step.cache60 + 1;
  assert.throws(() => chainTotals(wrong), /prices/);
  const unasked = structuredClone(chainData);
  unasked.runs[14].steps[3].wrongCorrection = corrected.wrongCorrection;
  assert.throws(() => chainTotals(unasked), /prices/);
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
