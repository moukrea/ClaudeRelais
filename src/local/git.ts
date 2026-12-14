import { ui } from './i18n.js';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ensure, slug, ticketId } from '../core/foundation.js';
import { highRiskPath, inScope, intermediate, finale, type Ticket, type Peer } from '../core/types.js';
import { dir, projectPath, read, root, write, type Recipe } from './config.js';

export function git(cwd: string, args: string[], allow = false, max = 8 * 1024 * 1024) {
  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_LITERAL_PATHSPECS: '1',
  } as NodeJS.ProcessEnv;
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_NAMESPACE',
    'GIT_QUARANTINE_PATH',
    'GIT_GLOB_PATHSPECS',
    'GIT_NOGLOB_PATHSPECS',
    'GIT_ICASE_PATHSPECS',
  ])
    delete env[name];
  const r = spawnSync(
    'git',
    [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.quotePath=false',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: max,
      env,
    },
  );
  if (r.error) throw r.error;
  if (r.status !== 0 && !allow)
    throw new Error(
      'Git ' + args[0] + ' · ' + (r.stderr || r.stdout || ui('operation denied')).trim().slice(-800),
    );
  return r.status === 0 ? r.stdout.replace(/\n$/, '') : '';
}
export function repo(path = process.cwd()) {
  const r = git(path, ['rev-parse', '--show-toplevel'], true);
  return r ? realpathSync(r) : undefined;
}
export function ref(cwd: string, name: string) {
  return git(cwd, ['rev-parse', '--verify', '--end-of-options', name + '^{commit}'], true);
}
export function ancestor(cwd: string, older: string, newer: string) {
  const common = git(cwd, ['merge-base', older, newer], true);
  return common !== '' && common === older;
}
export const dirty = (cwd: string) =>
  git(cwd, ['status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none']) !== '';
export const at = (path: string, rev = 'HEAD') => {
  const s = ref(path, rev);
  ensure(s, 409, ui('Commit not found. Check the branch ') + rev);
  return s;
};
export const secretFile = (f: string) =>
  /(^|\/)(\.env($|\.(?!example$|sample$))|\.npmrc$|\.netrc$|\.ssh\/|\.aws\/|\.gnupg\/|\.dev\.vars|credentials?\.json$|id_(rsa|ed25519)|[^/]+\.(key|pem|pfx|p12)$)/i.test(
    f,
  );
export const changes = (cwd: string, base: string) =>
  git(cwd, ['diff', '--no-renames', '--name-only', '-z', base, 'HEAD', '--'])
    .split('\0')
    .filter(Boolean);
export function sensitive(r: Recipe, files: string[]) {
  return files.some((f) => highRiskPath(f) || inScope(f, r.sensitive));
}
export function isTest(path: string, r: Pick<Recipe, 'tests'>) {
  return (
    inScope(path, r.tests) ||
    /(^|\/)(__tests__|tests?|spec)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+\.py$/.test(path)
  );
}
export function instructionPaths(scope: string[], tracked?: Set<string>) {
  const directories = new Set<string>(['.']);
  for (const spec of scope) {
    const file = spec.replace(/:\d+(-\d+)?$/, '').replace(/\/+$/, '');
    let dir = tracked && !tracked.has(file) ? file : dirname(file);
    while (dir && dir !== '.' && dirname(dir) !== dir) {
      directories.add(dir);
      dir = dirname(dir);
    }
  }
  return [...directories]
    .sort((a, b) => a.length - b.length)
    .flatMap((dir) => ['AGENTS.md', 'CLAUDE.md'].map((name) => join(dir, name)));
}
export type Work = {
  project: string;
  id: string;
  repo: string;
  path: string;
  branch: string;
  baseRef: string;
  base: string;
  target: string;
  targetSha: string;
  combinedBase?: string;
  bundle?: string;
  stageHead?: string;
  red?: { sha: string; files: string[]; command: string };
  peers?: Peer[];
  last?: { sha: string; gates: string[]; peers?: Peer[] };
  prepared?: boolean;
  session?: string;
  lastRequest?: number;
  peak?: number;
  plan?: string;
  planOK?: boolean;
  spec?: string;
  checks?: number;
};
export const workPath = (id: string) => join(root(), 'jobs', ticketId(id), 'work.json');
export function saveWork(w: Work) {
  write(workPath(w.id), w);
}
export const readWork = (id: string) => read<Work | undefined>(workPath(id), undefined);
export function checkedWork(t: Ticket) {
  const w = readWork(t.id);
  ensure(
    w && w.project === t.project && w.repo === projectPath(t.project),
    409,
    ui('Local work not found on this machine.'),
  );
  verifyLocation(w);
  return w;
}
function verifyLocation(w: Work) {
  const path = join(root(), 'trees', slug(w.project), ticketId(w.id));
  ensure(
    w.path === path && realpathSync(w.path) === path && repo(path) === path,
    409,
    ui('Unexpected worktree'),
  );
  const common = (p: string) =>
    realpathSync(git(p, ['rev-parse', '--path-format=absolute', '--git-common-dir']));
  ensure(
    common(w.path) === common(w.repo) && git(path, ['branch', '--show-current']) === w.branch,
    409,
    ui('Work branch changed'),
  );
}
export const integration = (id: string) => 'relais/' + slug(id) + '/integration';
function branchOf(repo: string, project: string, bundle: string) {
  // In-flight bundles from the French preview may already have a staging branch.
  const prefix = 'refs/heads/relais/' + slug(project) + '/';
  const suffix = ticketId(bundle);
  const previous = prefix + 'chantier/' + suffix;
  const current = prefix + 'bundle/' + suffix;
  return ref(repo, current) || !ref(repo, previous) ? current : previous;
}
export function currentBase(project: string, r: Recipe, t?: Ticket) {
  const directory = projectPath(project);
  ensure(repo(directory) === directory, 409, ui('Ticket delegation requires a Git repository'));
  const branch = r.base || git(directory, ['branch', '--show-current']);
  ensure(
    branch &&
      git(directory, ['check-ref-format', '--branch', branch], true) === branch &&
      !branch.startsWith('relais/'),
    409,
    ui('Set a regular base branch in project settings'),
  );
  const baseRef = 'refs/heads/' + branch,
    main = at(directory, baseRef);
  const normal = r.delivery === 'integration' ? 'refs/heads/' + integration(project) : baseRef;
  const stage = t?.bundle ? branchOf(directory, project, t.bundle) : undefined;
  const target = t && intermediate(t) ? stage! : normal;
  const targetSha = ref(directory, target);
  const stageHead = stage && ref(directory, stage);
  const initial = ref(directory, normal) || main;
  const start = stageHead || initial;
  return { repo: directory, baseRef, main, target, targetSha, start, stageHead, initial };
}
function scopeSignature(t: Ticket, r: Recipe, directory: string) {
  const destination =
    r.delivery === 'integration'
      ? null
      : git(directory, ['remote', 'get-url', '--push', 'origin'], true);
  ensure(destination !== '', 409, ui('Missing origin remote'));
  return createHash('sha256')
    .update(
      JSON.stringify([
        t.title,
        t.design,
        t.depends,
        ...(t.workspacePlan ? [t.workspacePlan] : []),
        ...(t.uses?.length ? [t.uses] : []),
        t.criteria,
        t.proof,
        t.scope,
        ...(t.keepTests ? ['read-only-tests'] : []),
        r.check,
        r.regression,
        r.sensitive,
        r.tests,
        r.prepare,
        r.sandbox,
        r.autoLand,
        r.base,
        r.delivery,
        destination,
        ...(r.deps.length ? [r.deps] : []),
      ]),
    )
    .digest('hex');
}
export function assertRecipe(w: Work, t: Ticket, r: Recipe) {
  ensure(
    w.spec === scopeSignature(t, r, w.repo),
    409,
    ui('Project commands, destination or criteria changed. Resume and verify the ticket.'),
  );
  const live = currentBase(t.project, r, t);
  ensure(live.target === w.target && live.baseRef === w.baseRef, 409, ui('Delivery target changed'));
}
export function prepareTree(t: Ticket, r: Recipe) {
  const s = currentBase(t.project, r, t);
  if (t.bundle) ensure(t.step === 1 ? !s.stageHead : s.stageHead, 409, ui('Inconsistent bundle branch'));
  let w = readWork(t.id);
  const spec = scopeSignature(t, r, s.repo);
  if (w) {
    verifyLocation(w);
    ensure(
      w.repo === s.repo &&
        w.baseRef === s.baseRef &&
        w.target === s.target &&
        w.bundle === t.bundle &&
        w.stageHead === s.stageHead,
      409,
      ui('Delivery settings or project changed.'),
    );
    if (w.spec !== spec) {
      delete w.red;
      delete w.last;
      delete w.prepared;
      delete w.session;
      delete w.lastRequest;
      w.spec = spec;
      saveWork(w);
    }
  } else {
    const path = join(root(), 'trees', slug(t.project), ticketId(t.id)),
      branch = 'relais/' + t.project + '/' + t.id;
    ensure(
      !existsSync(path) && !ref(s.repo, 'refs/heads/' + branch),
      409,
      ui('Orphan branch or worktree. Inspect before resuming.'),
    );
    dir(dirname(path));
    const base = s.start;
    git(s.repo, ['worktree', 'add', '-b', branch, path, base]);
    w = {
      id: t.id,
      project: t.project,
      path,
      branch,
      base,
      baseRef: s.baseRef,
      repo: s.repo,
      target: s.target,
      targetSha: s.targetSha,
      spec,
      ...(t.bundle ? { bundle: t.bundle, stageHead: s.stageHead } : {}),
      ...(finale(t) ? { combinedBase: s.initial } : {}),
    };
    saveWork(w);
  }
  if (
    w.targetSha !== s.targetSha ||
    !ancestor(w.path, s.main, at(w.path)) ||
    (s.targetSha && !ancestor(w.path, s.targetSha, at(w.path)))
  ) {
    ensure(!dirty(w.path), 409, ui('Save your work before updating the base'));
    for (const candidate of [s.targetSha, s.main]) {
      if (!candidate || ancestor(w.path, candidate, at(w.path))) continue;
      git(w.path, [
        '-c',
        'user.name=Claude Relais',
        '-c',
        'user.email=relais@localhost',
        'merge',
        '--no-edit',
        '--no-gpg-sign',
        candidate,
      ]);
    }
    w.targetSha = s.targetSha;
    const newBase = s.targetSha && !ancestor(w.path, s.targetSha, s.main) ? s.targetSha : s.main;
    if (finale(t)) w.combinedBase = newBase;
    else w.base = newBase;
    delete w.last;
    saveWork(w);
  }
  return w;
}
export function stage(cwd: string) {
  const unsafe = git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter(Boolean)
    .filter((f) => secretFile(f));
  ensure(!unsafe.length, 409, ui('Potentially sensitive file. Remove it manually from the worktree.'));
  git(cwd, ['add', '-A', '--', '.']);
  const files = git(cwd, ['diff', '--no-renames', '--cached', '--name-only', '-z'])
    .split('\0')
    .filter(Boolean);
  ensure(
    files.every((f) => !secretFile(f) && !/[\x00-\x1f]/.test(f)),
    409,
    ui('Sensitive or non-printable file name in the diff'),
  );
  const modes = git(cwd, ['diff', '--cached', '--raw', '-z', '--no-renames']).split('\0');
  ensure(
    modes.every((s, k) => k % 2 || !/^:\d+ (120000|160000)/.test(s)),
    409,
    ui('Review symlinks and submodules manually'),
  );
  return files;
}
export function snapshot(w: Work, message: string) {
  verifyLocation(w);
  if (stage(w.path).length) {
    git(w.path, [
      '-c',
      'user.name=Claude Relais',
      '-c',
      'user.email=relais@localhost',
      'commit',
      '-m',
      w.id + ' · ' + message,
    ]);
  }
  ensure(!dirty(w.path), 409, ui('Local changes after saving'));
  return at(w.path);
}
export function assertClean(w: Work, sha: string) {
  verifyLocation(w);
  ensure(
    at(w.path) === sha && !dirty(w.path),
    409,
    ui('Contents changed since verification. Resume and verify again.'),
  );
}
export function assertBase(w: Work) {
  const live = at(w.repo, w.baseRef),
    target = ref(w.repo, w.target);
  ensure(
    target === w.targetSha && ancestor(w.repo, live, at(w.path)),
    409,
    ui('The base advanced. Resume to refresh the branch and checks.'),
  );
  if (w.bundle)
    ensure(
      ref(w.repo, branchOf(w.repo, w.project, w.bundle)) === (w.stageHead ?? ''),
      409,
      ui('Bundle branch changed'),
    );
}
export function integrate(w: Work, sha: string) {
  ensure(
    w.target === 'refs/heads/' + integration(w.project) ||
      (w.bundle && !w.combinedBase && w.target === branchOf(w.repo, w.project, w.bundle)),
    409,
    ui('Project settings forbid local delivery'),
  );
  assertClean(w, sha);
  if (ref(w.repo, w.target) === sha) return;
  assertBase(w);
  ensure(
    !git(w.repo, ['worktree', 'list', '--porcelain'])
      .split('\n')
      .includes('branch ' + w.target),
    409,
    ui('Integration branch checked out. Free it before delivery.'),
  );
  if (w.targetSha) ensure(ancestor(w.path, w.targetSha, sha), 409, ui('Divergent history'));
  git(w.repo, [
    'update-ref',
    '-m',
    'Claude Relais ' + w.id,
    w.target,
    sha,
    w.targetSha || '0'.repeat(sha.length),
  ]);
}
export function safeFile(base: string, file: string) {
  const path = resolve(base, file);
  try {
    return (
      !secretFile(file) &&
      realpathSync(path) === path &&
      path.startsWith(base + '/') &&
      statSync(path).isFile() &&
      statSync(path).size < 512000
    );
  } catch {
    return false;
  }
}
