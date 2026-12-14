import type { Project, CostRow, Usage, ProjectSummary, Totals } from './types.js';
import { emptyUsage } from './types.js';
import { ensure, type Store } from './foundation.js';

// Scope the aggregate to the same membership snapshot as /me. The CLI and
// model sessions do not need this extra query or its payload.
export async function overview(db: Store, ps: Project[]): Promise<ProjectSummary[]> {
  if (!ps.length) return [];
  const rows = await db.all<Totals & { project: string }>(
    `SELECT project, count(*) AS total,
      sum(json_extract(data,'$.point') IS NOT NULL) AS inbox,
      sum(json_extract(data,'$.state')='delivered') AS delivered,
      sum(json_extract(data,'$.state')='retired') AS retired,
      sum(json_extract(data,'$.state') IN ('working','review','landing')) AS active
    FROM tickets WHERE project IN (SELECT value FROM json_each(?)) GROUP BY project`,
    JSON.stringify(ps.map((p) => p.id)),
  );
  const counts = new Map(rows.map(({ project, ...values }) => [project, values]));
  return ps.map((p) => ({
    ...p,
    counts: counts.get(p.id) ?? { total: 0, inbox: 0, delivered: 0, retired: 0, active: 0 },
  }));
}

export async function costs(db: Store, ps: Project[], query: URLSearchParams): Promise<CostRow[]> {
  const days = Number(query.get('days') ?? 0);
  ensure(Number.isInteger(days) && days >= 0 && days <= 3650, 400, 'Invalid date range');
  const visible = ps.filter(
    (p) =>
      (!query.get('project') || p.id === query.get('project')) &&
      (!query.get('space') || p.spaces.includes(query.get('space')!)),
  );
  if (!visible.length) return [];
  const keys = Object.keys(emptyUsage()) as (keyof Usage)[];
  const metrics = keys.map(
    (key) =>
      (key === 'peak' ? 'MAX' : 'SUM') +
      "(COALESCE(json_extract(data,'$.usage." +
      key +
      "'),0)) AS " +
      key,
  );
  const rows = await db.all<Omit<CostRow, 'usage'> & Usage>(
    `SELECT project,json_extract(data,'$.route') AS route,count(*) AS total,
    sum(json_extract(data,'$.usage.requests')>0 OR json_extract(data,'$.usage.usd')>0) AS measured,
    sum(coalesce(json_extract(data,'$.evidence.inline'),0)=1) AS inline,
    sum(coalesce(json_extract(data,'$.calls.patch'),0)>0) AS tried,
    sum(coalesce(json_extract(data,'$.calls.patch'),0)>0 AND coalesce(json_extract(data,'$.calls.worker'),0)>0) AS fallback,
    sum(coalesce(json_extract(data,'$.calls.partial'),0)>0) AS partial,
    sum(json_extract(data,'$.state')='delivered' AND coalesce(json_extract(data,'$.calls.patch'),0)=1
      AND coalesce(json_extract(data,'$.calls.worker'),0)=0 AND coalesce(json_extract(data,'$.calls.partial'),0)=0
      AND json_extract(data,'$.usage.requests')=1) AS single,
    sum(json_extract(data,'$.state')='delivered') AS delivered,${metrics.join(',')}
    FROM tickets WHERE project IN (SELECT value FROM json_each(?)) AND created>=? GROUP BY project,route ORDER BY usd DESC,project,route`,
    JSON.stringify(visible.map((p) => p.id)),
    days ? Date.now() - days * 86400000 : 0,
  );
  return rows.map(
    ({
      project,
      route,
      measured,
      total,
      delivered,
      inline,
      tried,
      fallback,
      partial,
      single,
      ...usage
    }) => ({
      project,
      route,
      measured,
      total,
      delivered,
      inline,
      tried,
      fallback,
      partial,
      single,
      usage,
    }),
  );
}
