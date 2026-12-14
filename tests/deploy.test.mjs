import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  statSync,
  copyFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
test('Déploiement · génération de la configuration, droits du secret, nouvelle tentative, redéploiement et simulation sans réseau', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relais deploy '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, 'node_modules/.bin'), { recursive: true });
  copyFileSync('scripts/deploy.mjs', join(dir, 'scripts/deploy.mjs'));
  copyFileSync('wrangler.jsonc', join(dir, 'wrangler.jsonc'));
  writeFileSync(
    join(dir, 'node_modules/.bin/wrangler'),
    `#!/usr/bin/env node
const fs=require('node:fs'),args=process.argv.slice(2);
fs.appendFileSync('trace',JSON.stringify(args)+'\\n');
if(args[1]==='info') console.log(JSON.stringify({uuid:'01020304-0000-4000-8000-0123456789ab'}));
if(args.includes('--secrets-file')){
  const path=args[args.indexOf('--secrets-file')+1];
  if((fs.statSync(path).mode & 0o777)!==0o600 || !/^[0-9a-f]{64}$/.test(JSON.parse(fs.readFileSync(path)).RELAIS_BOOTSTRAP))process.exit(4);
}
`,
    { mode: 0o700 },
  );
  const run = (...args) =>
    spawnSync(process.execPath, ['scripts/deploy.mjs', ...args], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        RELAIS_WORKER: 'demo-relais',
        RELAIS_HOME: join(dir, 'state'),
        RELAIS_JURISDICTION: 'eu',
      },
      encoding: 'utf8',
    });
  const trace = () =>
    readFileSync(join(dir, 'trace'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
  assert.notEqual(run('--dryrun').status, 0);
  assert.ok(!existsSync(join(dir, 'trace')));
  assert.equal(run('--dry-run').status, 0);
  assert.deepEqual(trace(), [['deploy', '--dry-run', '--config', 'wrangler.jsonc']]);
  assert.ok(!existsSync(join(dir, 'state')));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(readFileSync(join(dir, 'wrangler.production.json'), 'utf8'));
  assert.equal(config.name, 'demo-relais');
  assert.equal(config.d1_databases[0].database_id, '01020304-0000-4000-8000-0123456789ab');
  const secret = join(dir, 'state/bootstrap/demo-relais.txt');
  assert.equal(statSync(secret).mode & 0o777, 0o600);
  const value = readFileSync(secret, 'utf8').trim();
  assert.ok(!result.stdout.includes(value));
  assert.ok(!JSON.stringify(trace()).includes(value));
  assert.deepEqual(trace()[1], [
    'd1',
    'create',
    'demo-relais',
    '--no-update-config',
    '--jurisdiction',
    'eu',
  ]);
  assert.ok(trace()[3].includes('--remote'));
  assert.equal(trace()[4][0], 'deploy');
  assert.ok(!existsSync(trace().at(-1).at(-1)));
  assert.equal(run().status, 0);
  assert.equal(readFileSync(secret, 'utf8').trim(), value);
  assert.equal(trace().filter((a) => a[1] === 'create').length, 1);
  rmSync(secret);
  assert.equal(run().status, 0);
  assert.ok(!existsSync(secret));
  assert.deepEqual(trace().at(-1), ['deploy', '--config', 'wrangler.production.json']);
});
