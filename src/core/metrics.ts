import type { Project, CostRow, CoordinationCost, Usage, ProjectSummary, Totals } from './types.js';
import { emptyUsage } from './types.js';
import { ensure, type Store } from './foundation.js';
import { inboxCondition } from './links.js';

// Scope the aggregate to the same membership snapshot as /me. The CLI and
// model sessions do not need this extra query or its payload.
export async function overview(db: Store, ps: Project[]): Promise<ProjectSummary[]> {
  if (!ps.length) return [];
  const rows = await db.all<Totals & { project: string }>(
    `SELECT project, count(*) AS total,
      sum(CASE WHEN ${inboxCondition} THEN 1 ELSE 0 END) AS inbox,
      sum(json_extract(data,'$.state')='delivered') AS delivered,
      sum(json_extract(data,'$.state')='retired') AS retired,
      sum(json_extract(data,'$.state') IN ('working','review','landing')) AS active
    FROM tickets t WHERE project IN (SELECT value FROM json_each(?)) GROUP BY project`,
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
  const reply = (key: keyof Usage) => "coalesce(json_extract(data,'$.afterReply.usage." + key + "'),0)";
  const rows = await db.all<Omit<CostRow, 'usage' | 'coordination'> & Usage & CoordinationCost>(
    `SELECT project,json_extract(data,'$.route') AS route,count(*) AS total,
    sum(json_extract(data,'$.usage.requests')>0 OR json_extract(data,'$.usage.usd')>0) AS measured,
    sum(coalesce(json_extract(data,'$.evidence.inline'),0)=1) AS inline,
    sum(coalesce(json_extract(data,'$.calls.patch'),0)>0) AS tried,
    sum(coalesce(json_extract(data,'$.calls.patch'),0)>0 AND coalesce(json_extract(data,'$.calls.worker'),0)>0) AS fallback,
    sum(coalesce(json_extract(data,'$.calls.partial'),0)>0) AS partial,
    sum(min(coalesce(json_extract(data,'$.questions'),0),coalesce((SELECT questions FROM capacity c WHERE c.project=tickets.project),2))) AS questions,
    sum(json_extract(data,'$.point.kind') IS 'question') AS waiting,
    sum(coalesce(json_extract(data,'$.questions'),0)>coalesce((SELECT questions FROM capacity c WHERE c.project=tickets.project),2)) AS returned,
    sum(json_extract(data,'$.state')='delivered' AND coalesce(json_extract(data,'$.questions'),0)>0) AS deliveredWithQuestion,
    sum(json_extract(data,'$.origin') GLOB 'request-*') AS projectRequests,
    sum(json_extract(data,'$.workspacePlan') IS NOT NULL) AS workspaceSteps,
    sum(coalesce(json_extract(data,'$.afterReply.runs'),0)) AS replyRuns,
    sum(coalesce(json_extract(data,'$.afterReply.partial'),0)) AS replyPartial,
    sum(${reply('requests')}) AS replyRequests,
    sum(${reply('input')}+${reply('output')}+${reply('read')}+${reply('write5')}+${reply('write60')}) AS replyTokens,
    sum(${reply('read')}) AS replyCacheReads,
    sum(${reply('usd')}) AS replyUsd,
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
      questions,
      waiting,
      returned,
      deliveredWithQuestion,
      projectRequests,
      workspaceSteps,
      replyRuns,
      replyPartial,
      replyRequests,
      replyTokens,
      replyCacheReads,
      replyUsd,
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
      ...(questions || projectRequests || workspaceSteps
        ? {
            coordination: {
              questions,
              waiting,
              returned,
              deliveredWithQuestion,
              projectRequests,
              workspaceSteps,
              replyRuns,
              replyPartial,
              replyRequests,
              replyTokens,
              replyCacheReads,
              replyUsd,
            },
          }
        : {}),
      usage,
    }),
  );
}
