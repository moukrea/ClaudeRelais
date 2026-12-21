import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expenses, Plain, since } from '../lib/sides.mjs';
import { encoded } from '../lib/terminal.mjs';
import { pass } from '../lib/pass.mjs';

test('The budget covers readers, abandoned attempts and known closing costs without charging older passes', async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'bench-cost-'));
  const config = join(root, 'config');
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = config;
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const begun = Date.UTC(2026, 1, 1);
  function session(folder, id, offset, usd, extra, model = 'claude-opus-5-5') {
    const dir = join(config, 'projects', encoded(join(root, folder)));
    fs.mkdirSync(dir, { recursive: true });
    const rows = [
      JSON.stringify({
        type: 'assistant',
        sessionId: id,
        timestamp: new Date(begun + offset),
        message: { id, model, usage: { input_tokens: usd * 250000 } },
      }),
    ];
    if (extra !== undefined)
      rows.push(JSON.stringify({ type: 'cost-state', sessionId: id, totalCostUSD: usd + extra }));
    fs.writeFileSync(join(dir, id + '.jsonl'), rows.join('\n') + '\n');
  }
  session('project', 'old', -50, 10, 1, 'older-model');
  session('project', 'attempt', 2, 3, 0);
  session('project', 'done', 20, 4, 0.5);
  session('reader-sample', 'reader', 25, 1, 0.25);
  const side = new Plain({ root, sockets: root });
  const state = { begun, incidents: [{ since: begun + 1 }], steps: [] };
  const usage = await side.usage(begun + 10, begun + 40);
  assert.equal(usage.total.usd, 4);
  state.steps.push({ id: 'step1', usage, from: begun + 10 });
  assert.equal(since(state), begun);
  assert.equal(since({ ...state, begun: undefined }), begun + 1);
  assert.equal(expenses(root, state), 8.75);
  await assert.rejects(
    pass(side, [{ id: 'step2' }], state, {
      budget: 8.75,
      spending: (s) => expenses(root, s),
      save: () => assert.fail('next step started'),
    }),
    /budget.*step2 was not started/,
  );
  state.spentUsd = expenses(root, state);
  fs.rmSync(config, { recursive: true });
  assert.equal(expenses(root, state), 8.75);
});
