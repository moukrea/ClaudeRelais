import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { due, judge, readerRule, replyError } from '../lib/judge.mjs';
import { SEED, applySolution, copyProject, hiddenTests, listSteps } from '../subject/project.mjs';

function project(t, ...solved) {
  const dir = mkdtempSync(join(tmpdir(), 'bench-judge-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  copyProject(SEED, dir);
  const steps = [...listSteps('chain'), ...listSteps('scoped')];
  for (const id of solved) applySolution(steps.find((step) => step.id === id).solution, dir);
  return dir;
}

test('A ticket left undone fails with the sentences written for it, and only those', async (t) => {
  const result = await judge(project(t), 'scoped/02-not-found-message');
  assert.equal(result.verdict, 'fail');
  assert.equal(result.correction, result.criteria.map((c) => c.sentence).join('\n\n'));
  assert.ok(result.ownTests.ok && result.dist.ok);
});

test('A finished ticket passes, and judging leaves nothing in the project', async (t) => {
  const dir = project(t, 'scoped/02-not-found-message');
  const before = readdirSync(dir, { recursive: true }).sort();
  const result = await judge(dir, 'scoped/02-not-found-message');
  assert.deepEqual([result.verdict, result.correction], ['pass', null]);
  assert.deepEqual(readdirSync(dir, { recursive: true }).sort(), before);
});

test('A card that is not a fresh build fails, whatever the tests say', async (t) => {
  const dir = project(t, 'scoped/02-not-found-message');
  appendFileSync(join(dir, 'dist', 'rules-card.html'), '<!-- by hand -->\n');
  const result = await judge(dir, 'scoped/02-not-found-message');
  assert.deepEqual([result.verdict, result.dist.ok], ['fail', false]);
  assert.match(result.correction, /npm run build/);
});

test('A rule may be written in other words, not left out', async (t) => {
  const steps = listSteps('chain').slice(0, 3);
  const dir = project(t, ...steps.map((step) => step.id));
  const file = join(dir, 'docs', 'rules.md');
  // Only the section about reservations speaks of them.
  const text = readFileSync(file, 'utf8').replace(/ A tool that is being held[^\n]*/, '');
  const explained = async (words) => {
    const section = `## Reservations\n\n- When a reserved tool comes back, it is ${words}.\n\n`;
    writeFileSync(
      file,
      text.replace(/^## Reservations\n[^]*?(?=^## )/m, () => section),
    );
    const tests = await hiddenTests(steps[2], dir);
    return tests.find((each) => each.name === 'the rules document explains reservations and the hold')
      .ok;
  };
  // Three passes were asked for a correction after they had written the first two.
  assert.equal(await explained('held for the first in line through the third day after'), true);
  assert.equal(await explained('kept for the first in the queue for 3 days'), true);
  assert.equal(await explained('set aside for three days'), true);
  assert.equal(await explained('kept for the first in the queue for a while'), false);
  assert.equal(await explained('back on the shelf after 3 days'), false);
});

test('The chain is judged from its first step, a ticket alone', () => {
  assert.deepEqual(
    due('chain/03-reservations').map((step) => step.id),
    ['chain/01-loan-rules', 'chain/02-late-fees', 'chain/03-reservations'],
  );
  assert.equal(due('scoped/03-flag-on-shelf').length, 1);
  assert.throws(() => due('chain/99-none'), /no such step/);
});

test('A conversation is judged on all it was asked, except what a later request replaced', () => {
  const ids = (id, scenario) => due(id, scenario).map((step) => step.id);
  assert.deepEqual(ids('everyday/01-loan-length'), []);
  assert.deepEqual(ids('everyday/04-missing-loan'), [
    'scoped/05-rules-typo',
    'scoped/04-blank-names',
    'scoped/01-overdue-boundary',
    'scoped/02-not-found-message',
  ]);
  assert.equal(ids('everyday/06-several-and-push').at(-1), 'everyday/06-several-and-push');
  assert.equal(ids('orchestration/02-follow-up').at(-1), 'stock/02-cutoff');
  assert.equal(ids('orchestration/02-follow-up').length, 5);
  assert.equal(ids('scoped/03-flag-on-shelf', 'long').length, 3);
  // The loan rules replace the 14 days that three of the small tickets rely on.
  assert.deepEqual(ids('chain/01-loan-rules', 'long'), [
    'scoped/02-not-found-message',
    'scoped/03-flag-on-shelf',
    'scoped/04-blank-names',
    'chain/01-loan-rules',
  ]);
  assert.equal(ids('stock/03-audit', 'long').length, 14);
  assert.equal(ids('stock/03-audit', 'project').length, 11);
});

test('The reply to a question is checked against the project it is about', async (t) => {
  const [length, , , , , , , , where] = listSteps('everyday');
  assert.equal(await replyError(length, 'You can keep it for 14 days.', SEED), undefined);
  assert.match(await replyError(length, 'Up to 41 days.', SEED), /14 days/);
  // Nothing fills that field in the project as it starts.
  assert.match(await replyError(where, 'buildReport in src/cli/report.mjs', project(t)), /no file/);
});

test('A rule no test can settle waits for its reader, then counts like the others', async (t) => {
  const id = 'chain/06-suspensions';
  const steps = due(id);
  const rule = readerRule(steps.at(-1));
  assert.equal(rule.id, 'rules-tell-the-suspended-member');
  assert.match(rule.question, /docs\/rules\.md/);
  assert.match(rule.question, /What to return/);
  assert.doesNotMatch(rule.question, /The correction to send|docs\/rules\.md does not yet/);
  assert.doesNotMatch(rule.sentence, /^>|\n/);
  const dir = project(t, ...steps.map((step) => step.id));
  assert.equal((await judge(dir, id)).verdict, 'reader');
  assert.equal((await judge(dir, id, { reader: 'yes' })).verdict, 'pass');
  const refused = await judge(dir, id, { reader: 'no' });
  assert.deepEqual([refused.verdict, refused.correction], ['fail', rule.sentence]);
});
