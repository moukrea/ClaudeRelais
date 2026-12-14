import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, appendFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { emptyUsage } from '../dist/core/types.js';
test('Device reports include subcontexts and consultations, distinguish partial costs and filter by date and project', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-measures-'));
  process.env.RELAIS_HOME = tmp;
  process.env.RELAIS_PROFILE = 'local';
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const { recordConversation, recordRun, breakdown } = await import('../dist/local/meter.js');
  const { topicDir } = await import('../dist/local/hooks.js');
  const folder = topicDir('page');
  const usage = { ...emptyUsage(), input: 10, output: 20, read: 100, requests: 1, peak: 130 };
  const basic = { at: 11, project: 'site', role: 'lead', session: 'session1', usage, ok: true };
  recordConversation(folder, basic);
  recordConversation(folder, { ...basic, at: 12, resume: true });
  recordConversation(folder, { ...basic, role: 'sub' });
  recordConversation(folder, { ...basic, role: 'direct', project: 'other', session: 'session2' });
  recordConversation(folder, { ...basic, at: 3 });
  appendFileSync(join(folder, 'usage.jsonl'), 'broken\n');
  const run = { ...basic, usage: { ...usage, usd: 0.11 } };
  const ticket = 'R-2810182304';
  recordRun(ticket, { ...run, session: 'session3', role: 'patch' });
  recordRun(ticket, { ...run, session: 'session4', role: 'worker', partial: true, ok: false });
  recordRun(ticket, { ...run, session: 'session5', role: 'consult' });
  const result = await breakdown(10, 'site');
  assert.equal(result.total.tokens, 130 * 6);
  assert.equal(result.total.usage.usd, 0.22);
  assert.equal(result.total.usage.peak, 130);
  assert.equal(result.total.failed, 1);
  assert.equal(result.total.partial, 1);
  assert.equal(result.total.resumes, 1);
  assert.equal(result.total.knownCosts, 2);
  assert.equal(result.total.sessions, 4);
  assert.equal(result.rows.find((row) => row.role === 'lead').usage.usd, null);
  assert.equal(result.rows.find((row) => row.role === 'worker').usage.usd, null);
  assert.equal(result.rows.find((row) => row.role === 'sub').tokens, 130);
  assert.equal(result.unreadable, 1);
  assert.equal((await breakdown(10)).total.tokens, 130 * 7);
  assert.equal((await breakdown(0)).total.tokens, 130 * 8);
  const { deviceUsage } = await import('../dist/local/meter.js');
  const session = 'aa00aa00-aaaa-bbbb-cccc-ffffeeeeaaaa';
  process.env.CLAUDE_CONFIG_DIR = join(tmp, 'config');
  const current = join(tmp, 'config', 'projects', 'mock');
  mkdirSync(current, { recursive: true });
  // Filesystem modification times may round down under load.
  const now = Date.now() - 3000;
  for (const delta of [-10000, 200]) {
    appendFileSync(
      join(current, session + '.jsonl'),
      JSON.stringify({
        timestamp: new Date(now + delta).toISOString(),
        type: 'assistant',
        requestId: String(delta),
        message: {
          model: 'synthetic',
          usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 100 },
        },
      }) + '\n',
    );
  }
  const live = { at: now, session, project: 'site', role: 'lead' };
  const measure = () =>
    deviceUsage([{ id: 'site', spaces: ['Personal'] }], new URLSearchParams({ project: 'site' }), live);
  const running = await measure();
  assert.equal(running.live, true);
  assert.equal(running.tokens, 130 * 8);
  assert.equal(running.chat, 130 * 5);
  assert.equal(running.implementation, 130 * 2);
  assert.equal(running.consultation, 130);
  assert.equal((await breakdown(0, 'other', undefined, live)).total.tokens, 130);
  recordConversation(folder, { ...basic, ...live });
  assert.deepEqual(await measure(), { ...running, live: false });
});
