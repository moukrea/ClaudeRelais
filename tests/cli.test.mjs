import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { replacements } from '../dist/local/express.js';
const bin = resolve('bin/claude-relais.mjs'),
  claude = resolve('tests/fixtures/fake-claude.mjs');
const fixture = (test, mode = 'normal', auto = true) => {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-cli-'));
  test.after(() => rmSync(tmp, { recursive: true, force: true }));
  const cwd = join(tmp, 'synthetic'),
    dir = join(tmp, 'State folder');
  mkdirSync(cwd);
  const env = {
    ...process.env,
    RELAIS_HOME: dir,
    RELAIS_PROFILE: 'local',
    RELAIS_CLAUDE: claude,
    RELAIS_DEVICE: 'Office',
    CLAUDE_CONFIG_DIR: join(tmp, 'config'),
  };
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const run = (...args) => spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout: 30000 });
  const cli = (...args) => {
    const out = run(...args, '--json');
    assert.equal(out.status, 0, out.stderr + ' · ' + args);
    return JSON.parse(out.stdout);
  };
  git('init', '-b', 'main', '-q');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 40\n');
  writeFileSync(join(cwd, 'mode.txt'), mode);
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-q', '-m', 'Initial');
  const local = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']).status === 0;
  cli(
    'init',
    '--project',
    'demo',
    '--check',
    "node -e \"require('assert').equal(require('./answer.cjs'),42)\"",
    '--regression',
    'node --check answer.cjs',
    '--sensitive',
    'secrets',
    ...(local ? [] : ['--trusted', '--accept']),
    ...(auto ? ['--auto-land'] : []),
  );
  const draft = (...args) =>
    cli('ticket', 'Résultat attendu', '--criteria', 'Répondre 42', '--scope', 'answer.cjs', ...args);
  return { cwd, dir, git, run, cli, draft, env };
};
test('Le parcours express appelle uniquement le modèle de correction et préserve le checkout', (t) => {
  const { git, cli, dir } = fixture(t);
  const initial = git('rev-parse', 'main');
  const ticket = cli('quick', 'Répondre 42', '--scope', 'answer.cjs');
  assert.equal(ticket.usage.requests, 1);
  assert.equal(ticket.state, 'delivered');
  assert.equal(cli('runs', ticket.id)[0].role, 'patch');
  assert.equal(git('rev-parse', 'main'), initial);
  assert.equal(git('show', 'relais/demo/integration:answer.cjs'), 'module.exports = 42');
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(existsSync(join(dir, 'profiles/local/store.sqlite')), true);
});
test('Si la correction est hors périmètre, un implémenteur reprend le même ticket', (t) => {
  const { cli } = fixture(t, 'fallback');
  const ticket = cli('quick', 'Répondre 42', '--scope', 'answer.cjs');
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(
    cli('runs', ticket.id).map((r) => r.role),
    ['patch', 'worker'],
  );
  assert.equal(cli('status', '--all').total, 1);
  assert.equal(ticket.usage.requests, 2);
});
test('Un remplacement ambigu, hors dossier ou sur des plages recouvrantes est refusé', () => {
  assert.throws(
    () => replacements({ a: 'foo foo' }, [{ path: 'a', before: 'foo', after: 'bar' }]),
    /ambigu/,
  );
  assert.throws(
    () => replacements({ a: 'foo' }, [{ path: 'b', before: 'foo', after: 'bar' }]),
    /hors dossier/,
  );
  assert.throws(
    () =>
      replacements({ a: 'fox' }, [
        { path: 'a', before: 'fo', after: 'fa' },
        { path: 'a', before: 'ox', after: 'ax' },
      ]),
    /Chevauchement/,
  );
  assert.equal(
    replacements({ a: 'fox bag' }, [
      { path: 'a', before: 'fo', after: 'faa' },
      { path: 'a', before: 'ag', after: 'g' },
    ]).get('a'),
    'faax bg',
  );
});
test('Risque haut, plan puis revue indépendante et accord sur le commit livré', (t) => {
  const { cli, run, draft } = fixture(t);
  const { id } = draft('--high');
  assert.equal(cli('go', id).point.kind, 'plan');
  const ticket = cli('approve', id, '--start');
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.review, 'Aucun défaut détecté');
  assert.notEqual(run('approve', id, '--commit', 'a'.repeat(40)).status, 0);
  assert.equal(cli('approve', id, '--commit', ticket.evidence.sha).state, 'landing');
  assert.equal(cli('land', id).state, 'delivered');
  assert.deepEqual(
    cli('runs', id).map((r) => r.role),
    ['plan', 'worker', 'review'],
  );
});
test('Une question libère le projet. Un choix par numéro permet la reprise.', (t) => {
  const { cli, draft } = fixture(t, 'ask');
  const { id } = draft();
  const question = cli('go', id);
  assert.equal(question.point.kind, 'question');
  assert.equal(cli('inbox').total, 1);
  const answer = cli('answer', id, '1', '--start');
  assert.equal(answer.state, 'delivered');
  assert.equal(answer.lastAnswer, 'Choix quarante-deux');
});
test('Une panne conserve un commit non vérifié, le retrait ne relance rien', (t) => {
  const { cli, draft, run, git } = fixture(t, 'halt');
  const { id } = draft();
  assert.notEqual(run('go', id).status, 0);
  const parked = cli('show', id).ticket;
  assert.equal(parked.point.kind, 'machine');
  assert.equal(git('show', 'relais/demo/' + id + ':answer.cjs'), 'module.exports = 41');
  assert.equal(cli('retire', id).state, 'retired');
  assert.notEqual(run('go', id).status, 0);
});
test(
  'Arrêt depuis un autre terminal pendant une modification et sauvegarde sans validation',
  { timeout: 30000 },
  async (t) => {
    const { cli, draft, git } = fixture(t, 'wait');
    const { id } = draft();
    const task = cli('go', id, '--background');
    assert.ok(task.pid);
    for (let n = 0; n < 100; n++) {
      const tree = git('worktree', 'list', '--porcelain')
        .split('\n')
        .find((l) => l.startsWith('worktree ') && l.endsWith(id));
      if (tree && readFileSync(join(tree.slice(9), 'answer.cjs'), 'utf8').includes('41')) break;
      await delay(50);
    }
    cli('stop', id);
    for (let n = 0; n < 40; n++) {
      if (cli('show', id).ticket.state === 'paused') break;
      await delay(75);
    }
    assert.equal(cli('show', id).ticket.point.kind, 'pause');
    assert.equal(git('show', 'relais/demo/' + id + ':answer.cjs'), 'module.exports = 41');
  },
);
test('Les réglages du poste dédié sont locaux et réversibles', (t) => {
  const { run, cli } = fixture(t);
  const lead = () => JSON.parse(run('--name', 'Mon sujet').stdout);
  assert.ok(!lead().args.includes('--dangerously-skip-permissions'));
  cli('setup', '--dedicated', '--accept');
  assert.ok(lead().args.includes('--dangerously-skip-permissions'));
  assert.equal(lead().args.includes('--strict-mcp-config'), true);
  assert.ok(!JSON.parse(run('--full').stdout).args.includes('--strict-mcp-config'));
  cli('setup', '--standard');
  assert.ok(!lead().args.includes('--dangerously-skip-permissions'));
});
test('Chantier · création atomique, une seule validation et un seul changement de la branche d’intégration', (t) => {
  const { cwd, git, cli, run } = fixture(t, 'series');
  const spec = {
    topic: 'La réponse',
    design: 'Livrer le calcul et sa note ensemble',
    tasks: [
      { title: 'Calcul', criteria: 'Retourner 42', scope: ['answer.cjs'] },
      { title: 'Note', criteria: 'Écrire 42', scope: ['notes.txt'] },
    ],
  };
  const json = join(cwd, 'chantier.json');
  writeFileSync(json, JSON.stringify({ ...spec, tasks: [spec.tasks[0], { title: 'Pas de critères' }] }));
  assert.notEqual(run('chantier', json).status, 0);
  assert.equal(cli('status', '--all').total, 0);
  writeFileSync(json, JSON.stringify(spec));
  const created = cli('chantier', json);
  assert.equal(created.total, 2);
  const [a, b] = created.tickets;
  assert.equal(a.bundle, b.id);
  assert.deepEqual(b.depends, [a.id]);
  assert.equal(b.blocked, 1);
  assert.match(run('go', b.id).stderr, /Dépendance/i);
  assert.match(
    run('ticket', 'Autre', '--criteria', 'Vérifier', '--depends', a.id).stderr,
    /numéro final/,
  );
  assert.match(run('edit', b.id, '--depends', b.id).stderr, /ordre/);
  const next = cli('chantier', b.id, '--start', '--budget', '0.5');
  const [first, final] = next.tickets;
  assert.equal(first.state, 'delivered');
  assert.match(first.delivery, /chantier/);
  assert.equal(final.state, 'approval');
  assert.equal(final.risk, 'low');
  assert.ok(final.evidence.assumptions[0].includes('Nombre entier'));
  assert.ok(final.evidence.gates.includes('regression'));
  assert.deepEqual(final.evidence.files, ['answer.cjs', 'notes.txt']);
  assert.ok(!git('branch', '--list', 'relais/demo/integration'));
  const diff = cli('diff', b.id);
  assert.match(diff, /notes.txt/);
  assert.match(diff, /answer.cjs/);
  cli('approve', b.id, '--commit', final.evidence.sha);
  assert.equal(cli('land', b.id).state, 'delivered');
  assert.equal(git('show', 'relais/demo/integration:answer.cjs'), 'module.exports = 42');
  assert.equal(git('show', 'relais/demo/integration:notes.txt'), '42');
  assert.equal(git('show', 'main:answer.cjs'), 'module.exports = 40');
});
test('Une commande en double ne prend pas la main sur le travail manuel', (t) => {
  const { cli, run, draft } = fixture(t);
  const ticket = draft();
  cli('go', ticket.id, '--manual');
  assert.notEqual(run('go', ticket.id).status, 0);
  assert.notEqual(run('land', ticket.id).status, 0);
  assert.equal(cli('show', ticket.id).ticket.state, 'working');
});
