import { ui } from './i18n.js';
import { appendFileSync, existsSync, readdirSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { emptyUsage, type Usage, type DeviceUsage, type Project } from '../core/types.js';
import { addUsage } from '../core/lifecycle.js';
import { obj, number, pick, ensure, slug } from '../core/foundation.js';
import { read, root, dir, spaces } from './config.js';
import { keyFor } from './hooks.js';
import { tokens, profile, transcript } from './usage.js';

export const categories = {
  lead: 'Conversation',
  direct: 'Direct',
  full: ui('With integrations'),
  sub: ui('Conversation subcontexts'),
  patch: ui('Direct patch'),
  plan: 'Plan',
  worker: ui('Implementation'),
  review: ui('Review'),
  consult: 'Consultation',
};
type Category = keyof typeof categories;
export type LiveChat = {
  at: number;
  session: string;
  role: 'direct' | 'lead' | 'full';
  project?: string;
  workspace?: string;
  workspaceName?: string;
};
type Measurement = {
  at: number;
  role: Category;
  session: string;
  project?: string;
  workspace?: string;
  usage: Usage;
  partial?: boolean;
  ok: boolean;
  resume?: boolean;
  characters?: number;
};

export function recordRun(id: string, measurement: Measurement) {
  appendFileSync(join(dir(join(root(), 'jobs', id)), 'runs.jsonl'), JSON.stringify(measurement) + '\n', {
    mode: 0o600,
  });
}
export function recordConversation(folder: string, entry: Measurement) {
  appendFileSync(join(folder, 'usage.jsonl'), JSON.stringify(entry) + '\n', { mode: 0o600 });
}

function group() {
  return {
    usage: emptyUsage(),
    launches: 0,
    failed: 0,
    partial: 0,
    knownCosts: 0,
    resumes: 0,
    sessions: new Set<string>(),
  };
}
function result(g: ReturnType<typeof group>) {
  const { usage, sessions, ...other } = g;
  return {
    ...other,
    sessions: sessions.size,
    tokens: tokens(usage),
    usage: { ...usage, usd: g.knownCosts ? usage.usd : null },
  };
}
export async function breakdown(
  since: number,
  project?: string,
  scope?: { ids: string[]; workspace?: string; workspaces?: string[] },
  live?: LiveChat,
) {
  const table = new Map<Category, ReturnType<typeof group>>();
  const total = group();
  let unreadable = 0;
  const running = new Set<string>();
  const included = (projectId: unknown, workspace: unknown) =>
    (!project || projectId === slug(project)) &&
    (!scope ||
      scope.ids.includes(String(projectId)) ||
      (!projectId &&
        typeof workspace === 'string' &&
        (scope.workspace === workspace || scope.workspaces?.includes(workspace))));
  for (const [kind, name] of [
    ['topics', 'usage.jsonl'],
    ['jobs', 'runs.jsonl'],
  ] as const) {
    const base = join(root(), kind);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const folder = join(base, entry.name),
        path = join(folder, name);
      if (!existsSync(path)) continue;
      const fallback =
        (project || scope) && kind === 'jobs'
          ? read(join(folder, 'work.json'), { project: '' }).project
          : '';
      for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
        try {
          const rec = obj(JSON.parse(line));
          if (number(rec.at, 0, Number.MAX_SAFE_INTEGER) < since) continue;
          if (!included(rec.project ?? fallback, rec.workspace)) continue;
          const role = pick(rec.role, Object.keys(categories) as Category[]);
          if (live && rec.session === live.session && rec.at === live.at) running.add(role);
          ensure(typeof rec.session === 'string' && typeof rec.ok === 'boolean');
          const u = emptyUsage();
          addUsage(u, rec.usage);
          // Interactive transcripts expose tokens. A missing cost must not count as zero dollars.
          const priced = kind === 'jobs' && !rec.partial && typeof obj(rec.usage).usd === 'number';
          if (!priced) u.usd = 0;
          const aggregate = table.get(role) ?? group();
          table.set(role, aggregate);
          for (const cell of [aggregate, total]) {
            addUsage(cell.usage, u);
            cell.sessions.add(rec.session);
            cell.launches++;
            if (rec.resume) cell.resumes++;
            if (!rec.ok) cell.failed++;
            if (rec.partial) cell.partial++;
            if (priced) cell.knownCosts++;
          }
        } catch {
          unreadable++;
        }
      }
    }
  }
  let liveCount = 0;
  if (live && live.at >= since && included(live.project, live.workspace)) {
    try {
      const file = transcript(live.session);
      if (file) {
        const now = await profile(file, live.at);
        for (const [role, u] of [
          [live.role, now.main.usage],
          ['sub', now.subagents.usage],
        ] as const) {
          if (!u.requests || running.has(role)) continue;
          liveCount += u.requests;
          const aggregate = table.get(role) ?? group();
          table.set(role, aggregate);
          for (const cell of [aggregate, total]) {
            addUsage(cell.usage, u);
            cell.sessions.add(live.session);
            cell.launches++;
          }
        }
      }
    } catch {
      unreadable++;
    }
  }
  return {
    since,
    project: project ?? null,
    unreadable,
    ...(liveCount ? { liveRequests: liveCount } : {}),
    rows: (Object.keys(categories) as Category[])
      .filter((key) => table.has(key))
      .map((key) => ({ role: key, label: categories[key], ...result(table.get(key)!) })),
    total: result(total),
  };
}

export async function deviceUsage(
  projects: Project[],
  query: URLSearchParams,
  live?: LiveChat,
): Promise<DeviceUsage> {
  const days = Number(query.get('days') ?? 0);
  ensure(Number.isInteger(days) && days >= 0 && days <= 3650, 400, 'Invalid date range');
  const space = query.get('space'),
    id = query.get('project');
  const ids = projects
    .filter((p) => (!space || p.spaces.includes(space)) && (!id || p.id === id))
    .map((p) => p.id);
  const workspaces =
    space && !id && ids.length
      ? spaces()
          .filter((s) => s.name === space)
          .map((s) => keyFor(s.path))
      : [];
  if (space && !id && live?.workspace && ids.length && live.workspaceName === space)
    workspaces.push(live.workspace);
  const data = await breakdown(
    days ? Date.now() - days * 86400000 : 0,
    undefined,
    space || id ? { ids, workspaces } : undefined,
    live,
  );
  const count = (...roles: Category[]) =>
    data.rows.reduce((n, r) => n + (roles.includes(r.role) ? r.tokens : 0), 0);
  return {
    tokens: data.total.tokens,
    requests: data.total.usage.requests,
    chat: count('lead', 'direct', 'full', 'sub'),
    implementation: count('worker', 'patch'),
    review: count('plan', 'review'),
    consultation: count('consult'),
    live: !!data.liveRequests,
    partial: !!(data.total.partial || data.unreadable),
  };
}
