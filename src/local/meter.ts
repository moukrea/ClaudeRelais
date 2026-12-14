import { ui } from './i18n.js';
import { appendFileSync, existsSync, readdirSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { emptyUsage, type Usage } from '../core/types.js';
import { addUsage } from '../core/lifecycle.js';
import { obj, number, pick, ensure, slug } from '../core/foundation.js';
import { read, root, dir } from './config.js';
import { tokens } from './usage.js';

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
  scope?: { ids: string[]; workspace?: string },
) {
  const table = new Map<Category, ReturnType<typeof group>>();
  const total = group();
  let unreadable = 0;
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
          if (project && (rec.project ?? fallback) !== slug(project)) continue;
          if (
            scope &&
            !scope.ids.includes(String(rec.project ?? fallback)) &&
            !(scope.workspace && !rec.project && scope.workspace === rec.workspace)
          )
            continue;
          const role = pick(rec.role, Object.keys(categories) as Category[]);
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
  return {
    since,
    project: project ?? null,
    unreadable,
    rows: (Object.keys(categories) as Category[])
      .filter((key) => table.has(key))
      .map((key) => ({ role: key, label: categories[key], ...result(table.get(key)!) })),
    total: result(total),
  };
}
