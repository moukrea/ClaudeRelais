import { ui } from './i18n.js';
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
import { joint, type Ticket } from '../core/types.js';
import { snapshots, hasJointCheck } from './peers.js';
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
      ui('Dependency mount denied'),
    );
    const source = join(w.repo, name),
      target = join(w.path, name);
    const dest = lstatSync(target, { throwIfNoEntry: false });
    ensure(
      !dest || (dest.isDirectory() && !readdirSync(target).length),
      409,
      ui('The worktree directory must be empty or absent to mount ') + name,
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
      ui('Install dependencies in an ignored directory without symlinks · ') + name,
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
    ensure(selected.length, 409, ui('A lock file is required for ') + name);
    for (const f of [manifest, ...selected]) {
      const a = join(w.repo, f),
        b = join(w.path, f);
      ensure(
        lstatSync(a, { throwIfNoEntry: false })?.isFile() &&
          lstatSync(b, { throwIfNoEntry: false })?.isFile() &&
          git(w.path, ['ls-files', '--error-unmatch', '--', f], true) === f &&
          readFileSync(a).equals(readFileSync(b)),
        409,
        ui('Dependencies do not match the check · verify ') + f,
      );
    }
    args.push('--ro-bind', source, '/work/' + name);
  }
  return args;
}
function confined(path: string, command: string, deps: string[], peers?: string) {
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
  if (peers) args.push('--ro-bind', peers, '/relais', '--setenv', 'RELAIS_PROJECTS', '/relais');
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
  peers?: string,
): Promise<Result> {
  ensure(command.trim(), 400, ui('Check command missing from project settings'));
  const sandbox = r.sandbox === 'linux';
  ensure(
    !sandbox || sandboxAvailable(),
    409,
    ui('Bubblewrap unavailable. Install bwrap and enable Linux user namespaces.'),
  );
  const started = Date.now(),
    cwd = w.path;
  const output = await new Promise<Result>((resolve, reject) => {
    const p = spawn(
      sandbox ? 'bwrap' : '/bin/sh',
      sandbox ? confined(cwd, command, dependencyMounts(w, r), peers) : ['-eu', '-c', command],
      {
        cwd,
        env: {
          PATH: process.env.PATH,
          HOME: sandbox ? '/tmp' : process.env.HOME,
          CI: 'true',
          LANG: 'C.UTF-8',
          ...(peers && !sandbox ? { RELAIS_PROJECTS: peers } : {}),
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
      if (expired) return reject(new Error(ui('Check interrupted or timed out')));
      resolve({ ok: exit === 0, exit, tail, ms: Date.now() - started });
    });
  });
  const logs = dir(join(root(), 'jobs', w.id, 'logs'));
  writeFileSync(join(logs, started + '-' + name + '.log'), output.tail, { mode: 0o600 });
  const msg = peers
    ? ui('Inspect the joint check log on this device.')
    : output.tail.trim().slice(-1600);
  ensure(
    !/^bwrap:/m.test(output.tail) && ![126, 127].includes(output.exit ?? 0) && output.exit !== null,
    409,
    ui('Check command unavailable · ') + msg,
  );
  return { ...output, tail: msg };
}
// Exercise the user's recipe on an independent, clean checkout. This has no
// ticket, so no successful result can be used as evidence for a later change.
export async function verifyRecipe(project: string, r: Recipe) {
  ensure(r.check || r.regression, 400, ui('No check command. Use init with --check or --regression.'));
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
        ui('Base checks failed · ') + name + ui(' · logs in ') + logs + '\n' + result.tail,
      );
      ensure(
        at(path) === live.start && !dirty(path),
        409,
        ui('Project commands modified the verification checkout · ') + name,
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
    ensure(res.ok, 409, ui('Preparation failed · ') + res.tail);
    ensure(!dirty(w.path), 409, ui('Preparation modified tracked files.'));
    w.prepared = true;
    saveWork(w);
  }
}
export function assertFrozen(w: Work) {
  if (!w.red) return;
  const files = git(w.path, ['diff', '--name-only', '-z', w.red.sha, '--', ...w.red.files]);
  ensure(!files, 409, ui('A frozen test changed. Restore it or revise the ticket.'));
}
export async function recordRed(w: Work, t: Ticket, r: Recipe, signal?: AbortSignal) {
  ensure(t.proof === 'tests' && !w.red, 409, ui('Failing test step missing or already done'));
  ensure(r.check, 409, ui('Set check to run the test'));
  const files = stage(w.path);
  ensure(
    files.length && files.every((f) => isTest(f, r)),
    409,
    ui('Only test changes are allowed at this step'),
  );
  ensure(
    changes(w.path, w.base).every((f) => isTest(f, r)),
    409,
    ui('Keep the code identical to the base until the test fails'),
  );
  const tree = git(w.path, ['write-tree']);
  const res = await execute(w, r, r.check, 'red', signal);
  ensure(!res.ok, 409, ui('Test already passes. Demonstrate the bug before changing code.'));
  stage(w.path);
  ensure(git(w.path, ['write-tree']) === tree, 409, ui('Evidence changed while running tests'));
  const sha = snapshot(w, 'Failing test');
  w.red = { sha, files, command: r.check };
  saveWork(w);
  return ui('Confirmed failing test at ') + sha.slice(0, 12) + ' · ' + res.tail.slice(-600);
}
export async function check(w: Work, t: Ticket, r: Recipe, full: boolean, signal?: AbortSignal) {
  const peers = joint(t) ? w.peers : undefined;
  if (joint(t))
    ensure(
      peers?.length === t.workspacePlan!.size - 1 && hasJointCheck(r.regression),
      409,
      ui('The joint regression must use RELAIS_PROJECTS.'),
    );
  if (t.proof === 'tests')
    ensure(w.red && w.red.command === r.check, 409, ui('Use red before implementing the fix'));
  const commands = new Map<string, string>();
  if (r.check) commands.set(r.check, 'check');
  if (r.regression && (full || !r.check || t.proof === 'regression'))
    commands.set(r.regression, 'regression');
  ensure(commands.size, 409, ui('Configure local checks for this project'));
  ensure((w.checks ?? 0) < 8, 409, ui('Eight failed checks. Intervention required.'));
  assertFrozen(w);
  const sha = snapshot(w, 'Work to verify');
  ensure(changes(w.path, w.base).length, 409, ui('No changes to verify'));
  delete w.last;
  saveWork(w);
  const gates: string[] = [],
    failures: string[] = [];
  for (const [command, name] of commands) {
    const result =
      peers && name === 'regression'
        ? await snapshots(peers, (path) => execute(w, r, command, name, signal, path))
        : await execute(w, r, command, name, signal);
    assertClean(w, sha);
    if (!result.ok) failures.push(name + ' (' + result.exit + ') · ' + result.tail);
    else gates.push(name);
  }
  assertFrozen(w);
  if (failures.length) {
    w.checks = (w.checks ?? 0) + 1;
    saveWork(w);
    throw new Error(ui('Failed check (') + w.checks + '/8) · ' + failures.join('\n').slice(-2600));
  }
  w.checks = 0;
  w.last = { sha, gates, ...(peers ? { peers } : {}) };
  saveWork(w);
  return w.last;
}
