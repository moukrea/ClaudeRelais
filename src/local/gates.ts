import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  realpathSync,
  statSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  lstatSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { ensure } from '../core/foundation.js';
import { type Ticket } from '../core/types.js';
import { dir, root, type Recipe } from './config.js';
import {
  assertClean,
  changes,
  at,
  currentBase,
  dirty,
  git,
  isTest,
  saveWork,
  snapshot,
  stage,
  type Work,
} from './git.js';

type Result = { ok: boolean; exit: number | null; tail: string; ms: number };
type Tree = Pick<Work, 'path' | 'repo' | 'id'>;
// Only explicitly selected, ignored packages from the corresponding checkout
// may be mounted. Never share credentials, the personal package cache or Git.
export function dependencyMounts(w: Tree, r: Recipe) {
  const args: string[] = [];
  for (const name of r.deps) {
    ensure(
      r.sandbox === 'linux' && (name === 'node_modules' || name === 'vendor'),
      400,
      'Montage de dépendances non autorisé',
    );
    const source = join(w.repo, name),
      target = join(w.path, name);
    const dest = lstatSync(target, { throwIfNoEntry: false });
    ensure(
      !dest || (dest.isDirectory() && !readdirSync(target).length),
      409,
      'Le répertoire du worktree doit être absent ou vide pour monter ' + name,
    );
    ensure(
      lstatSync(source, { throwIfNoEntry: false })?.isDirectory() &&
        realpathSync(source) === source &&
        git(w.repo, [
          'ls-files',
          '--others',
          '--ignored',
          '--exclude-standard',
          '--directory',
          '--',
          name + '/',
        ]) ===
          name + '/',
      409,
      'Installer les dépendances dans un dossier ignoré et sans lien symbolique · ' + name,
    );
    const [manifest, ...locks] =
      name === 'node_modules'
        ? ([
            'package.json',
            'package-lock.json',
            'npm-shrinkwrap.json',
            'pnpm-lock.yaml',
            'yarn.lock',
            'bun.lock',
            'bun.lockb',
          ] as const)
        : (['composer.json', 'composer.lock'] as const);
    const present = (f: string) => existsSync(join(w.repo, f)) || existsSync(join(w.path, f));
    const selected = locks.filter(present);
    ensure(selected.length, 409, 'Un fichier de verrouillage est requis pour ' + name);
    for (const f of [manifest, ...selected]) {
      const a = join(w.repo, f),
        b = join(w.path, f);
      ensure(
        lstatSync(a, { throwIfNoEntry: false })?.isFile() &&
          lstatSync(b, { throwIfNoEntry: false })?.isFile() &&
          git(w.path, ['ls-files', '--error-unmatch', '--', f], true) === f &&
          readFileSync(a).equals(readFileSync(b)),
        409,
        'Dépendances incompatibles avec la preuve · vérifier ' + f,
      );
    }
    args.push('--ro-bind', source, '/work/' + name);
  }
  return args;
}
function confined(path: string, command: string, deps: string[]) {
  const args = [
    '--die-with-parent',
    '--unshare-all',
    '--new-session',
    '--clearenv',
    '--tmpfs',
    '/tmp',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--dir',
    '/etc',
  ];
  const bins: string[] = [];
  for (const folder of [
    '/usr',
    '/bin',
    '/lib',
    '/lib64',
    '/sbin',
    '/etc/ld.so.cache',
    '/etc/alternatives',
    '/home/linuxbrew/.linuxbrew',
    '/opt/homebrew',
  ]) {
    if (!existsSync(folder)) continue;
    if (realpathSync(folder) !== folder) args.push('--symlink', realpathSync(folder), folder);
    else args.push('--ro-bind', folder, folder);
  }
  const nodeDir = dirname(process.execPath);
  if (
    !nodeDir.startsWith('/usr/') &&
    !nodeDir.startsWith('/home/linuxbrew/.linuxbrew/') &&
    !nodeDir.startsWith('/opt/homebrew/')
  ) {
    args.push('--ro-bind', process.execPath, '/opt/relais/node');
    const npm = join(nodeDir, '../lib/node_modules/npm');
    if (existsSync(join(npm, 'bin/npm-cli.js'))) {
      args.push(
        '--ro-bind',
        realpathSync(npm),
        '/opt/npm',
        '--symlink',
        '/opt/npm/bin/npm-cli.js',
        '/opt/relais/npm',
      );
      if (existsSync(join(npm, 'bin/npx-cli.js')))
        args.push('--symlink', '/opt/npm/bin/npx-cli.js', '/opt/relais/npx');
    }
    bins.push('/opt/relais');
  }
  bins.push(nodeDir, '/home/linuxbrew/.linuxbrew/bin', '/usr/local/bin', '/usr/bin', '/bin');
  args.push(
    '--bind',
    path,
    '/work',
    '--chdir',
    '/work',
    '--setenv',
    'HOME',
    '/tmp',
    '--setenv',
    'PATH',
    bins.join(':'),
    '--setenv',
    'CI',
    'true',
    '--setenv',
    'LANG',
    'C.UTF-8',
  );
  if (existsSync(join(path, '.git')) && statSync(join(path, '.git')).isFile())
    args.push('--ro-bind', '/dev/null', '/work/.git');
  args.push(...deps, '/bin/sh', '-eu', '-c', command);
  return args;
}
export function sandboxAvailable() {
  if (process.platform !== 'linux') return false;
  return (
    spawnSync(
      'bwrap',
      ['--die-with-parent', '--unshare-all', '--ro-bind', '/', '/', '/bin/sh', '-c', 'true'],
      { timeout: 5000, stdio: 'ignore' },
    ).status === 0
  );
}
export async function execute(
  w: Tree,
  r: Recipe,
  command: string,
  name: string,
  signal?: AbortSignal,
): Promise<Result> {
  ensure(command.trim(), 400, 'Commande de preuve absente de la recette');
  const sandbox = r.sandbox === 'linux';
  ensure(
    !sandbox || sandboxAvailable(),
    409,
    'bubblewrap indisponible. Installer bwrap et autoriser les espaces de noms Linux.',
  );
  const started = Date.now(),
    cwd = w.path;
  const output = await new Promise<Result>((resolve, reject) => {
    const p = spawn(
      sandbox ? 'bwrap' : '/bin/sh',
      sandbox ? confined(cwd, command, dependencyMounts(w, r)) : ['-eu', '-c', command],
      {
        cwd,
        env: {
          PATH: process.env.PATH,
          HOME: sandbox ? '/tmp' : process.env.HOME,
          CI: 'true',
          LANG: 'C.UTF-8',
        },
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let tail = '',
      expired = false;
    const stop = () => {
      expired = true;
      try {
        if (p.pid) process.kill(-p.pid, 'SIGKILL');
      } catch {
        /* Already finished. */
      }
    };
    const timer = setTimeout(stop, r.timeoutSeconds * 1000);
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    for (const s of [p.stdout, p.stderr]) s.on('data', (x) => (tail = (tail + String(x)).slice(-64000)));
    p.on('error', reject);
    p.on('close', (exit) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      if (expired) return reject(new Error('Vérification interrompue ou délai expiré'));
      resolve({ ok: exit === 0, exit, tail, ms: Date.now() - started });
    });
  });
  const logs = dir(join(root(), 'jobs', w.id, 'logs'));
  writeFileSync(join(logs, started + '-' + name + '.log'), output.tail, { mode: 0o600 });
  const msg = output.tail.trim().slice(-1600);
  ensure(
    !/^bwrap:/m.test(output.tail) && ![126, 127].includes(output.exit ?? 0) && output.exit !== null,
    409,
    'Commande de preuve indisponible · ' + msg,
  );
  return { ...output, tail: msg };
}
// Exercise the user's recipe on an independent, clean checkout. This has no
// ticket, so no successful result can be used as evidence for a later change.
export async function verifyRecipe(project: string, r: Recipe) {
  ensure(
    r.check || r.regression,
    400,
    'Aucune commande de contrôle. Préciser --check ou --regression avec init.',
  );
  const live = currentBase(project, r);
  const id = 'verify-' + randomUUID(),
    path = join(dir(join(root(), 'verify')), id);
  const logs = join(root(), 'jobs', id, 'logs');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const controls: { name: string; ms: number }[] = [];
  git(live.repo, ['worktree', 'add', '--detach', path, live.start]);
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    const tested = new Set<string>();
    for (const name of ['prepare', 'check', 'regression'] as const) {
      if (!r[name] || tested.has(r[name])) continue;
      if (name !== 'prepare') tested.add(r[name]);
      const result = await execute({ id, path, repo: live.repo }, r, r[name], name, controller.signal);
      ensure(
        result.ok,
        409,
        'Échec de la recette sur la base · ' + name + ' · journaux dans ' + logs + '\n' + result.tail,
      );
      ensure(
        at(path) === live.start && !dirty(path),
        409,
        'La recette a modifié la copie de contrôle · ' + name,
      );
      controls.push({ name, ms: result.ms });
    }
    return {
      project,
      base: live.start,
      controls,
      logs,
      dependencies: r.deps,
      sandbox: r.sandbox,
      modelRequests: 0,
    };
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    git(live.repo, ['worktree', 'remove', '--force', path]);
  }
}
export async function setup(w: Work, r: Recipe, signal?: AbortSignal) {
  dependencyMounts(w, r);
  if (r.prepare && !w.prepared) {
    const res = await execute(w, r, r.prepare, 'prepare', signal);
    ensure(res.ok, 409, 'Préparation en échec · ' + res.tail);
    ensure(!dirty(w.path), 409, 'La préparation a modifié des fichiers versionnés.');
    w.prepared = true;
    saveWork(w);
  }
}
export function assertFrozen(w: Work) {
  if (!w.red) return;
  const files = git(w.path, ['diff', '--name-only', '-z', w.red.sha, '--', ...w.red.files]);
  ensure(!files, 409, 'Un test gelé a été modifié. Revenir au test initial ou réviser le ticket.');
}
export async function recordRed(w: Work, t: Ticket, r: Recipe, signal?: AbortSignal) {
  ensure(t.proof === 'tests' && !w.red, 409, 'Étape rouge absente ou déjà effectuée');
  ensure(r.check, 409, 'Définir check pour exécuter le test');
  const files = stage(w.path);
  ensure(
    files.length && files.every((f) => isTest(f, r)),
    409,
    'Seuls des tests modifiés sont acceptés à cette étape',
  );
  ensure(
    changes(w.path, w.base).every((f) => isTest(f, r)),
    409,
    'Le code doit rester identique à la base avant le rouge',
  );
  const tree = git(w.path, ['write-tree']);
  const res = await execute(w, r, r.check, 'red', signal);
  ensure(!res.ok, 409, 'Test déjà vert. Rendre le défaut observable avant de modifier le code.');
  stage(w.path);
  ensure(git(w.path, ['write-tree']) === tree, 409, 'Preuve modifiée pendant le test');
  const sha = snapshot(w, 'Test rouge');
  w.red = { sha, files, command: r.check };
  saveWork(w);
  return 'Test rouge constaté sur ' + sha.slice(0, 12) + ' · ' + res.tail.slice(-600);
}
export async function check(w: Work, t: Ticket, r: Recipe, full: boolean, signal?: AbortSignal) {
  if (t.proof === 'tests')
    ensure(w.red && w.red.command === r.check, 409, 'Passer par red avant l’implémentation');
  const commands = new Map<string, string>();
  if (r.check) commands.set(r.check, 'check');
  if (r.regression && (full || !r.check || t.proof === 'regression'))
    commands.set(r.regression, 'regression');
  ensure(commands.size, 409, 'Définir une preuve locale dans la recette');
  ensure((w.checks ?? 0) < 8, 409, 'Huit vérifications rouges. Intervention requise.');
  assertFrozen(w);
  const sha = snapshot(w, 'Travail à vérifier');
  ensure(changes(w.path, w.base).length, 409, 'Aucun changement à vérifier');
  delete w.last;
  saveWork(w);
  const gates: string[] = [],
    failures: string[] = [];
  for (const [command, name] of commands) {
    const result = await execute(w, r, command, name, signal);
    assertClean(w, sha);
    if (!result.ok) failures.push(name + ' (' + result.exit + ') · ' + result.tail);
    else gates.push(name);
  }
  assertFrozen(w);
  if (failures.length) {
    w.checks = (w.checks ?? 0) + 1;
    saveWork(w);
    throw new Error('Preuve rouge (' + w.checks + '/8) · ' + failures.join('\n').slice(-2600));
  }
  w.checks = 0;
  w.last = { sha, gates };
  saveWork(w);
  return w.last;
}
