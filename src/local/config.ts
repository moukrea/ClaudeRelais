import { ui } from './i18n.js';
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  renameSync,
  chmodSync,
  existsSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { dirname, join, resolve, relative } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { slug, ensure, str, pick, number, list, obj } from '../core/foundation.js';
export const home = resolve(
  process.env.RELAIS_HOME ??
    join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'claude-relais'),
);
export const label = () => str(process.env.RELAIS_DEVICE ?? machine().label ?? hostname(), 64);
export const localUser = () =>
  slug(
    userInfo()
      .username.toLowerCase()
      .replace(/[^a-z0-9._-]/g, '-')
      .replace(/^[^a-z0-9]+/, '') || 'owner',
  );
export function dir(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  return path;
}
export function read<T>(path: string, def: T): T {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : def;
}
export function write(path: string, data: unknown) {
  dir(dirname(path));
  const tmp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  renameSync(tmp, path);
}
export type Profile = { url?: string; token: string; device: string };
export const defaultProfile = () => slug(read(join(home, 'active.json'), { name: 'local' }).name);
export const profileName = () =>
  slug(process.env.RELAIS_PROFILE || pinnedProfile()?.profile || defaultProfile());
export const root = () => join(home, 'profiles', profileName());
export const configPath = () => join(root(), 'profile.json');
export const dbPath = () => join(root(), 'store.sqlite');
export function saveProfile(name: string, profile: Profile) {
  slug(name);
  ensure(name !== 'local' || !profile.url, 400, ui('The local profile is reserved'));
  write(join(home, 'profiles', name, 'profile.json'), profile);
}
export function selectProfile(name: string) {
  slug(name);
  ensure(
    name === 'local' || existsSync(join(home, 'profiles', name, 'profile.json')),
    404,
    ui('Unknown profile'),
  );
  write(join(home, 'active.json'), { name });
}
export function protectHome() {
  dir(home);
  chmodSync(home, 0o700);
}
export function validateUrl(value: string) {
  const u = new URL(value);
  ensure(
    (u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))) &&
      !u.username &&
      !u.password &&
      u.pathname === '/' &&
      !u.hash &&
      !u.search,
    400,
    ui('Use an HTTPS origin (HTTP allowed on localhost)'),
  );
  return u.origin;
}
export function contains(base: string, path: string) {
  const r = relative(base, path);
  return !r.startsWith('../') && r !== '..' && !r.startsWith('/');
}
// A repository cannot select a server. Pins are explicit, local choices stored
// outside the repository. Never contact an alternative server on a stale pin.
type Pin = { path: string; profile: string; project?: string; space?: string };
const pinDir = join(home, 'folder-profiles');
const pinPath = (path: string) =>
  join(pinDir, createHash('sha256').update(path).digest('hex') + '.json');
function registered(path: string, name: string): Pin | undefined {
  const profile = slug(name);
  const base = join(home, 'profiles', profile);
  const project = Object.entries(read<Record<string, string>>(join(base, 'projects.json'), {})).find(
    ([, v]) => v === path,
  )?.[0];
  if (project) return { path, profile, project };
  const space = read<Space[]>(join(base, 'spaces.json'), []).find((r) => r.path === path);
  return space && { path, profile, space: space.name };
}
export function pinnedProfile(cwd = process.cwd()): Pin | undefined {
  if (!existsSync(pinDir)) return;
  for (let path = realpathSync(cwd); dirname(path) !== path; path = dirname(path)) {
    const pin = read<Pin | undefined>(pinPath(path), undefined);
    if (!pin) continue;
    const bound = registered(path, pin.profile);
    ensure(
      bound && pin.path === path && bound.project === pin.project && bound.space === pin.space,
      409,
      ui('The saved profile no longer matches this folder. Run claude-relais profile unpin at ') + path,
    );
    return bound;
  }
}
export function pinPlan(root: string, name?: string) {
  const path = realpathSync(root);
  const current = read<Pin | undefined>(pinPath(path), undefined);
  const next = name ? registered(path, name) : undefined;
  if (name) {
    ensure(next, 409, ui('Choose a linked workspace or project root in this profile.'));
    ensure(
      name === 'local' || existsSync(join(home, 'profiles', name, 'profile.json')),
      401,
      ui('Run login for this profile'),
    );
  } else ensure(current, 404, ui('No profile is pinned to this exact folder.'));
  const inherited = pinnedProfile(dirname(path))?.profile ?? defaultProfile();
  return { path, current, next, effective: next?.profile ?? inherited };
}
export function applyPin(plan: ReturnType<typeof pinPlan>) {
  const { path, next, effective } = plan;
  ensure(
    JSON.stringify(plan) === JSON.stringify(pinPlan(path, next?.profile)),
    409,
    ui('The folder or its saved profile changed. Review it again.'),
  );
  if (next) write(pinPath(path), next);
  else rmSync(pinPath(path));
  return { path, pinned: !!next, profile: effective };
}
export function bindings() {
  const saved = read<Record<string, string>>(join(root(), 'projects.json'), {});
  return Object.assign(Object.create(null), saved) as Record<string, string>;
}
export function bind(id: string, path: string, apply = true) {
  const map = bindings();
  const real = realpathSync(path);
  ensure(!contains(real, home) && !contains(home, real), 400, ui('Store data outside the project'));
  ensure(
    !spaces().some((s) => contains(real, s.path)),
    409,
    ui('A project cannot contain a linked workspace.'),
  );
  for (const [key, value] of Object.entries(map))
    ensure(value !== real || key === id, 400, ui('This folder is already linked to ') + key);
  if (!apply) return;
  Object.defineProperty(map, slug(id), { value: real, enumerable: true, configurable: true });
  write(join(root(), 'projects.json'), map);
}
export function projectPath(id: string) {
  const map = bindings();
  const path = Object.hasOwn(map, id) && map[id];
  ensure(path && existsSync(path), 404, ui('Link the project with claude-relais init --project ') + id);
  return realpathSync(path);
}
export function projectHere(cwd = process.cwd()) {
  return Object.entries(bindings())
    .filter(([, v]) => contains(v, cwd))
    .sort((a, b) => b[1].length - a[1].length)[0]?.[0];
}
export type Space = { name: string; path: string };
const spacesFile = () => join(root(), 'spaces.json');
export function spaces() {
  return read<Space[]>(spacesFile(), []).sort((a, b) => b.path.length - a.path.length);
}
export function spaceHere(cwd = process.cwd(), roots = spaces()) {
  return roots.find((s) => contains(s.path, cwd));
}
export function bindSpace(path: string, name: string, apply = true) {
  const record = { name: str(name, 60), path: realpathSync(path) };
  ensure(!/[,\r\n]/.test(record.name), 400, ui('Use a workspace name without commas or line breaks.'));
  ensure(
    !contains(record.path, home) && !contains(home, record.path),
    400,
    ui('Store data outside the workspace folder.'),
  );
  ensure(!projectHere(record.path), 409, ui('A linked project already contains this folder.'));
  const all = spaces(),
    current = all.find((s) => s.path === record.path);
  ensure(
    !current || current.name === record.name,
    409,
    ui('This folder is already bound to workspace ') +
      current?.name +
      ui('. Choose another folder or detach this root.'),
  );
  if (!current && apply) write(spacesFile(), [...all, record]);
  return record;
}
export function detachSpace(name: string, apply: boolean) {
  const all = spaces();
  const target = all.find((s) => s.path === process.cwd() && s.name === name);
  ensure(target, 404, ui('Open the workspace root and specify its exact name.'));
  if (apply) {
    const file = pinPath(target.path);
    if (read<Pin | undefined>(file, undefined)?.profile === profileName()) rmSync(file);
    write(
      spacesFile(),
      all.filter((s) => s !== target),
    );
  }
  return {
    ...target,
    detached: apply,
    notice: apply
      ? ui('Folder detached. Projects and tickets are preserved.')
      : ui('Add --apply to detach this folder from the local profile.'),
  };
}
export function topicRoot(cwd = process.cwd()) {
  const project = projectHere(cwd);
  return project ? projectPath(project) : (spaceHere(cwd)?.path ?? cwd);
}
export type Recipe = {
  base: string;
  model: string;
  effort: string;
  check: string;
  regression: string;
  prepare: string;
  deps: string[];
  sensitive: string[];
  tests: string[];
  timeoutSeconds: number;
  maxTurns: number;
  budget: number;
  dossierChars: number;
  sessionTTL: '1h' | '5m';
  subagentTTL: '1h' | '5m';
  delivery: 'integration' | 'github' | 'gitlab';
  autoLand: boolean;
  sandbox: 'linux' | 'trusted';
  codeMode: boolean;
  expressPatch: boolean;
  leadWindow: number;
  workerWindow: number;
  leadOutput: number;
  workerOutput: number;
  mcpConfig: string;
  keepPlugins: string[];
};
export const defaults: Recipe = {
  base: '',
  model: 'opus',
  effort: 'high',
  check: '',
  regression: '',
  prepare: '',
  deps: [],
  sensitive: [],
  tests: ['test', 'tests', '__tests__', 'spec'],
  timeoutSeconds: 600,
  maxTurns: 85,
  budget: 12,
  dossierChars: 56000,
  sessionTTL: '1h',
  subagentTTL: '5m',
  delivery: 'integration',
  expressPatch: true,
  autoLand: false,
  sandbox: 'linux',
  codeMode: false,
  leadWindow: 300000,
  workerWindow: 250000,
  leadOutput: 8000,
  workerOutput: 20000,
  mcpConfig: '',
  keepPlugins: [],
};
export const recipePath = (id: string) => join(root(), 'recipes', slug(id) + '.json');
export function recipe(id?: string, proposed?: Partial<Recipe>): Recipe {
  const raw = {
    ...defaults,
    ...obj(read(join(root(), 'defaults.json'), {})),
    ...obj(proposed ?? (id ? read(recipePath(id), {}) : {})),
  };
  for (const key of Object.keys(raw))
    ensure(Object.hasOwn(defaults, key), 400, ui('Unknown setting ') + key);
  for (const key of ['check', 'regression', 'prepare', 'mcpConfig', 'base'] as const)
    str(raw[key], 3000, 0);
  str(raw.model, 128);
  pick(raw.effort, ['low', 'medium', 'high', 'xhigh', 'max']);
  for (const ttl of [raw.sessionTTL, raw.subagentTTL]) pick(ttl, ['5m', '1h']);
  pick(raw.sandbox, ['linux', 'trusted']);
  pick(raw.delivery, ['integration', 'github', 'gitlab']);
  ensure(
    typeof raw.autoLand === 'boolean' &&
      typeof raw.codeMode === 'boolean' &&
      typeof raw.expressPatch === 'boolean',
  );
  for (const k of ['sensitive', 'tests', 'keepPlugins'] as const) list(raw[k], 100, 300);
  for (const name of list(raw.deps, 2, 20)) pick(name, ['node_modules', 'vendor']);
  ensure(
    !raw.deps.length || raw.sandbox === 'linux',
    400,
    ui('Read-only dependencies require Bubblewrap. Use --no-deps to disable the mount.'),
  );
  number(raw.timeoutSeconds, 1, 7200);
  number(raw.maxTurns, 1, 500);
  number(raw.budget, 0.01, 1000);
  number(raw.dossierChars, 1000, 94000);
  for (const w of [raw.leadWindow, raw.workerWindow]) number(w, 100000, 1000000);
  for (const w of [raw.leadOutput, raw.workerOutput]) number(w, 1000, 150000);
  return raw;
}
export function machine() {
  const m = read<{ dedicated: boolean; label?: string }>(join(home, 'machine.json'), {
    dedicated: false,
  });
  return { dedicated: m.dedicated === true, label: m.label ?? hostname().slice(0, 64) };
}
