import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { init, projectId } from '../app/init.js';
import { Options } from '../app/options.js';
import { ensure, number, obj, pick, slug, str } from '../core/foundation.js';
import type { conversation } from './chat.js';
import type { Client } from './client.js';
import { bindSpace, bindings, profileName, recipe, spaceHere } from './config.js';
import { saveScope } from './hooks.js';
import { git, ref, repo } from './git.js';
import { tool, textField, type Args } from './mcp.js';
import { type Scope, resolveScope } from './scope.js';

function suggestedCheck(path: string) {
  const has = (file: string) => lstatSync(join(path, file), { throwIfNoEntry: false })?.isFile();
  if (has('package.json') && lstatSync(join(path, 'package.json')).size < 256000) {
    try {
      const test = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')).scripts?.test;
      if (typeof test === 'string' && test && !test.includes('no test specified')) {
        return has('pnpm-lock.yaml') ? 'pnpm test' : has('yarn.lock') ? 'yarn test' : 'npm test';
      }
    } catch {
      /* Let the user choose a different check. */
    }
  }
  if (has('Cargo.toml')) return 'cargo test --offline';
  if (has('go.mod')) return 'go test ./...';
  if (has('pytest.ini')) return 'python3 -m pytest';
  return undefined;
}

function checkout(path: string) {
  return (
    repo(path) === path &&
    realpathSync(git(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'])) ===
      join(path, '.git')
  );
}

type Proposal = { request: Args; at: number; turn: string; snapshot: string };
export function canLink(scope?: Scope) {
  if (
    !scope ||
    scope.kind === 'ambiguous' ||
    (scope.projects?.length && !scope.projects.some((p) => p.role !== 'reader'))
  )
    return false;
  if (scope.kind === 'project') {
    const r = recipe(scope.project);
    return !r.check && !r.regression;
  }
  return scope.kind === 'space' || scope.kind === 'unbound';
}
export function linkTool(
  c: Client,
  scope: Scope,
  chat: ReturnType<typeof conversation>,
  topic: string,
  folder: string,
  start = process.cwd(),
) {
  let pending: Proposal | undefined;
  const cwd = realpathSync(start);
  function location() {
    const project = repo(cwd);
    const root = project ?? (scope.kind === 'space' ? scope.root : cwd);
    ensure(realpathSync(root) === root, 409, 'The current folder changed.');
    return { root, project };
  }
  // Inspect only the current repository or direct children, on demand. Never
  // follow a link to a different project or read package scripts into chat.
  function inspect(b: Args) {
    const { root, project } = location();
    const offset = number(b.offset ?? 0, 0, 1e7);
    const subfolders = project
      ? ['.']
      : readdirSync(root, { withFileTypes: true })
          .filter(
            (e) =>
              e.isDirectory() &&
              !e.name.startsWith('.') &&
              lstatSync(join(root, e.name, '.git'), { throwIfNoEntry: false })?.isDirectory(),
          )
          .map((e) => e.name)
          .sort();
    const links = bindings();
    return {
      root,
      space: scope.space,
      profile: profileName(),
      shared: !!c.profile.url,
      total: subfolders.length,
      projects: subfolders.slice(offset, offset + 12).map((folder) => {
        const path = join(root, folder);
        const linked = Object.entries(links).find(([, v]) => v === path)?.[0];
        return {
          folder,
          linked,
          project: linked ?? projectId(basename(path)),
          suggestion: suggestedCheck(path),
        };
      }),
    };
  }
  function command(value: unknown) {
    const text = str(value, 300);
    ensure(
      !/[\r\n\t\u202a-\u202e\u2066-\u2069]/u.test(text),
      400,
      'Choose a single visible line for the check.',
    );
    return text;
  }
  async function plan(b: Args) {
    const { root, project } = location();
    const space = b.space
      ? str(b.space, 60)
      : (scope.space ?? (project ? undefined : str(basename(root), 60)));
    ensure(!scope.space || scope.space === space, 409, 'Use the current workspace.');
    if (!project) bindSpace(root, space!, false);
    const items = b.projects ?? (project ? [{}] : []);
    ensure(Array.isArray(items) && items.length <= 12, 400, 'Preview up to twelve projects together.');
    ensure(!project || items.length === 1, 409, 'This conversation is inside a single repository.');
    const paths = new Set<string>(),
      ids = new Set<string>(),
      options: Options[] = [];
    const links = bindings(),
      current = await c.me();
    const projects = [];
    for (const entry of items) {
      const item = obj(entry);
      const child = str(item.folder ?? '.', 220);
      ensure(
        project
          ? child === '.'
          : !child.startsWith('.') && !child.includes('/') && !child.includes('\\'),
        400,
        'Choose this repository or one of the listed subfolders.',
      );
      const path = join(root, child);
      ensure(
        realpathSync(path) === path && checkout(path),
        409,
        'Select a primary Git checkout without symlinks.',
      );
      const inherited = spaceHere(path);
      ensure(
        !inherited || inherited.path === root || (project && inherited.name === space),
        409,
        'A nested workspace owns this repository.',
      );
      const linked = Object.entries(links).find(([, v]) => v === path)?.[0];
      const id = slug(item.project ?? linked ?? projectId(basename(path)));
      ensure(!paths.has(path) && !ids.has(id), 409, 'Select each folder and ID once.');
      paths.add(path);
      ids.add(id);
      const found = current.projects.find((p) => p.id === id);
      if (space && found)
        ensure(found.spaces.includes(space), 409, 'This project belongs to a different workspace.');
      const local = recipe(id);
      ensure(
        !linked || (!local.check && !local.regression),
        409,
        'This checkout already has local checks. Keep its configuration.',
      );
      const check = item.check ? command(item.check) : local.check || suggestedCheck(path);
      const regression = item.regression ? command(item.regression) : local.regression;
      const budget = number(item.budget ?? local.budget, 0.01, 1000);
      const branch = local.base || git(path, ['branch', '--show-current']);
      ensure(
        branch && ref(path, 'refs/heads/' + branch),
        409,
        'Choose a checkout on a branch with at least one commit.',
      );
      const o = new Options(['--sandbox', '--review-all', '--', path]);
      const flags = { project: id, space, check, regression, base: branch, budget: String(budget) };
      for (const [key, value] of Object.entries(flags)) if (value) o.opts.set(key, [value]);
      await init(c, o, true);
      options.push(o);
      projects.push({
        folder: child,
        project: id,
        create: !found,
        branch,
        sha: ref(path, 'refs/heads/' + branch),
        check,
        regression,
        prepare: local.prepare || undefined,
        dependencies: local.deps,
        budget,
        delivery: local.delivery,
        spaces: found?.spaces ?? [space ?? 'Main'],
      });
    }
    const preview = {
      root,
      profile: profileName(),
      server: c.profile.url ?? 'SQLite',
      account: current.actor.account,
      space,
      bindWorkspace: !project,
      projects,
      sandbox: 'linux',
      approval: 'required',
    };
    const snapshot = JSON.stringify(preview);
    ensure(snapshot.length < 4800, 400, 'Preview fewer projects so the full configuration is visible.');
    return { preview, snapshot, options };
  }
  function refresh(next: Scope) {
    scope.projects.splice(0, scope.projects.length, ...next.projects);
    const { projects: _, ...location } = next;
    delete scope.hint;
    delete scope.inferred;
    Object.assign(scope, location);
    saveScope(
      folder,
      topic,
      scope.projects,
      c.profile.device,
      scope.kind === 'space' ? scope.space : undefined,
    );
  }
  async function configure(b: Args) {
    const turn = chat.latest();
    const action = pick(b.action, ['inspect', 'preview', 'confirm'] as const);
    if (action === 'inspect') return inspect(b);
    chat.check(turn);
    if (action === 'preview') {
      ensure(!turn.confirmFolder || !pending, 409, 'Use confirm without changing the preview.');
      const { preview, snapshot } = await plan(b);
      chat.check(turn);
      ensure(
        !pending || pending.turn !== turn.nonce || pending.snapshot === snapshot,
        409,
        'Only one folder proposal per message.',
      );
      pending = { request: structuredClone(b), at: Date.now(), turn: turn.nonce, snapshot };
      return {
        ...preview,
        reply:
          'Show the folder, profile, projects, branches, checks and limits. Identify any shared project creation. Ask for “Confirm this folder” or “Je confirme ce dossier”. Wait for the next message and call link with only action=confirm. No commands run at setup.',
      };
    }
    const saved = pending;
    ensure(
      saved &&
        saved.turn === turn.previous &&
        turn.confirmFolder &&
        Date.now() >= saved.at &&
        Date.now() - saved.at < 300000,
      409,
      'Preview this folder and wait for confirmation naming the folder.',
    );
    ensure(
      Object.entries(b).every(
        ([key, value]) => key === 'action' || isDeepStrictEqual(saved.request[key], value),
      ),
      400,
      'The confirmation cannot change the approved settings.',
    );
    const { preview, snapshot, options } = await plan(saved.request);
    ensure(
      snapshot === saved.snapshot,
      409,
      'The proposed folder, branch or settings changed. Preview again.',
    );
    chat.consume(turn, 'link');
    pending = undefined;
    const linked: string[] = [];
    if (preview.bindWorkspace) bindSpace(preview.root, preview.space!);
    try {
      for (const o of options) {
        await init(c, o);
        linked.push(o.get('project')!);
      }
    } finally {
      refresh(await resolveScope(c, cwd));
    }
    return {
      kind: scope.kind,
      space: scope.space,
      project: scope.project,
      linked,
      reply:
        'The folder is ready in this conversation. Offer to verify each baseline in chat. Wait for a new request to run work.',
    };
  }
  return tool(
    'link',
    'On explicit setup requests, inspect this checkout or workspace, preview selected projects and then confirm the folder. Checks run later inside Bubblewrap. Never enrol unrequested projects.',
    {
      action: { type: 'string', enum: ['inspect', 'preview', 'confirm'] },
      space: textField,
      offset: { type: 'integer' },
      projects: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            folder: textField,
            project: textField,
            check: textField,
            regression: textField,
            budget: { type: 'number' },
          },
          additionalProperties: false,
        },
      },
    },
    ['action'],
    configure,
  );
}
