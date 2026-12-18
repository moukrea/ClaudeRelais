import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { loadConfig } from '../src/config.mjs';
import { borrowTool, getLoan, renewLoan, returnLoan } from '../src/domain/loans.mjs';
import { addMember } from '../src/domain/members.mjs';
import { addTool } from '../src/domain/tools.mjs';
import { migrateFile, upgradeState } from '../src/migrate.mjs';
import { emptyState, loadState, parseState } from '../src/store.mjs';
import { cli, startServer, tempDataFile } from './helpers.mjs';

const config = loadConfig();

// A file as version 1 wrote it: no terms on the loans.
const VERSION_1 = {
  version: 1,
  counters: { member: 1, tool: 2, loan: 2 },
  members: [{ id: 'M1', name: 'Ada', joinedOn: '2026-01-05' }],
  tools: [
    { id: 'T1', name: 'Spade', category: 'garden' },
    { id: 'T2', name: 'Chisel', category: 'hand' },
  ],
  loans: [
    {
      id: 'L1',
      memberId: 'M1',
      toolId: 'T1',
      borrowedOn: '2026-03-02',
      dueOn: '2026-03-12',
      returnedOn: null,
    },
    {
      id: 'L2',
      memberId: 'M1',
      toolId: 'T2',
      borrowedOn: '2026-02-02',
      dueOn: '2026-02-23',
      returnedOn: '2026-02-20',
    },
  ],
};

// The config with other numbers for garden tools.
function dearer() {
  const changed = structuredClone(config);
  Object.assign(changed.categories.garden, { loanDays: 4, lateFeeCents: 90, feeCapCents: 100 });
  return changed;
}

test('a loan keeps the terms of the day it was borrowed', () => {
  const state = emptyState();
  addMember(state, config, '2026-01-05', { name: 'Ada' });
  addTool(state, config, { name: 'Spade', category: 'garden' });
  addTool(state, config, { name: 'Rake', category: 'garden' });
  borrowTool(state, config, '2026-03-02', { memberId: 'M1', toolId: 'T1' });
  assert.deepEqual(state.loans[0].terms, { loanDays: 10, lateFeeCents: 50, feeCapCents: 1000 });

  const later = dearer();
  assert.equal(getLoan(state, later, '2026-03-16', 'L1').feeCents, 200);
  assert.equal(renewLoan(state, later, '2026-03-10', 'L1').dueOn, '2026-03-20');
  const fresh = borrowTool(state, later, '2026-03-16', { memberId: 'M1', toolId: 'T2' });
  assert.equal(fresh.dueOn, '2026-03-20');
  assert.equal(getLoan(state, later, '2026-03-24', 'L2').feeCents, 100);
  assert.equal(returnLoan(state, later, '2026-03-28', 'L1').feeCents, 400);
});

test('a version 1 state is upgraded with the numbers the config has now', () => {
  const state = parseState(JSON.stringify(VERSION_1));
  assert.equal(getLoan(state, dearer(), '2026-03-16', 'L1').feeCents, 100);
  assert.equal(upgradeState(state, config), true);
  assert.equal(state.version, 2);
  assert.deepEqual(
    state.loans.map((loan) => loan.terms),
    [
      { loanDays: 10, lateFeeCents: 50, feeCapCents: 1000 },
      { loanDays: 21, lateFeeCents: 25, feeCapCents: 500 },
    ],
  );
  assert.equal(upgradeState(state, dearer()), false);
  assert.equal(getLoan(state, dearer(), '2026-03-16', 'L1').feeCents, 200);
});

test('migrate keeps the original next to the rewritten file, once', (t) => {
  const file = tempDataFile(t);
  const original = `${JSON.stringify(VERSION_1, null, 1)}\n`;
  fs.writeFileSync(file, original);
  assert.deepEqual(migrateFile(file, config), {
    file,
    from: 1,
    to: 2,
    migrated: true,
    backup: `${file}.v1.bak`,
  });
  assert.equal(fs.readFileSync(`${file}.v1.bak`, 'utf8'), original);
  const migrated = fs.readFileSync(file, 'utf8');
  assert.equal(loadState(file).version, 2);
  assert.deepEqual(loadState(file).members, VERSION_1.members);

  assert.equal(migrateFile(file, config).migrated, false);
  assert.equal(fs.readFileSync(file, 'utf8'), migrated);
  assert.equal(fs.readFileSync(`${file}.v1.bak`, 'utf8'), original);
  assert.throws(() => migrateFile(`${file}.missing`, config), { code: 'not_found' });
});

test('the migrate command says what it did', (t) => {
  const data = tempDataFile(t);
  fs.writeFileSync(data, JSON.stringify(VERSION_1));
  const at = { data, now: '2026-03-16' };
  const before = cli(['statement', 'M1', '--json'], at).out;
  assert.deepEqual(cli(['migrate'], at), { code: 0, out: `migrated ${data} to version 2`, err: '' });
  assert.deepEqual(cli(['migrate'], at), { code: 0, out: 'already at version 2', err: '' });
  assert.equal(cli(['statement', 'M1', '--json'], at).out, before);

  fs.writeFileSync(data, '{ "version": 3 }');
  const refused = cli(['migrate'], at);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /^error: unsupported_version: /);
});

test('the service reads a version 1 file as it is and writes version 2', async (t) => {
  const data = tempDataFile(t);
  const original = JSON.stringify(VERSION_1);
  fs.writeFileSync(data, original);
  const api = await startServer(t, { data, now: '2026-03-16' });
  assert.equal((await api.get('/loans/L1')).body.feeCents, 200);
  assert.equal(fs.readFileSync(data, 'utf8'), original);
  assert.equal((await api.post('/members', { name: 'Grace' })).status, 201);
  const written = JSON.parse(fs.readFileSync(data, 'utf8'));
  assert.equal(written.version, 2);
  assert.deepEqual(written.loans[1].terms, { loanDays: 21, lateFeeCents: 25, feeCapCents: 500 });
  assert.equal(fs.existsSync(`${data}.v1.bak`), false);
});
