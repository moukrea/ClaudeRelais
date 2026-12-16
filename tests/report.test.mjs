import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import {
  client,
  home,
  repo,
  cli,
  cmd,
  git,
  conversation,
  resolveScope,
  draft,
} from './fixtures/chat.mjs';

const asked = (project) => ({
  ...draft(project),
  title: 'Compare the two values',
  criteria: 'Say which value to keep and why',
  scope: [],
  proof: 'report',
  route: 'delegated',
});
const open = async (name, mode) => {
  const dir = join(home, name);
  repo(dir, mode);
  // A project without any check can still take a report ticket.
  cli(dir, 'init');
  const scope = await resolveScope(client, dir);
  return { dir, ...conversation(scope.projects, dir, true, scope) };
};

test('A ticket without code ends with a report the person reads and approves', async () => {
  const { dir, say, api } = await open('study', 'report');
  say('Compare the two values and tell me which one to keep.');
  const shown = await api.draft(asked('study'));
  assert.deepEqual(
    [shown.state, shown.point.kind, shown.point.text],
    ['approval', 'delivery', 'Approve the report after reading it.'],
  );
  assert.match(shown.evidence.report, /^# Comparison\n\nForty-two passes the check/);
  assert.equal(readFileSync(shown.evidence.reportFile, 'utf8'), shown.evidence.report);
  assert.equal(shown.verified, undefined);
  assert.match(shown.reply, /accepts it and closes the ticket/);
  let t = (await client.get(shown.id)).ticket;
  assert.deepEqual([t.route, t.risk, t.evidence.files, t.evidence.gates], ['delegated', 'low', [], []]);
  say('yes');
  const done = await api.respond({ id: shown.id });
  assert.equal(done.state, 'delivered');
  t = (await client.get(shown.id)).ticket;
  assert.deepEqual([t.state, t.delivery, t.claim], ['delivered', 'Report', undefined]);
  // Nothing was committed or integrated.
  assert.equal(git(dir, 'branch', '--list', 'relais/study/integration'), '');
  assert.equal(git(dir, 'show', 'main:answer.cjs'), 'module.exports = 40');
});

test('A long report is handed over as a file, and approved from the command line', async () => {
  const { say, api } = await open('survey', 'report-long');
  say('Compare the two values at length.');
  const shown = await api.draft(asked('survey'));
  assert.equal(shown.evidence.report, undefined);
  assert.match(shown.evidence.beginning, /^# Comparison/);
  const full = readFileSync(shown.evidence.reportFile, 'utf8');
  assert.ok(full.length > 5000 && full.endsWith('One more line of evidence.'));
  assert.match(shown.reply, /longer than this message/);
  const dir = join(home, 'survey');
  assert.equal(cli(dir, 'approve', shown.id).state, 'delivered');
});

test('A report ticket that changed a file is not accepted as a report', async () => {
  const { dir, say, api } = await open('strict', 'report-edit');
  say('Compare the two values.');
  const held = await api.draft(asked('strict'));
  assert.notEqual(held.state, 'approval');
  assert.match(held.reason ?? JSON.stringify(held), /changes no file/);
  assert.equal((await client.get(held.id)).ticket.evidence, undefined);
  assert.equal(git(dir, 'show', 'main:answer.cjs'), 'module.exports = 40');
  assert.equal(cmd(dir, 'approve', held.id).status, 1);
});
