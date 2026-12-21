import test from 'node:test';
import assert from 'node:assert/strict';
import { chainData, chainTotals } from '../scripts/guide/chain.mjs';

test('The guide prices all eight steps and only the seven gaps inside each session', () => {
  const rows = chainTotals(chainData);
  const dollars = (key) => rows.map((r) => +r[key].toFixed(7));
  assert.deepEqual(dollars('measured'), [7.9504552, 13.2077416, 9.037933, 9.137753]);
  assert.deepEqual(dollars('closed'), [7.9506446, 13.2077416, 9.0381224, 9.3518554]);
  assert.deepEqual(dollars('paused'), [17.0456374, 17.8613698, 19.2029476, 18.9139376]);
  assert.deepEqual(dollars('approvals'), [0, 1.8428426, 0, 0.7777872]);
  assert.deepEqual(
    rows.map((r) => [r.requests, r.agents, r.messages]),
    [
      [91, 0, 8],
      [242, 159, 24],
      [97, 0, 8],
      [121, 0, 16],
    ],
  );
  for (const run of chainData.runs) assert.deepEqual([run.passed, run.corrections], [8, 0]);
});

test('The chart rejects an unpaired step or a total inconsistent with the recorded tokens', () => {
  const data = structuredClone(chainData);
  data.runs[1].steps[0].cacheRead++;
  assert.throws(() => chainTotals(data), /prices/);
  data.runs[1].steps.reverse();
  assert.throws(() => chainTotals(data), /same steps/);
});
