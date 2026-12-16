import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { bin } from './fixtures/native.mjs';

const run = promisify(execFile);
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const [major, minor, patch] = version.split('.').map(Number);

test('Update looks at the published releases and installs nothing by itself', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-update-'));
  let releases = [];
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.headers['user-agent']);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(releases));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    rmSync(tmp, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    RELAIS_HOME: join(tmp, 'state'),
    RELAIS_LANG: 'en',
    RELAIS_RELEASES: 'http://127.0.0.1:' + server.address().port + '/releases',
  };
  const update = async (...args) => (await run(bin, ['update', ...args], { cwd: tmp, env })).stdout;
  const next = `${major}.${minor}.${patch + 1}`,
    later = `${major}.${minor + 1}.0`;
  releases = [
    { tag_name: 'v' + next, body: '## Fixes\n- one\nInstall or update: see the README', html_url: 'u1' },
    { tag_name: 'v' + later, body: '## New\n- app', html_url: 'u2' },
    { tag_name: 'v99.0.0', body: 'draft', draft: true },
    { tag_name: 'v98.0.0-rc.1', body: 'pre', prerelease: true },
    { tag_name: 'nightly', body: 'not a version' },
    { tag_name: 'v' + version, body: 'installed' },
  ];
  const state = JSON.parse(await update('--json'));
  assert.deepEqual(state, {
    current: version,
    latest: later,
    available: true,
    notes: `# ${later}\n## New\n- app\n\n# ${next}\n## Fixes\n- one`,
    url: 'u2',
  });
  const text = await update();
  assert.match(text, new RegExp(`Claude Relais ${later.replaceAll('.', '\\.')} is available`));
  assert.match(text, /claude-relais update --apply/);
  assert.match(seen[0], /^ClaudeRelais\/\d+\.\d+\.\d+$/);

  releases = [{ tag_name: 'v' + version, body: 'installed' }];
  assert.equal((await update()).trim(), `Claude Relais ${version} · up to date`);
  assert.equal(JSON.parse(await update('--json')).available, false);
  // Nothing newer: --apply stops before any installer runs.
  assert.equal((await update('--apply')).trim(), `Claude Relais ${version} · up to date`);

  server.close();
  await assert.rejects(update('--json'), /GitHub did not list the releases/);
});

test('The dashboard describes itself on one line for the program that embeds it', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-embed-'));
  const proc = spawn(bin, ['dashboard', '--global', '--port', '0', '--json'], {
    cwd: tmp,
    env: { ...process.env, RELAIS_HOME: join(tmp, 'state'), RELAIS_PROFILE: 'local', RELAIS_LANG: 'en' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => {
    if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGKILL');
    rmSync(tmp, { recursive: true, force: true });
  });
  const exit = once(proc, 'exit');
  const [first] = await once(proc.stdout, 'data');
  const line = JSON.parse(String(first));
  assert.match(line.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(line.local, true);
  assert.equal(line.profile, 'local');
  assert.match(line.code, /^[a-f0-9]{48}$/);
  const login = await fetch(line.url + 'api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: line.code }),
  });
  assert.equal(login.status, 200);
  proc.kill('SIGTERM');
  assert.equal((await exit)[0], 0);
});
