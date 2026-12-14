import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { join, resolve } from 'node:path';

for (const signal of ['SIGINT', 'SIGTERM'])
  test(
    'Fermeture de la démo et nettoyage du dossier temporaire · ' + signal,
    { timeout: 15000 },
    async (t) => {
      const tmp = mkdtempSync(join(tmpdir(), 'relais-test-ui-'));
      const state = join(tmp, 'profile');
      const proc = spawn(process.execPath, [resolve('bin/claude-relais.mjs'), 'demo'], {
        cwd: tmp,
        env: { ...process.env, TMPDIR: tmp, RELAIS_HOME: state },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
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
      proc.kill(signal);
      assert.deepEqual(await exit, [0, null]);
      assert.ok(!existsSync(state));
      assert.ok(!readdirSync(tmp).some((dir) => dir.startsWith('relais-demo-')));
    },
  );
