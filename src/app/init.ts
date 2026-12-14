import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensure, slug } from '../core/foundation.js';
import { type Client } from '../local/client.js';
import {
  bind,
  bindings,
  projectHere,
  projectPath,
  read,
  recipe,
  recipePath,
  write,
  type Recipe,
  machine,
  profileName,
  root,
} from '../local/config.js';
import { git, repo, ref } from '../local/git.js';
import { sandboxAvailable } from '../local/gates.js';
import { support, program } from '../local/model.js';
import { type Options } from './options.js';
const projectId = (name: string) =>
  slug(
    name
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[^a-z0-9]+/g, '')
      .slice(0, 48) || 'project',
  );
export function patch(o: Options): Partial<Recipe> {
  const changes: Record<string, unknown> = {};
  for (const [key, field] of Object.entries({
    check: 'check',
    regression: 'regression',
    base: 'base',
    model: 'model',
    effort: 'effort',
    delivery: 'delivery',
    prepare: 'prepare',
    ttl: 'sessionTTL',
    'subagent-ttl': 'subagentTTL',
    mcp: 'mcpConfig',
  })) {
    if (o.has(key)) changes[field] = o.get(key);
  }
  for (const [key, field] of Object.entries({
    sensitive: 'sensitive',
    'test-paths': 'tests',
    plugins: 'keepPlugins',
    deps: 'deps',
  }))
    if (o.has(key)) changes[field] = o.many(key);
  if (o.has('no-deps')) changes.deps = [];
  for (const [key, field] of Object.entries({
    turns: 'maxTurns',
    timeout: 'timeoutSeconds',
    budget: 'budget',
    'max-chars': 'dossierChars',
    'lead-window': 'leadWindow',
    'worker-window': 'workerWindow',
    'lead-output': 'leadOutput',
    'worker-output': 'workerOutput',
  }))
    if (o.has(key)) changes[field] = o.num(key, 0);
  if (o.has('trusted')) {
    ensure(
      o.has('accept'),
      400,
      '--trusted exécute la recette hors du bac à sable. Confirmer avec --accept.',
    );
    changes.sandbox = 'trusted';
  }
  if (o.has('sandbox')) changes.sandbox = 'linux';
  if (o.has('auto-land')) changes.autoLand = true;
  if (o.has('review-all')) changes.autoLand = false;
  if (o.has('experimental')) changes.codeMode = true;
  if (o.has('no-experimental')) changes.codeMode = false;
  if (o.has('no-patch')) changes.expressPatch = false;
  if (o.has('patch')) changes.expressPatch = true;
  return changes as Partial<Recipe>;
}
export function tune(o: Options) {
  const global = patch(o);
  const options = new Set([
    'model',
    'effort',
    'sessionTTL',
    'subagentTTL',
    'maxTurns',
    'budget',
    'dossierChars',
    'leadWindow',
    'workerWindow',
    'leadOutput',
    'workerOutput',
    'codeMode',
    'expressPatch',
    'keepPlugins',
  ]);
  ensure(
    Object.keys(global).every((k) => options.has(k)),
    400,
    'Utiliser init pour les réglages propres au dépôt.',
  );
  const path = join(root(), 'defaults.json');
  const previous = read<Partial<Recipe>>(path, {});
  const updated = { ...previous, ...global };
  if (Object.keys(global).length) write(path, updated);
  try {
    const r = recipe();
    return {
      profile: profileName(),
      ...Object.fromEntries(Object.entries(r).filter(([k]) => options.has(k))),
    };
  } catch (e) {
    write(path, previous);
    throw e;
  }
}
export function identify(o: Options) {
  const id = o.get('project') || projectHere();
  ensure(id, 400, 'Se placer dans un projet lié ou ajouter --project IDENTIFIANT');
  return slug(id);
}
export async function init(c: Client, o: Options) {
  const cwd = realpathSync(o.args[0] ?? process.cwd());
  const { projects, actor } = await c.me();
  const list = o.has('discover')
    ? readdirSync(cwd, { withFileTypes: true })
        .filter(
          (e) => e.isDirectory() && !e.name.startsWith('.') && existsSync(join(cwd, e.name, '.git')),
        )
        .map((e) => join(cwd, e.name))
    : [repo(cwd) ?? cwd];
  ensure(list.length, 404, 'Aucun dépôt découvert');
  const rows = [];
  for (const path of list) {
    const isGit = repo(path) === path;
    const id = slug((list.length === 1 && o.get('project')) || projectId(basename(path)));
    const remote = isGit ? git(path, ['remote', 'get-url', 'origin'], true) : '';
    const name = (list.length === 1 && o.get('name')) || basename(path);
    const found = projects.find((p) => p.id === id);
    const isWorktree =
      isGit &&
      realpathSync(git(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'])) !==
        join(path, '.git');
    if (o.has('discover') && (!o.has('apply') || isWorktree)) {
      rows.push({ id, path, linked: !!found, worktree: isWorktree });
      continue;
    }
    const known = Object.entries(bindings()).find(([key, p]) => key === id || p === path);
    ensure(
      !known || (known[0] === id && known[1] === path),
      409,
      'Association existante différente pour ' + id,
    );
    if (!found) {
      ensure(actor.admin, 403, 'Un administrateur doit d’abord créer le projet ' + id);
      await c.admin('project', {
        project: id,
        name,
        spaces: o.many('space') ?? ['Principal'],
        summary: o.get('summary') ?? '',
      });
    } else if (!known && c.profile.url && remote) {
      ensure(
        o.has('project') || o.has('apply'),
        409,
        'Liaison distante à confirmer avec --project ' + id,
      );
    }
    const file = recipePath(id);
    const before = read<Partial<Recipe>>(file, {});
    const base = isGit ? git(path, ['branch', '--show-current']) : '';
    const next = { base, ...before, ...patch(o) };
    write(file, next);
    let r;
    try {
      r = recipe(id);
      if (isGit && r.base)
        ensure(ref(path, 'refs/heads/' + r.base) || !ref(path, 'HEAD'), 400, 'Branche de base inconnue');
      bind(id, path);
    } catch (e) {
      write(file, before);
      throw e;
    }
    rows.push({
      id,
      path,
      recipe: file,
      mode: !isGit
        ? 'direct'
        : !r.check && !r.regression
          ? 'preuve à configurer'
          : r.autoLand && r.regression && r.sensitive.length && r.delivery === 'integration'
            ? 'intégration automatique à risque bas'
            : 'accord humain',
      sandbox: r.sandbox,
    });
  }
  return rows;
}
export function doctor(o: Options) {
  const id = o.get('project') ?? projectHere();
  const r = recipe(id);
  let compatible = true;
  try {
    support();
  } catch {
    compatible = false;
  }
  const version = (command: string) =>
    spawnSync(command, ['--version'], { timeout: 8000, encoding: 'utf8' }).stdout?.split('\n')[0];
  return {
    node: process.version,
    git: version('git') ?? 'absent',
    claude: version(program()) ?? 'absent',
    compatible,
    profile: profileName(),
    permissions: machine().dedicated ? 'bypass sur poste dédié' : 'standard',
    sandbox: r.sandbox === 'linux' ? sandboxAvailable() : 'hors bac à sable',
    model: r.model,
    effort: r.effort,
    sessionTTL: r.sessionTTL,
    subagentTTL: r.subagentTTL,
    ...(id
      ? {
          project: id,
          path: projectPath(id),
          recipe: recipePath(id),
          proof: !!(r.check || r.regression),
          dependencies: r.deps,
          delivery: r.delivery,
          automatic: !!(
            r.autoLand &&
            r.regression &&
            r.sensitive.length &&
            r.delivery === 'integration'
          ),
        }
      : {}),
  };
}
