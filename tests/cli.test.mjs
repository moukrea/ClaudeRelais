import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import {
  symlinkSync,
  readFileSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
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
  const metrics = cli('stats')[0];
  assert.equal(metrics.tried, 1);
  assert.equal(metrics.fallback, 0);
  assert.equal(metrics.single, 1);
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
  assert.equal(cli('stats')[0].fallback, 1);
  assert.equal(cli('stats')[0].single, 0);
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
  assert.equal(parked.calls.partial, 1);
  assert.equal(cli('stats')[0].partial, 1);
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
test('Le changement de base invalide la validation, recheck refait les preuves sans autre requête', (t) => {
  const { git, cli, run, cwd } = fixture(t, 'normal', false);
  const x = cli('quick', 'La réponse', '--scope', 'answer.cjs');
  assert.equal(x.state, 'approval');
  cli('approve', x.id, '--commit', x.evidence.sha);
  writeFileSync(join(cwd, 'new.txt'), 'Un changement de la base\n');
  git('add', 'new.txt');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Nouvelle exigence');
  assert.match(run('land', x.id).stderr, /avancé/);
  const again = cli('recheck', x.id);
  assert.equal(again.state, 'approval');
  assert.notEqual(again.evidence.sha, x.evidence.sha);
  assert.equal(again.evidence.approval, undefined);
  assert.equal(again.usage.requests, x.usage.requests);
  assert.equal(cli('runs', x.id).length, 1);
  assert.notEqual(run('approve', x.id, '--commit', x.evidence.sha).status, 0);
  cli('approve', x.id, '--commit', again.evidence.sha);
  assert.equal(cli('land', x.id).state, 'delivered');
  assert.equal(git('show', 'relais/demo/integration:new.txt'), 'Un changement de la base');
});
test('La recette réellement vérifiée reste liée au commit et à sa destination', (t) => {
  const { cli, run, git } = fixture(t, 'normal', false);
  const x = cli('quick', 'Réponse', '--scope', 'answer.cjs');
  cli('approve', x.id, '--commit', x.evidence.sha);
  cli('init', '--project', 'demo', '--check', 'false');
  assert.match(run('land', x.id).stderr, /Recette/);
  assert.equal(git('branch', '--list', 'relais/demo/integration'), '');
  assert.match(run('recheck', x.id).stderr, /Preuve rouge/);
  assert.equal(cli('show', x.id).ticket.state, 'paused');
});
for (const delivery of ['github', 'gitlab'])
  test(
    delivery +
      ' · publication après accord, échec de pipeline, nouveau contrôle et fusion sur le bon SHA',
    (t) => {
      const { cwd, cli, run, git, env } = fixture(t);
      const remote = join(cwd, '..', 'origin.git'),
        file = join(cwd, '..', 'request.json'),
        binDir = join(cwd, '..', 'cli');
      mkdirSync(binDir);
      symlinkSync(
        resolve('tests/fixtures/forge.mjs'),
        join(binDir, delivery === 'github' ? 'gh' : 'glab'),
      );
      env.PATH = binDir + ':' + env.PATH;
      env.RELAIS_FORGE_FILE = file;
      git('init', '--bare', '-q', remote);
      git('remote', 'add', 'origin', remote);
      cli('init', '--project', 'demo', '--delivery', delivery);
      const item = cli('quick', 'La réponse', '--scope', 'answer.cjs', '--risk', 'high');
      const id = item.id;
      assert.equal(item.state, 'waiting');
      const ready = cli('approve', id, '--start');
      assert.equal(ready.point.kind, 'delivery');
      assert.equal(git('ls-remote', 'origin'), '');
      assert.ok(!existsSync(file));
      cli('approve', id, '--commit', ready.evidence.sha);
      const live = cli('land', id);
      assert.equal(live.point.kind, 'forge');
      assert.equal(cli('sync', id).state, 'open');
      const meta = JSON.parse(readFileSync(file, 'utf8'));
      assert.ok(meta.draft);
      assert.equal(meta.base, 'main');
      assert.notEqual(run('sync', id, '--retry').status, 0);
      writeFileSync(file, JSON.stringify({ ...meta, status: 'red' }));
      const failed = cli('sync', id, '--retry', '--reason', 'Revoir la note');
      assert.equal(failed.state, 'paused');
      assert.equal(failed.evidence, undefined);
      const manual = cli('go', id, '--manual');
      writeFileSync(join(manual.worktree, 'answer.cjs'), 'module.exports = 42 // corrigé\n');
      assert.equal(cli('finish', id, 'Corrigé').state, 'review');
      const approval = cli('review', id);
      assert.equal(approval.point.kind, 'delivery');
      assert.notEqual(approval.evidence.sha, ready.evidence.sha);
      cli('approve', id, '--commit', approval.evidence.sha);
      cli('land', id);
      assert.ok(git('ls-remote', 'origin').includes(approval.evidence.sha));
      writeFileSync(file, JSON.stringify({ ...meta, status: 'merged', sha: ready.evidence.sha }));
      assert.match(run('sync', id).stderr, /modifiée/);
      writeFileSync(file, JSON.stringify({ ...meta, status: 'merged' }));
      const done = cli('sync', id);
      assert.equal(done.state, 'delivered');
      assert.equal(done.delivery, meta.url);
      assert.equal(git('status', '--porcelain'), '');
    },
  );
test('Simulation sans appel, sans ticket et sans worktree · les conventions trop longues écartent la correction express', (t) => {
  const { cwd, git, cli, run } = fixture(t);
  const preview = () =>
    cli('quick', 'La réponse', '--scope', 'answer.cjs', '--dry-run', '--budget', '0.5');
  assert.match(preview().mode, /une requête/);
  assert.equal(preview().budgetRemaining, 0.5);
  assert.equal(cli('status', '--all').total, 0);
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
  writeFileSync(join(cwd, 'AGENTS.md'), 'Conventions de ce projet\n'.repeat(360));
  git('add', 'AGENTS.md');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-qm', 'Conventions');
  assert.match(preview().mode, /outils/);
  const open = cli('quick', 'La réponse', '--scope', 'answer.cjs', '--no-run');
  assert.ok(cli('go', open.id, '--dry-run').simulation);
  assert.equal(cli('show', open.id).ticket.state, 'open');
  assert.match(run('go', open.id, '--no-run').stderr, /--no-run/);
  assert.match(run('bench', '--real', '--budget', '1', '--dry-run').stderr, /Simulation/);
  assert.equal(cli('go', open.id).state, 'delivered');
  assert.deepEqual(
    cli('runs', open.id).map((r) => r.role),
    ['worker'],
  );
});
test('La file ne prend que les tickets lancés, dans l’ordre, et s’arrête au budget commun', (t) => {
  const { cli, git, draft } = fixture(t, 'queue');
  const unrelated = draft('--priority', '1');
  let prior;
  const expected = [];
  for (let n = 1; n <= 3; n++) {
    const current = draft('--scope', 'note' + n + '.txt', ...(prior ? ['--depends', prior] : []));
    cli('launch', current.id);
    expected.push(current.id);
    prior = current.id;
  }
  const first = cli('queue', '--budget', '0.04');
  assert.deepEqual(
    first.tickets.map((x) => x.id),
    expected.slice(0, 2),
  );
  assert.equal(first.spent, 0.04);
  const second = cli('queue', '--budget', '0.04');
  assert.deepEqual(
    second.tickets.map((x) => x.id),
    expected.slice(2),
  );
  assert.equal(cli('show', unrelated.id).ticket.state, 'open');
  assert.equal(cli('queue', '--budget', '0.5').total, 0);
  for (let n = 1; n <= 3; n++)
    assert.equal(git('show', 'relais/demo/integration:note' + n + '.txt'), 'OK');
});
test('Une option incompatible ne provoque aucun appel ni création de ticket', (t) => {
  const { run, cli } = fixture(t);
  for (const args of [
    ['review', 'R-1234567890', '--manual'],
    ['consult', 'R-1234567890', '--manual'],
    ['quick', 'test', '--scope', 'answer.cjs', '--manual', '--background'],
    ['queue', '--dry-run', '--budget', '1'],
    ['bench', '--manual', '--real', '--budget', '1'],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /commande de lancement compatible|Simulation indisponible/);
  }
  assert.equal(cli('status', '--all').total, 0);
});
test('La recette se valide sur la base propre sans ticket, sans modèle et sans toucher au checkout', (t) => {
  const { git, cwd, cli, run } = fixture(t);
  const before = git('worktree', 'list', '--porcelain');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 42\n');
  const red = run('verify');
  assert.equal(red.status, 1);
  assert.match(red.stderr, /recette sur la base/);
  assert.equal(git('worktree', 'list', '--porcelain'), before);
  cli(
    'init',
    '--project',
    'demo',
    '--check',
    'node --check answer.cjs',
    '--regression',
    'node --check answer.cjs',
  );
  const green = cli('verify');
  assert.equal(green.modelRequests, 0);
  assert.equal(green.controls.length, 1);
  assert.equal(green.base, git('rev-parse', 'main'));
  assert.equal(git('worktree', 'list', '--porcelain'), before);
  assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'module.exports = 42\n');
  assert.equal(cli('status', '--all').total, 0);
});
test('Une découverte reste séparée et ne produit un brouillon unique que sur demande', (t) => {
  const { cli, run, draft } = fixture(t, 'finding');
  const t1 = draft();
  const done = cli('go', t1.id);
  assert.equal(done.state, 'delivered');
  assert.equal(done.findings.length, 1);
  assert.equal(cli('status', '--all').total, 1);
  assert.equal(cli('status', '--findings').tickets[0].id, t1.id);
  const args = ['follow', t1.id, '1', '--scope', 'src', '--criteria', 'Afficher la date'];
  const next = cli(...args);
  assert.equal(next.state, 'open');
  assert.equal(next.started, false);
  assert.equal(next.usage.requests, 0);
  assert.equal(next.title, done.findings[0]);
  assert.deepEqual(next.depends, [t1.id]);
  assert.equal(cli('show', t1.id).followups['1'], next.id);
  assert.equal(run(...args).status, 1);
  assert.equal(cli('status', '--all').total, 2);
  assert.equal(cli('status', '--ready').total, 0);
});
test('La conversation du dossier parent reçoit une seule mise à jour du bon sujet au prochain message', (t) => {
  const { cli, env, cwd } = fixture(t);
  const parent = resolve(cwd, '..');
  const launch = (topic) => spawnSync(bin, ['--name', topic], { cwd: parent, env, encoding: 'utf8' });
  assert.equal(launch('catalogue').status, 0);
  assert.equal(launch('indépendant').status, 0);
  const result = cli('quick', 'Choisir 42', '--scope', 'answer.cjs', '--topic', 'catalogue');
  const prompt = (topic, direct = false) =>
    spawnSync(bin, ['__hook', 'prompt'], {
      cwd: parent,
      env: { ...env, RELAIS_TOPIC: topic, RELAIS_CWD: parent, RELAIS_DIRECT: direct ? '1' : '0' },
      input: '{"session_id":"trial","prompt":"point rapide"}',
      encoding: 'utf8',
    }).stdout;
  assert.equal(prompt('indépendant'), '');
  assert.equal(prompt('catalogue', true), '');
  const first = prompt('catalogue');
  assert.ok(first.includes(result.id));
  assert.match(first, /Livré/);
  assert.equal(prompt('catalogue'), '');
});
test('Sujets locaux · note, historique et reprise choisie sans mélange de conversations', (t) => {
  const { run, cli, env, cwd } = fixture(t);
  const topic = 'Échéances';
  const note = 'Conserver la date UTC et valider le calendrier.';
  assert.deepEqual(cli('topics'), []);
  assert.match(run('-c', '--name', topic).stderr, /Aucune session/);
  assert.equal(cli('topics', topic, '--save', note).note, note);
  assert.equal(cli('topics')[0].hasNote, true);
  const series = JSON.parse(run('--name', topic, '--fresh').stdout);
  assert.ok(series.args.some((a) => a.includes(note)));
  const first = cli('topics', topic).latest;
  assert.match(run('--name', topic, '-c').stderr, /indisponible/);
  const conf = join(env.CLAUDE_CONFIG_DIR, 'projects', 'example');
  mkdirSync(conf, { recursive: true });
  writeFileSync(join(conf, first + '.jsonl'), '');
  const preview = JSON.parse(run('--name', topic, '-c', '--dry-run').stdout);
  assert.equal(preview.needsChoice, true);
  assert.equal(preview.hasNote, true);
  assert.equal(run('--name', topic, '--fresh').status, 0);
  assert.equal(cli('topics', topic).sessions.length, 2);
  assert.notEqual(cli('topics', topic).latest, first);
  const other = run('--name', 'Autre', '--from-session', first);
  assert.notEqual(other.status, 0);
  const chosen = JSON.parse(run('--name', topic, '--from-session', first).stdout).args;
  assert.equal(chosen[chosen.indexOf('--resume') + 1], first);
  assert.ok(!chosen.includes('--from-session'));
  assert.equal(cli('topics', topic).latest, first);
  const missing = spawnSync(bin, ['--name', topic, '--fresh'], {
    cwd,
    env: { ...env, RELAIS_CLAUDE: join(cwd, 'missing-claude') },
    encoding: 'utf8',
  });
  assert.notEqual(missing.status, 0);
  assert.equal(cli('topics', topic).latest, first);
  assert.equal(cli('topics', topic).sessions.length, 2);
  const elsewhere = spawnSync(bin, ['topics', '--json'], {
    cwd: resolve(cwd, '..'),
    env,
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(elsewhere.stdout), []);
  const text = spawnSync(bin, ['topics', topic, '--stdin', '--json'], {
    cwd,
    env,
    input: 'Décision révisée',
    encoding: 'utf8',
  });
  assert.equal(JSON.parse(text.stdout).note, 'Décision révisée');
  assert.notEqual(run('topics', topic, '--save', 'ligne\n'.repeat(61)).status, 0);
});
for (const kind of ['binary', 'pages'])
  test('Relecture complète liée au SHA lorsque le diff ne passe pas intégralement · ' + kind, (t) => {
    const { cli, run } = fixture(t);
    const { worktree, id } = cli('quick', 'Valeur', '--scope', 'answer.cjs', '--manual');
    writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 42\n');
    writeFileSync(
      join(worktree, 'unexpected'),
      kind === 'binary' ? Buffer.from([0, 2, 3]) : 'ligne\n'.repeat(10000),
    );
    assert.equal(cli('finish', id, 'Valeur modifiée').state, 'review');
    const pending = cli('review', id);
    assert.equal(pending.state, 'review');
    assert.equal(pending.point.kind, 'return');
    assert.match(pending.point.text, kind === 'binary' ? /binaires/ : /morceaux/);
    assert.equal(pending.evidence.review, undefined);
    assert.equal(cli('inbox').tickets[0].id, id);
    assert.notEqual(run('review', id).status, 0);
    assert.notEqual(
      run('review', id, '--manual', '--commit', 'a'.repeat(40), '--summary', 'Relu').status,
      0,
    );
    assert.notEqual(run('approve', id, '--commit', pending.evidence.sha).status, 0);
    if (kind === 'binary') {
      const refused = cli(
        'review',
        id,
        '--manual',
        '--commit',
        pending.evidence.sha,
        '--reason',
        'Fichier inutile',
      );
      assert.equal(refused.state, 'paused');
      assert.equal(refused.reviews, 1);
    } else {
      const accepted = cli(
        'review',
        id,
        '--manual',
        '--commit',
        pending.evidence.sha,
        '--summary',
        'Diff et ajouts relus',
      );
      assert.equal(accepted.state, 'approval');
      assert.equal(accepted.point.kind, 'delivery');
      assert.match(accepted.evidence.review, /humaine/);
      assert.equal(accepted.evidence.approval, undefined);
    }
    assert.equal(cli('runs', id).length, kind === 'binary' ? 0 : 1);
  });
