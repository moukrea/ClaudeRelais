import { ui } from '../local/i18n.js';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ensure, slug } from '../core/foundation.js';
import { type Client } from '../local/client.js';
import {
  bind,
  bindSpace,
  bindings,
  spaceHere,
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
export const projectId = (name: string) =>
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
      ui('--trusted runs checks outside the sandbox. Confirm with --accept.'),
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
    ui('Use init for repository-specific settings.'),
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
  ensure(id, 400, ui('Open a linked project or add --project ID'));
  return slug(id);
}
export async function init(c: Client, o: Options, validateOnly = false) {
  const cwd = realpathSync(o.args[0] ?? process.cwd());
  const requested = o.many('space');
  if (o.has('space')) ensure(requested?.length, 400, ui('Enter a workspace name.'));
  const discovery = o.has('discover');
  ensure(
    !discovery || !o.has('project'),
    400,
    ui('Choose --discover or use --project for a single repository.'),
  );
  const spaceRoot = !discovery && requested && !o.has('project') && !repo(cwd);
  if (spaceRoot || (discovery && requested)) {
    ensure(requested?.length === 1, 400, ui('A root folder maps to a single workspace.'));
    if (spaceRoot) {
      ensure(
        !Object.keys(patch(o)).length,
        400,
        ui('Configure the checks on each project with init --project ID.'),
      );
      const { path, name } = bindSpace(cwd, requested[0]!, !validateOnly);
      return {
        space: name,
        path,
        profile: profileName(),
        next: ui('In each repository, run claude-relais init with its check command.'),
      };
    }
    bindSpace(cwd, requested[0]!, false);
  }
  const { projects, actor } = await c.me();
  const list = discovery
    ? readdirSync(cwd, { withFileTypes: true })
        .filter(
          (e) => e.isDirectory() && !e.name.startsWith('.') && existsSync(join(cwd, e.name, '.git')),
        )
        .map((e) => join(cwd, e.name))
    : [repo(cwd) ?? cwd];
  ensure(list.length, 404, ui('No repositories found'));
  const ids = new Set<string>();
  const knownLinks = bindings();
  const preview = discovery && !o.has('apply');
  const configuration = patch(o);
  // Validate the entire selection before persisting a root or creating projects.
  // Linked Git worktrees are listed but never enrolled by discovery.
  const plans = list.map((path) => {
    const isGit = repo(path) === path;
    const isWorktree =
      isGit &&
      realpathSync(git(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'])) !==
        join(path, '.git');
    const linked = Object.entries(knownLinks).find(([, v]) => v === path);
    const id = slug(o.get('project') || linked?.[0] || projectId(basename(path)));
    const found = projects.find((p) => p.id === id);
    const inherited = spaceHere(path);
    const target = requested ?? [inherited?.name ?? 'Main'];
    if (discovery && isWorktree) return { id, path, found, target, skip: true as const, isWorktree };
    ensure(
      !ids.has(id),
      409,
      ui('Ambiguous ID · ') + id + ui('. Link each repository separately with --project.'),
    );
    ids.add(id);
    if (preview) return { id, path, found, target, skip: true as const, isWorktree };
    ensure(!knownLinks[id] || knownLinks[id] === path, 409, ui('Existing binding differs for ') + id);
    bind(id, path, false);
    if (!found) ensure(actor.admin, 403, ui('An administrator must first create project ') + id);
    else if (!linked && c.profile.url && isGit && git(path, ['remote', 'get-url', 'origin'], true))
      ensure(
        o.has('project') || o.has('apply'),
        409,
        ui('Confirm this remote binding with --project ') + id,
      );
    const name = (list.length === 1 && o.get('name')) || basename(path);
    const file = recipePath(id);
    const before = read<Partial<Recipe>>(file, {});
    const base = isGit ? git(path, ['branch', '--show-current']) : '';
    const next = { base, ...before, ...configuration };
    const r = recipe(id, next);
    if (isGit && r.base)
      ensure(ref(path, 'refs/heads/' + r.base) || !ref(path, 'HEAD'), 400, ui('Unknown base branch'));
    return { id, path, found, target, skip: false as const, isGit, name, file, next, r };
  });
  const rows = [];
  if (discovery && requested && !preview && !validateOnly) bindSpace(cwd, requested[0]!);
  for (const plan of plans) {
    const { id, path, found, target } = plan;
    if (plan.skip) {
      rows.push({
        id,
        path,
        spaces: found?.spaces ?? target,
        linked: !!found,
        worktree: plan.isWorktree,
      });
      continue;
    }
    const { isGit, name, file, next, r } = plan;
    const inherited = spaceHere(path);
    if (!validateOnly) {
      if (!found)
        await c.admin('project', { project: id, name, spaces: target, summary: o.get('summary') ?? '' });
      write(file, next);
      bind(id, path);
    }
    rows.push({
      id,
      path,
      spaces: found?.spaces ?? target,
      ...(inherited && !(found?.spaces ?? target).includes(inherited.name)
        ? {
            notice:
              ui('Outside workspace ') +
              inherited.name +
              ui('. Check workspaces with projects and admin update-project.'),
          }
        : {}),
      recipe: file,
      mode: !isGit
        ? 'direct'
        : !r.check && !r.regression
          ? ui('set a check command')
          : r.autoLand && r.regression && r.sensitive.length && r.delivery === 'integration'
            ? ui('automatic integration for low-risk changes')
            : ui('human approval'),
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
    permissions: machine().dedicated ? ui('bypass on dedicated machine') : 'standard',
    sandbox: r.sandbox === 'linux' ? sandboxAvailable() : ui('outside sandbox'),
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
