import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { due, judge, readerRule } from '../lib/judge.mjs';
import { SEED, applySolution, copyProject, listSteps } from '../subject/project.mjs';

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

test('The chain is judged from its first step, a ticket alone', () => {
  assert.deepEqual(
    due('chain/03-reservations').map((step) => step.id),
    ['chain/01-loan-rules', 'chain/02-late-fees', 'chain/03-reservations'],
  );
  assert.equal(due('scoped/03-flag-on-shelf').length, 1);
  assert.throws(() => due('chain/99-none'), /no such step/);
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
