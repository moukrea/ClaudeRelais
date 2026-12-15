import { contract } from './contract.mjs';
import { liveContract } from './live-contract.mjs';
import { attention } from '../dist/core/attention.js';
import { costs } from '../dist/core/metrics.js';
import { liveCursors } from '../dist/core/live.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const url = process.env.CONTRACT_URL;
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
const { a } = await contract((req) => fetch(req), process.env.CONTRACT_KEY, url);
await liveContract(url, a);

// The same scoped projections must execute in SQLite and D1.
let sql;
const capture = {
  all: async (q) => {
    sql = q;
    return [];
  },
};
const ps = [{ id: 'one', role: 'manager' }],
  q = new URLSearchParams();
for (const [k, p] of [
  ['attention', () => attention(capture, ps, { account: 'demo', device: 'device' }, q)],
  ['costs', () => costs(capture, ps, q)],
  ['live', () => liveCursors(capture, ['device'])],
]) {
  await p();
  assert.equal(readFileSync('crates/relais/queries/' + k + '.sql', 'utf8').trim(), sql.trim());
}
