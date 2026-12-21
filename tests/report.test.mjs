import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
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
  const { dir, say, api, age } = await open('study', 'report');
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
  age(16);
  say('yes');
  await assert.rejects(api.respond({ id: shown.id }), /Present one decision/);
  say('Show me the report again.');
  await api.ticket({ id: shown.id });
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

test('A report too long for the ticket says where it was cut', async () => {
  const { say, api } = await open('lengthy', 'report-huge');
  say('Compare the two values at great length.');
  const shown = await api.draft(asked('lengthy'));
  const full = readFileSync(shown.evidence.reportFile, 'utf8');
  assert.equal(full.length, 12000);
  assert.match(full, /^# Comparison/);
  assert.match(
    full,
    /\n\n\[Report cut by Relais: the first 12000 characters of 16261 are kept, this note included\. Ask for a shorter report or split the ticket\.\]$/,
  );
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

test('A report ticket worked by hand ends with finish, and the terminal shows the report', async () => {
  const dir = join(home, 'manual');
  repo(dir, 'report');
  cli(dir, 'init', '--flow', 'guided');
  const made = cli(
    dir,
    'ticket',
    'Compare the two values',
    '--criteria',
    'Say which value to keep and why',
    '--proof',
    'report',
    '--no-run',
  );
  const id = made.id;
  cli(dir, 'go', id, '--manual');
  const report = '# Comparison\n\nForty-two passes the check, forty does not.';
  const file = join(home, 'manual-report.md');
  writeFileSync(file, report);
  const still = async () => {
    const t = (await client.get(id)).ticket;
    return [t.state, t.point, t.evidence];
  };
  // Refused without a plan, and the ticket stays as it was.
  const early = cmd(dir, 'finish', id, 'Forty-two is the one to keep.', '--file', file);
  assert.equal(early.status, 1);
  assert.match(early.stderr, /Write the plan first with claude-relais plan ID/);
  assert.deepEqual(await still(), ['working', undefined, undefined]);
  cli(dir, 'plan', id, 'Read both values and compare them.');
  // Without its text a report ticket has nothing to hand over.
  const empty = cmd(dir, 'finish', id, 'Forty-two is the one to keep.');
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /Pass --report or --file/);
  // A report too long for the ticket is refused whole, never cut.
  const long = join(home, 'manual-long.md');
  writeFileSync(long, 'x'.repeat(12001));
  const cut = cmd(dir, 'finish', id, 'Forty-two is the one to keep.', '--file', long);
  assert.equal(cut.status, 1);
  assert.match(cut.stderr, /The report is too long: 12001 characters, for 12,000 at most/);
  assert.deepEqual(await still(), ['working', undefined, undefined]);
  const done = cli(dir, 'finish', id, 'Forty-two is the one to keep.', '--file', file);
  assert.deepEqual(
    [done.state, done.point.kind, done.evidence.report, done.evidence.files, done.evidence.gates],
    ['approval', 'delivery', report, [], []],
  );
  const shown = cmd(dir, 'show', id).stdout;
  assert.match(shown, /Report ·\n# Comparison\n\nForty-two passes the check/);
  assert.match(
    shown,
    new RegExp(`Read the report with claude-relais show ${id} then claude-relais approve ${id}`),
  );
  assert.doesNotMatch(shown, /claude-relais diff|Commit · /);
  assert.equal(cmd(dir, 'diff', id).stdout.trim(), report);
  assert.equal(cli(dir, 'approve', id).state, 'delivered');
});

test('Only a report ticket takes a report at finish', async () => {
  const dir = join(home, 'coded');
  repo(dir);
  cli(dir, 'init', '--check', 'node --check answer.cjs');
  const { id } = cli(
    dir,
    'ticket',
    'Keep forty-two',
    '--criteria',
    'answer.cjs exports 42',
    '--scope',
    'answer.cjs',
    '--proof',
    'command',
    '--no-run',
  );
  cli(dir, 'go', id, '--manual');
  const refused = cmd(dir, 'finish', id, 'Done.', '--report', 'A text instead of a change.');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Only a report ticket takes --report or --file/);
});
