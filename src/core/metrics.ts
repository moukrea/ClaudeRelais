import type { Project, CostRow, Usage } from './types.js';
import { emptyUsage } from './types.js';
import { ensure, type Store } from './foundation.js';
export async function costs(db: Store, ps: Project[], query: URLSearchParams): Promise<CostRow[]> {
  const days = Number(query.get('days') ?? 0);
  ensure(Number.isInteger(days) && days >= 0 && days <= 3650, 400, 'Période invalide');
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
    ({ project, route, measured, total, delivered, tried, fallback, partial, single, ...usage }) => ({
      project,
      route,
      measured,
      total,
      delivered,
      tried,
      fallback,
      partial,
      single,
      usage,
    }),
  );
}
