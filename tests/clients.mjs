import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export async function clients(tmp, url, { a, request }) {
  const cmd = resolve('bin/claude-relais.mjs');
  const make = async (name, account) => {
    const state = join(tmp, name, 'state'),
      cwd = join(tmp, name, 'repo');
    mkdirSync(cwd, { recursive: true });
    const env = {
      ...process.env,
      RELAIS_HOME: state,
      RELAIS_DEVICE: name,
      RELAIS_CLAUDE: resolve('tests/fixtures/fake-claude.mjs'),
    };
    delete env.RELAIS_PROFILE;
    const run = async (args, input = '') => {
      const proc = promisify(execFile)(cmd, [...args, '--json'], {
        encoding: 'utf8',
        env,
        cwd,
        timeout: 25000,
      });
      proc.child.stdin.end(input);
      const { stdout } = await proc;
      return JSON.parse(stdout);
    };
    const grant = await request('admin', { action: 'invite', account }, a);
    const login = await run(['login', url, '--profile', 'collectif'], grant.data.code);
    const cli = (...args) => run(args);
    assert.equal((await cli('whoami')).account, account);
    assert.equal(statSync(join(state, 'profiles/collectif/profile.json')).mode & 0o777, 0o600);
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 40\n');
    git('add', '.');
    git(
      '-c',
      'user.name=Demo',
      '-c',
      'user.email=demo@localhost',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'Initial',
    );
    return { cli, device: login.device, cwd, git };
  };
  const home = await make('Home', 'alice'),
    work = await make('Work', 'alice'),
    guest = await make('Lecture', 'eve');
  await home.cli('admin', 'project', 'tools', '--space', 'Labo,Atelier');
  await home.cli('admin', 'grant', 'eve', 'tools', 'reader');
  for (const p of [home, work])
    await p.cli(
      'init',
      '--project',
      'tools',
      '--check',
      'node --check answer.cjs',
      '--regression',
      "node -e \"require('assert').equal(require('./answer.cjs'),42)\"",
      '--sensitive',
      'auth',
      '--auto-land',
    );
  const draft = [
    'quick',
    'Corriger la réponse',
    '--scope',
    'answer.cjs',
    '--project',
    'tools',
    '--no-run',
  ];
  await assert.rejects(guest.cli(...draft), /Droits insuffisants/);
  const t = await home.cli(...draft);
  assert.equal((await guest.cli('status', '--space', 'Atelier')).tickets[0].id, t.id);
  assert.equal((await guest.cli('projects')).length, 1);
  const results = await Promise.allSettled([home, work].map((x) => x.cli('go', t.id, '--manual')));
  const winner = results.findIndex((r) => r.status === 'fulfilled');
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  const owner = [home, work][winner],
    other = [work, home][winner];
  const { worktree } = results[winner].value;
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  const result = await owner.cli('finish', t.id, 'La réponse vaut 42');
  assert.equal(result.state, 'delivered');
  assert.equal((await other.cli('show', t.id)).ticket.evidence.sha, result.evidence.sha);
  assert.equal(owner.git('show', 'main:answer.cjs'), 'module.exports = 40');
  assert.equal(owner.git('show', 'relais/tools/integration:answer.cjs'), 'module.exports = 42');
  const next = await other.cli(...draft, '--depends', t.id);
  await assert.rejects(other.cli('go', next.id, '--manual'), /absent de ce poste/);
  assert.equal((await other.cli('show', next.id)).ticket.state, 'open');
  const code = (await guest.cli('web-code')).code;
  const session = await request('auth/login', { code });
  const cookie = session.cookie.split(';')[0];
  assert.equal((await request('tickets?space=Labo', null, cookie)).data.total, 2);
  await request('tickets', {}, cookie, 403);
  await work.cli('admin', 'revoke', 'eve', 'tools');
  assert.deepEqual(await guest.cli('projects'), []);
  await request('tickets/' + t.id, null, cookie, 404);
  await home.cli('admin', 'revoke-device', guest.device);
  await assert.rejects(guest.cli('whoami'), /révoquée/);
  await request('me', null, cookie, 401);
  await guest.cli('logout');
  assert.equal((await guest.cli('profiles')).find((p) => p.active).name, 'local');
  console.log(
    'CLI · deux installations, une prise, une lecture révoquée et un contrôle de dépendance Git OK',
  );
}
