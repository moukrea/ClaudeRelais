import { ui } from './i18n.js';
import { dirname, relative } from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { type Client } from './client.js';
import { type Project } from '../core/types.js';
import { bindings, contains, profileName, projectHere, spaceHere, spaces, topicRoot } from './config.js';

export type Scope = {
  profile: string;
  root: string;
  kind: 'project' | 'space' | 'unbound' | 'ambiguous';
  project?: string;
  space?: string;
  inferred?: boolean;
  projects: Project[];
  hint?: string;
};

export async function resolveScope(c: Client, cwd = process.cwd()): Promise<Scope> {
  const profile = profileName();
  const roots = spaces(),
    current = spaceHere(cwd, roots),
    project = projectHere(cwd);
  const links = bindings();
  const root = topicRoot(cwd);
  const base = { root, profile };
  if (project) {
    const projects = (await c.me()).projects.filter((p) => p.id === project);
    const spaces = projects[0]?.spaces ?? [];
    const space =
      current && spaces.includes(current.name)
        ? current.name
        : spaces.length === 1
          ? spaces[0]
          : undefined;
    return {
      ...base,
      kind: 'project',
      project,
      space,
      projects,
      ...(!projects.length
        ? {
            hint: ui(
              'Project unavailable. Check your profile and permissions with claude-relais whoami.',
            ),
          }
        : {}),
    };
  }
  // An unregistered ancestor (e.g. ~/Code) must never collect unrelated workspaces.
  // The direct parent of legacy project bindings can still be inferred when unambiguous.
  const local = new Set(
    Object.entries(links)
      .filter(([, path]) => {
        if (current ? !contains(root, path) : dirname(path) !== cwd) return false;
        return spaceHere(path, roots) === current && existsSync(path) && realpathSync(path) === path;
      })
      .map(([id]) => id),
  );
  const candidates = local.size ? (await c.me()).projects.filter((p) => local.has(p.id)) : [];
  if (current) {
    const projects = candidates.filter((p) => p.spaces.includes(current.name));
    return {
      ...base,
      kind: 'space',
      space: current.name,
      projects,
      ...(!projects.length
        ? {
            hint: ui(
              'No accessible project linked in this workspace. Run claude-relais init inside a repository here.',
            ),
          }
        : {}),
    };
  }
  if (!candidates.length)
    return {
      ...base,
      kind: 'unbound',
      projects: [],
      hint: ui(
        'No project linked here. Enter a project or run claude-relais init --space Studio in its parent folder.',
      ),
    };
  const common = candidates[0]!.spaces.filter((name) =>
    candidates.every((p) => p.spaces.includes(name)),
  );
  if (common.length !== 1)
    return {
      ...base,
      kind: 'ambiguous',
      projects: [],
      hint: ui(
        'Multiple possible workspaces. Enter a project or link this folder with claude-relais init --space NAME.',
      ),
    };
  return { ...base, kind: 'space', space: common[0], inferred: true, projects: candidates };
}
export function localProjectLabel(p: Project, scope: Scope, links: Record<string, string>) {
  const path = links[p.id] && relative(scope.root, links[p.id]!);
  return [p.id, path && path !== p.id ? '(' + path + ')' : '', p.role, p.summary.slice(0, 85)]
    .filter(Boolean)
    .join(' ');
}
export function scopeLabel(s: Scope) {
  const title = s.project
    ? ui('Project ') + s.project
    : s.space
      ? ui('Workspace ') + s.space
      : ui('Unlinked folder');
  return (
    'Relais · ' + title + ui(' · profile ') + s.profile + (s.inferred ? ui(' · inferred workspace') : '')
  );
}
export function describeScope(s: Scope) {
  const links = bindings();
  return {
    ...s,
    projects: s.projects.map(({ id, role, spaces }) => ({ id, role, spaces, path: links[id] })),
  };
}
