import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { due, judge } from '../lib/judge.mjs';
import {
  DEPOT,
  applySolution,
  copyProject,
  hiddenTests,
  listSteps,
  readCriteria,
} from '../subject/project.mjs';

test('Stock counts keep the criteria of the selected project', () => {
  const id = 'stock/03-audit';
  const stock = listSteps('stock').map((s) => s.id);
  assert.deepEqual(
    due(id, 'multi').map((s) => s.id),
    stock,
  );
  assert.deepEqual(
    due(id, 'project').map((s) => s.id),
    [...listSteps('chain').map((s) => s.id), ...stock],
  );
  assert.equal(due('chain/01-loan-rules', 'multi').length, 1);
});

test('The stock criteria fail before each change and all hold in the delivered project', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'stock-subject-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  copyProject(DEPOT, dir);
  for (const step of listSteps('stock')) {
    const prior = await hiddenTests(step, dir);
    for (const c of readCriteria(step).criteria)
      assert.ok(
        c.tests.some((name) => prior.some((result) => result.name === name && !result.ok)),
        c.id,
      );
    applySolution(step.solution, dir);
  }
  const done = await judge(dir, 'stock/03-audit', { scenario: 'multi' });
  assert.equal(done.verdict, 'pass', JSON.stringify(done));
  assert.equal(done.met, 8);
});
