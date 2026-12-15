import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { join, resolve } from 'node:path';

for (const signal of ['SIGINT', 'SIGTERM'])
  test(
    'Demo shuts down and cleans up the temporary directory · ' + signal,
    { timeout: 15000 },
    async (t) => {
      const tmp = mkdtempSync(join(tmpdir(), 'relais-test-ui-'));
      const state = join(tmp, 'profile');
      const english = signal === 'SIGTERM';
      const proc = spawn(
        resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais'),
        ['demo', '--lang', english ? 'en' : 'fr'],
        {
          cwd: tmp,
          env: { ...process.env, TMPDIR: tmp, RELAIS_HOME: state },
          stdio: ['ignore', 'pipe', 'inherit'],
        },
      );
      t.after(() => {
        if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGKILL');
        rmSync(tmp, { recursive: true, force: true });
      });
      const exit = once(proc, 'exit');
      let out = '';
      for await (const part of proc.stdout) {
        out += part.toString();
        if (out.includes('Ctrl+C')) break;
      }
      const url = out.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      assert.ok(url);
      assert.ok(readdirSync(tmp).some((dir) => dir.startsWith('relais-demo-')));
      assert.equal((await fetch(url + '/api/me')).status, 401);
      const code = out.match(/\b[a-f0-9]{48}\b/)?.[0];
      assert.ok(code);
      const login = await fetch(url + '/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      assert.equal(login.status, 200);
      const headers = { cookie: login.headers.get('set-cookie').split(';')[0] };
      const me = await (await fetch(url + '/api/me?overview=1', { headers })).json();
      assert.equal(me.source, 'demo');
      assert.equal(me.actor.account, 'camille');
      assert.equal(
        me.projects.reduce((sum, p) => sum + p.counts.total, 0),
        7,
      );
      assert.equal(
        me.projects.reduce((sum, p) => sum + p.counts.inbox, 0),
        2,
      );
      const recent = await (await fetch(url + '/api/tickets?days=7', { headers })).json();
      assert.equal(recent.total, 6);
      assert.equal(
        recent.tickets[0].title,
        english ? 'Keep filters when reopening a view' : 'Conserver les filtres à la réouverture',
      );
      proc.kill(signal);
      assert.deepEqual(await exit, [0, null]);
      assert.ok(!existsSync(state));
      assert.ok(!readdirSync(tmp).some((dir) => dir.startsWith('relais-demo-')));
    },
  );
