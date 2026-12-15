import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { bin, fixture } from './fixtures/native.mjs';

test('A refusal at the Jaunt boundary cannot start an agent, retry silently or spend a request', async (t) => {
  const { cwd, env, tmp, draft, cli, git } = fixture(t);
  const channel = join(tmp, 'test.sock');
  const attempts = [];
  const denied = 'Jaunt refused to open a tab.';
  // Reply at the local controller boundary. No host runtime or real tab is used.
  const gate = createServer((socket) => {
    socket.on('error', () => {});
    createInterface({ input: socket }).once('line', (line) => {
      attempts.push(JSON.parse(line));
      socket.end(JSON.stringify({ ok: false, error: denied }) + '\n');
    });
  });
  gate.listen(channel);
  await once(gate, 'listening');
  t.after(() => gate.close());
  const { id } = draft();
  await assert.rejects(
    promisify(execFile)(bin, ['go', id, '--json'], {
      cwd,
      env: { ...env, RELAIS_LANG: 'en', RELAIS_PORTAL: channel, RELAIS_TERMINAL: 'auto' },
      timeout: 20000,
    }),
    (e) => e.stderr?.includes(denied),
  );
  assert.equal(attempts.length, 1);
  const [message] = attempts;
  assert.deepEqual(Object.keys(message).sort(), ['cwd', 'folder', 'name']);
  assert.ok(message.name.includes(id));
  assert.ok(!JSON.stringify(message).includes('Return 42'));
  assert.ok(!JSON.stringify(message).includes('Expected result'));
  const stopped = cli('show', id).ticket;
  assert.equal(stopped.usage.requests, 0);
  assert.notEqual(stopped.calls?.partial, true);
  assert.deepEqual(cli('runs', id), []);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('branch', '--list', 'relais/demo/integration'), '');
  const done = cli('go', id);
  assert.equal(done.state, 'delivered');
  assert.equal(done.usage.requests, 1);
  assert.equal(attempts.length, 1);
});
