import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { strict as assert } from 'node:assert';
import { contract } from '../tests/contract.mjs';
import { clients } from '../tests/clients.mjs';
import { liveContract } from '../tests/live-contract.mjs';
mkdirSync('.wrangler', { recursive: true });
const tmp = mkdtempSync(resolve('.wrangler', 'contract-'));
const server = createServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const port = String(server.address().port);
server.close();
const url = 'http://127.0.0.1:' + port;
const wrangler = resolve('node_modules/.bin/wrangler');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', CI: 'true' };
const code = randomBytes(32).toString('hex');
const file = join(tmp, '.dev.vars');
writeFileSync(file, 'RELAIS_BOOTSTRAP=' + code + '\n', { mode: 0o600 });
let proc;
try {
  execFileSync(wrangler, ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', tmp], {
    env,
    stdio: 'inherit',
  });
  proc = spawn(
    wrangler,
    [
      'dev',
      '--local',
      '--ip',
      '127.0.0.1',
      '--port',
      port,
      '--persist-to',
      tmp,
      '--env-file',
      file,
      '--log-level',
      'warn',
    ],
    { env, detached: true, stdio: 'inherit' },
  );
  for (let i = 0; i < 200; i++) {
    if (proc.exitCode !== null) throw new Error('Could not start Wrangler');
    if (
      await fetch(url + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await delay(150);
  }
  const credentials = await contract((req) => fetch(req), code, url);
  await clients(tmp, url, credentials);
  await liveContract(url, credentials.a);
  console.log('Durable Object · authenticated push and access revocation passed');
  const page = await fetch(url + '/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Claude Relais/);
  for (const file of ['app.js', 'style.css', 'controls.js', 'controls.css']) {
    const asset = await fetch(url + '/' + file);
    assert.equal(asset.status, 200, file);
    assert.match(asset.headers.get('content-type'), file.endsWith('.js') ? /javascript/ : /text\/css/);
  }
  assert.equal((await fetch(url + '/.dev.vars')).status, 404);
  console.log('Worker, D1 and asset contract passed');
  execFileSync(wrangler, ['deploy', '--dry-run', '--outdir', join(tmp, 'bundle')], {
    env,
    stdio: 'inherit',
  });
} finally {
  if (proc && proc.exitCode === null) {
    process.kill(-proc.pid, 'SIGTERM');
    await Promise.race([once(proc, 'exit'), delay(2000, undefined, { ref: false })]);
  }
  rmSync(tmp, { recursive: true, force: true });
}
