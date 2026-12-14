import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
test(
  'Les lancements simultanés respectent trois places au total et récupèrent une place après arrêt brutal',
  { timeout: 14000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'relais-slots-'));
    const workers = [];
    t.after(async () => {
      for (const worker of workers)
        if (worker.exitCode === null && worker.signalCode === null) worker.kill('SIGKILL');
      await Promise.all(workers.map((p) => p.done));
      rmSync(dir, { recursive: true, force: true });
    });
    const worker = async (n) => {
      const child = spawn(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
      import {locked} from './dist/local/jobs.js'
      import {once} from 'node:events'
      try{
        await locked('R-000000000${n}','p${n}',async()=>{
          process.send('ready')
          await once(process,'message')
        })
      }catch(e){process.send(e.message)}
      process.disconnect()`,
        ],
        {
          env: { ...process.env, RELAIS_HOME: dir, RELAIS_PROFILE: n % 2 ? 'local' : 'team' },
          stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        },
      );
      workers.push(child);
      child.done = once(child, 'exit');
      child.result = await Promise.race([
        once(child, 'message').then(([v]) => v),
        child.done.then(() => 'exit'),
      ]);
      return child;
    };
    const first = await Promise.all([0, 1, 2, 3, 4, 5].map(worker));
    const active = first.filter((c) => c.result === 'ready');
    assert.equal(active.length, 3, first.map((c) => c.result).join(' / '));
    assert.equal(first.filter((c) => c.result.startsWith('Trois')).length, 3);
    const dead = active.pop();
    dead.kill('SIGKILL');
    await dead.done;
    const another = await worker(6);
    assert.equal(another.result, 'ready');
    active.push(another);
    const stale = await worker(first.indexOf(dead));
    assert.match(stale.result, /recover/);
    for (const p of active) p.send('finish');
    await Promise.all(active.map((p) => p.done));
    const again = await worker(6);
    assert.equal(again.result, 'ready');
    again.send('finish');
    await again.done;
  },
);
