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
    return { cli, run, device: login.device, cwd, git };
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
  const metrics = (await request('usage?space=Labo', null, cookie)).data;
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
    'Historique',
    '--check',
    'node --check answer.cjs',
    '--regression',
    'node --check answer.cjs',
    '--sensitive',
    'secrets',
    '--auto-land',
  );
  const parent = await local('quick', 'Premier calcul', '--scope', 'answer.cjs');
  assert.equal(parent.state, 'delivered');
  const child = await local(
    'ticket',
    'Deuxième calcul',
    '--criteria',
    'Garde le contrat',
    '--scope',
    'answer.cjs',
    '--depends',
    parent.id,
  );
  await local('note', child.id, 'Décision durable');
  const series = join(tmp, 'series.json');
  writeFileSync(
    series,
    JSON.stringify({
      topic: 'Série',
      design: 'Livrer ensemble',
      depends: [child.id],
      tasks: [
        { title: 'Gauche', criteria: 'Un', scope: ['a'] },
        { title: 'Droite', criteria: 'Deux', scope: ['b'] },
      ],
    }),
  );
  const chain = await local('chantier', series);
  const backup = await local('store', 'backup', join(tmp, 'sauvegarde.sqlite'));
  assert.equal(backup.integrity, 'ok');
  assert.equal(statSync(backup.file).mode & 0o777, 0o600);
  await assert.rejects(local('store', 'backup', backup.file), /existe/);
  const migrate = ['store', 'migrate', '--project', 'archive'];
  assert.equal((await home.cli(...migrate)).preview, true);
  assert.ok(!(await home.cli('projects')).some((p) => p.id === 'archive'));
  const imported = await home.cli(...migrate, '--apply');
  assert.equal(imported.imported, 4);
  assert.equal((await home.cli(...migrate, '--apply')).skipped, 4);
  const mirror = await work.cli('show', parent.id);
  const stats = await work.cli('stats', '--space', 'Historique');
  assert.equal(stats.find((row) => row.route === 'express').single, 1);
  assert.equal(
    stats.reduce((n, r) => n + r.total, 0),
    4,
  );
  assert.equal(
    stats.reduce((n, r) => n + r.usage.usd, 0),
    parent.usage.usd,
  );
  assert.deepEqual((await request('usage?space=Historique', null, cookie)).data, []);
  assert.equal(mirror.ticket.evidence.sha, parent.evidence.sha);
  assert.equal(mirror.ticket.session, undefined);
  assert.equal(mirror.ticket.author, 'alice');
  assert.equal(mirror.ticket.rev, parent.rev + 1);
  assert.equal(mirror.events.length, mirror.ticket.rev);
  const nextTicket = await work.cli('show', child.id);
  assert.deepEqual(nextTicket.ticket.depends, [parent.id]);
  assert.equal(nextTicket.events[1].detail, 'Décision durable');
  assert.equal((await work.cli('chantier', chain.tickets[1].id)).total, 2);
  await local('note', child.id, 'Nouvelle note');
  await assert.rejects(home.cli(...migrate, '--apply'), /Aucun écrasement/);
  assert.equal((await work.cli('show', child.id)).ticket.rev, nextTicket.ticket.rev);
  console.log('Copie SQLite → D1 · secours, simulation, import, répétition et collision vérifiés');
  await work.cli('admin', 'revoke', 'eve', 'tools');
  assert.deepEqual((await request('usage', null, cookie)).data, []);
  assert.deepEqual(await guest.cli('projects'), []);
  await request('tickets/' + t.id, null, cookie, 404);
  await home.cli('admin', 'revoke-device', guest.device);
  await assert.rejects(guest.cli('whoami'), /révoquée/);
  await request('me', null, cookie, 401);
  await guest.cli('logout');
  assert.equal((await guest.cli('profiles')).find((p) => p.active).name, 'local');
  assert.equal((await guest.cli('profiles')).find((p) => p.name === 'collectif').url, 'Déconnecté');
  const adminInvite = await request('admin', { action: 'invite', account: 'alice' }, a);
  await assert.rejects(
    guest.run(['login', url, '--profile', 'collectif'], adminInvite.data.code),
    /autre compte/,
  );
  await assert.rejects(
    guest.run(['login', 'https://other.invalid', '--profile', 'collectif'], adminInvite.data.code),
    /autre URL/,
  );
  await guest.run(['login', url, '--profile', 'autre'], adminInvite.data.code);
  assert.equal((await guest.cli('whoami')).account, 'alice');
  await guest.cli('logout');
  const replacement = await request('admin', { action: 'invite', account: 'eve' }, a);
  await guest.run(['login', url, '--profile', 'collectif'], replacement.data.code);
  assert.equal((await guest.cli('whoami')).account, 'eve');
  console.log('Enrôlement · identité et magasin liés au profil, code erroné non consommé');
  console.log(
    'CLI · deux installations, une prise, une lecture révoquée et un contrôle de dépendance Git OK',
  );
}
