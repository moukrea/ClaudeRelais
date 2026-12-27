import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { remoteReply } from './remote-reply.mjs';

export async function clients(tmp, url, { a, request }) {
  const cmd = resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais');
  const make = async (name, account) => {
    const state = join(tmp, name, 'state'),
      cwd = join(tmp, name, 'repo');
    mkdirSync(cwd, { recursive: true });
    const env = {
      ...process.env,
      RELAIS_HOME: state,
      RELAIS_DESK: '0',
      RELAIS_NOTIFY: 'off',
      RELAIS_TERMINAL: 'tmux',
      TMUX_TMPDIR: tmp,
      CLAUDE_CONFIG_DIR: join(tmp, name, 'config'),
      RELAIS_DEVICE: name,
      RELAIS_CLAUDE: resolve('tests/fixtures/fake-claude.mjs'),
    };
    delete env.RELAIS_PROFILE;
    // Keep literal assertions independent of the test host's locale.
    const run = async (args, input = '', language = 'en') => {
      const proc = promisify(execFile)(cmd, [...args, '--json'], {
        encoding: 'utf8',
        env: { ...env, RELAIS_LANG: language },
        cwd,
        timeout: 25000,
      });
      // A command refused at once may be gone before its input is written.
      proc.child.stdin.on('error', () => {});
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
    const launch = async (args = [], dir = cwd, language = 'en') => {
      const { stdout } = await promisify(execFile)(cmd, args, {
        encoding: 'utf8',
        env: { ...env, RELAIS_LANG: language },
        cwd: dir,
        timeout: 25000,
      });
      return JSON.parse(stdout);
    };
    return { cli, run, launch, device: login.device, cwd, git, env };
  };
  const home = await make('Home', 'alice'),
    work = await make('Work', 'alice'),
    guest = await make('Reader', 'eve');
  await home.cli('admin', 'project', 'tools', '--space', 'Lab,Studio');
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
  const draft = ['quick', 'Fix the answer', '--scope', 'answer.cjs', '--project', 'tools', '--no-run'];
  await assert.rejects(guest.cli(...draft), /Insufficient permissions/);
  await assert.rejects(guest.run(draft, '', 'fr'), /Droits insuffisants/);
  const t = await home.cli(...draft);
  assert.equal((await guest.cli('status', '--space', 'Studio')).tickets[0].id, t.id);
  assert.equal((await guest.cli('projects')).length, 1);
  const results = await Promise.allSettled([home, work].map((x) => x.cli('go', t.id, '--manual')));
  const winner = results.findIndex((r) => r.status === 'fulfilled');
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  const owner = [home, work][winner],
    other = [work, home][winner];
  const { worktree } = results[winner].value;
  writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
  const result = await owner.cli('finish', t.id, 'The answer is 42');
  assert.equal(result.state, 'delivered');
  assert.equal((await other.cli('show', t.id)).ticket.evidence.sha, result.evidence.sha);
  assert.equal(owner.git('show', 'main:answer.cjs'), 'module.exports = 40');
  assert.equal(owner.git('show', 'relais/tools/integration:answer.cjs'), 'module.exports = 42');
  const next = await other.cli(...draft, '--depends', t.id);
  await assert.rejects(other.cli('go', next.id, '--manual'), /missing on this machine/);
  assert.equal((await other.cli('show', next.id)).ticket.state, 'open');
  const code = (await guest.cli('web-code')).code;
  const session = await request('auth/login', { code });
  const cookie = session.cookie.split(';')[0];
  assert.equal((await request('tickets?space=Lab', null, cookie)).data.total, 2);
  const metrics = (await request('usage?space=Lab', null, cookie)).data;
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0].project, 'tools');
  assert.equal(metrics[0].total, 2);
  await request('usage?days=-1', null, cookie, 400);
  await request('tickets', {}, cookie, 403);
  await request('admin/import', {}, cookie, 403);
  const local = (...args) => home.cli(...args, '--profile', 'local');
  await local(
    'init',
    '--project',
    'archive',
    '--space',
    'History',
    '--check',
    'node --check answer.cjs',
    '--regression',
    'node --check answer.cjs',
    '--sensitive',
    'secrets',
    '--auto-land',
  );
  const parent = await local('quick', 'First calculation', '--scope', 'answer.cjs');
  assert.equal(parent.state, 'delivered');
  const child = await local(
    'ticket',
    'Second calculation',
    '--criteria',
    'Keep the contract',
    '--scope',
    'answer.cjs',
    '--depends',
    parent.id,
  );
  await local('note', child.id, 'Lasting decision');
  const series = join(tmp, 'series.json');
  writeFileSync(
    series,
    JSON.stringify({
      topic: 'Series',
      design: 'Deliver together',
      depends: [child.id],
      tasks: [
        { title: 'Left', criteria: 'One', scope: ['a'] },
        { title: 'Right', criteria: 'Two', scope: ['b'] },
      ],
    }),
  );
  const chain = await local('bundle', series);
  const backup = await local('store', 'backup', join(tmp, 'sauvegarde.sqlite'));
  assert.equal(backup.integrity, 'ok');
  assert.equal(statSync(backup.file).mode & 0o777, 0o600);
  await assert.rejects(local('store', 'backup', backup.file), /already exists/);
  const migrate = ['store', 'migrate', '--project', 'archive'];
  assert.equal((await home.cli(...migrate)).preview, true);
  assert.ok(!(await home.cli('projects')).some((p) => p.id === 'archive'));
  const imported = await home.cli(...migrate, '--apply');
  assert.equal(imported.imported, 4);
  assert.equal((await home.cli(...migrate, '--apply')).skipped, 4);
  const mirror = await work.cli('show', parent.id);
  const stats = await work.cli('stats', '--space', 'History');
  assert.equal(stats.find((row) => row.route === 'express').single, 1);
  assert.equal(
    stats.reduce((n, r) => n + r.total, 0),
    4,
  );
  assert.equal(
    stats.reduce((n, r) => n + r.usage.usd, 0),
    parent.usage.usd,
  );
  assert.deepEqual((await request('usage?space=History', null, cookie)).data, []);
  assert.equal(mirror.ticket.evidence.sha, parent.evidence.sha);
  assert.equal(mirror.ticket.session, undefined);
  assert.equal(mirror.ticket.author, 'alice');
  assert.equal(mirror.ticket.rev, parent.rev + 1);
  assert.equal(mirror.events.length, mirror.ticket.rev);
  const nextTicket = await work.cli('show', child.id);
  assert.deepEqual(nextTicket.ticket.depends, [parent.id]);
  assert.equal(nextTicket.events[1].detail, 'Lasting decision');
  assert.equal((await work.cli('bundle', chain.tickets[1].id)).total, 2);
  // A ticket that moved on at the source is extended at the destination.
  await local('note', child.id, 'New note');
  const again = await home.cli(...migrate, '--apply');
  assert.deepEqual([again.imported, again.skipped, again.updated], [0, 3, 1]);
  const longer = await work.cli('show', child.id);
  assert.equal(longer.ticket.rev, nextTicket.ticket.rev + 1);
  assert.equal(longer.events[1].detail, 'New note');
  // Once it changed at the destination too, nothing is overwritten.
  await work.cli('note', child.id, 'Seen at the destination');
  await local('note', child.id, 'Another note');
  await assert.rejects(home.cli(...migrate, '--apply'), /No data was overwritten/);
  assert.equal((await work.cli('show', child.id)).ticket.rev, longer.ticket.rev + 1);
  console.log('SQLite to D1 backup, preview, import, repeat, extension and collision verified');
  await work.cli('admin', 'revoke', 'eve', 'tools');
  assert.deepEqual((await request('usage', null, cookie)).data, []);
  assert.deepEqual(await guest.cli('projects'), []);
  await request('tickets/' + t.id, null, cookie, 404);
  await home.cli('admin', 'revoke-device', guest.device);
  await assert.rejects(guest.cli('whoami'), /revoked/);
  await request('me', null, cookie, 401);
  await guest.cli('logout');
  assert.equal((await guest.cli('profiles')).find((p) => p.active).name, 'local');
  assert.equal((await guest.cli('profiles')).find((p) => p.name === 'collectif').url, 'Signed out');
  const adminInvite = await request('admin', { action: 'invite', account: 'alice' }, a);
  await assert.rejects(
    guest.run(['login', url, '--profile', 'collectif'], adminInvite.data.code),
    /different account/,
  );
  await assert.rejects(
    guest.run(['login', 'https://other.invalid', '--profile', 'collectif'], adminInvite.data.code),
    /different URL/,
  );
  const named = await guest.run(
    ['login', url, '--profile', 'other', '--label', 'Office desktop'],
    adminInvite.data.code,
  );
  assert.equal((await guest.cli('whoami')).account, 'alice');
  // The name given at sign-in is the one the others read, whatever the environment says.
  const mine = (await guest.cli('admin', 'devices')).find((x) => x.id === named.device);
  assert.equal(mine.label, 'Office desktop');
  await guest.cli('logout');
  const replacement = await request('admin', { action: 'invite', account: 'eve' }, a);
  await guest.run(['login', url, '--profile', 'collectif'], replacement.data.code);
  assert.equal((await guest.cli('whoami')).account, 'eve');
  // The same checkout is registered as "tools" on D1 and "archive" on SQLite.
  // The folder preference is independent of the default profile and is never
  // inferred from a project file, even if a remote account is signed out.
  const sub = join(home.cwd, 'src');
  mkdirSync(sub, { recursive: true });
  await home.cli('profile', 'pin', 'collectif');
  const changed = await home.cli('profile', 'use', 'local');
  assert.equal(changed.active, 'collectif');
  assert.equal(changed.defaultProfile, 'local');
  assert.equal(changed.pinnedAt, home.cwd);
  assert.equal((await home.launch(['--dry-run'], sub)).profile, 'collectif');
  assert.equal((await home.launch(['--dry-run'], join(home.cwd, '..'))).profile, 'local');
  assert.match((await home.launch([], sub)).context, /Bound projects · tools/);
  assert.match((await home.launch(['--profile=local'], sub)).context, /Bound projects · archive/);
  assert.equal((await home.cli('where')).project, 'tools');
  assert.equal((await home.cli('show', t.id)).ticket.id, t.id);
  assert.equal((await local('where')).project, 'archive');
  await home.cli('logout');
  await assert.rejects(home.launch([], sub), /Run login/);
  await assert.rejects(home.launch([], sub, 'fr'), /Lancer login/);
  assert.equal((await home.cli('profile', 'unpin')).profile, 'local');
  assert.match((await home.launch([], sub)).context, /Bound projects · archive/);
  console.log(
    'Folder profile · remote and local in the same checkout, override, sign-out and removal verified',
  );
  console.log(
    'Enrolment binds identity and instance to the profile and preserves mismatched invitations',
  );
  console.log('CLI · two installations, one claim, revoked access, Git dependency check passed');
  await remoteReply(tmp, make);
}
