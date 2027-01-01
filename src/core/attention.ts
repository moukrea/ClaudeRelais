import { digest, type Store } from './foundation.js';
import type { Actor, Project, Signal, Attention } from './types.js';
import { dependencyWithdrawn, noPendingDependencies } from './links.js';

// Keep the cursor opaque and scoped. Someone with access to one project must
// not be able to count writes in another project using the global graph clock.
export async function attention(
  db: Store,
  projects: Project[],
  actor: Actor,
  query: URLSearchParams,
): Promise<Attention> {
  const observedAt = Date.now();
  const space = query.get('space');
  const ids = new Set(query.getAll('project'));
  projects = projects.filter(
    (p) => (!space || p.spaces.includes(space)) && (!ids.size || ids.has(p.id)),
  );
  const versions = await db.all<{ project: string; version: number }>(
    'SELECT project,version FROM project_activity WHERE project IN (SELECT value FROM json_each(?)) ORDER BY project',
    JSON.stringify(projects.map((p) => p.id)),
  );
  const cursor = await digest(JSON.stringify([actor.device, projects, versions]));
  if (query.get('cursor') === cursor || actor.kind === 'web' || query.has('watch')) return { cursor };

  // Readers can inspect the board, but are never paged to make a decision.
  // Return only display labels by default. A desktop may request the current
  // question in its own decision scope. No diff or reply is included.
  const allowed = projects.filter((p) => p.role !== 'reader');
  const managers = allowed.filter((p) => p.role === 'manager').map((p) => p.id);
  const scope = JSON.stringify(allowed.map((p) => p.id));
  const owner =
    "(t.author=? OR json_extract(t.data,'$.assignee')=? OR json_extract(t.data,'$.claim.account')=?)";
  const account = actor.account;
  // A delivery stays in view for a week. A note added later does not bring it back.
  const recent = observedAt - 7 * 86400000;
  const rows = await db.all<Signal & { payload: string | null; later: number | null }>(
    `WITH eligible AS (
      SELECT t.id,t.project,t.rev,t.updated,t.data,
        json_extract(t.data,'$.state') AS state,
        json_extract(t.data,'$.point.kind') AS point
      FROM tickets t
      WHERE t.project IN (SELECT value FROM json_each(?))
        AND (CASE
          WHEN json_extract(t.data,'$.point.kind')='request' OR json_extract(t.data,'$.point.audience')='manager' THEN t.project IN (SELECT value FROM json_each(?))
          WHEN json_extract(t.data,'$.point.audience')='holder' THEN (json_extract(t.data,'$.claim.account')=? OR (json_extract(t.data,'$.offered')=1
            AND (t.author=? OR t.project IN (SELECT value FROM json_each(?)))))
          ELSE (${owner} OR (json_extract(t.data,'$.point.kind') IN ('question','return')
            AND t.project IN (SELECT value FROM json_each(?)))) END)
        AND (json_extract(t.data,'$.point') IS NOT NULL
          OR (json_extract(t.data,'$.state')='paused' AND json_extract(t.data,'$.point') IS NULL AND json_extract(t.data,'$.claim.account')=?)
          OR (json_extract(t.data,'$.state')='delivered' AND t.updated>=?
            AND (SELECT max(e.at) FROM events e WHERE e.ticket=t.id AND e.action NOT IN ('note','usage','attest'))>=?)
          OR (json_extract(t.data,'$.state')='open' AND json_array_length(t.data,'$.depends')>0))
    ), signals AS (
      SELECT t.id,t.project,t.rev,t.updated,
        json_extract(t.data,'$.topic') AS topic,json_extract(t.data,'$.title') AS title,
        max(coalesce(json_extract(t.data,'$.point.news'),0),coalesce((SELECT max(e.rev) FROM events e WHERE e.ticket=t.id AND e.action NOT IN ('note','usage','attest')
          AND (e.action!='launch' OR state!='paused' OR t.point IS NOT NULL)),t.rev)) AS revision,
        CASE WHEN json_extract(t.data,'$.point.until')>unixepoch()*1000 THEN json_extract(t.data,'$.point.until') END AS later,
        CASE
        WHEN t.point IS NOT NULL THEN t.point
        WHEN state='delivered' THEN 'delivered'
        WHEN state='paused' AND json_extract(t.data,'$.lastAnswer') IS NOT NULL THEN 'answered'
        WHEN (state='open' OR json_extract(t.data,'$.waitingOnRequest')=1) AND ${dependencyWithdrawn} THEN 'blocked'
        WHEN (state='open' OR json_extract(t.data,'$.waitingOnRequest')=1) AND ${noPendingDependencies} THEN 'ready'
        END AS kind,
        CASE WHEN json_extract(t.data,'$.claim.device')=? AND json_extract(t.data,'$.resumeRequested')=1 THEN 1 ELSE 0 END AS resume,
        CASE WHEN t.point='question' AND ?=1 THEN json_object(
          'point',json_extract(t.data,'$.point'),
          'owner',json_extract(t.data,'$.claim.account'),
          'machine',json_extract(t.data,'$.claim.label'),
          'offered',json_extract(t.data,'$.offered'),
          'managed',json_extract(t.data,'$.claim.managed')
        ) END AS payload
      FROM eligible t
    ), changes AS (
      SELECT s.*, CASE WHEN kind IN ('ready','blocked') THEN (
       SELECT MAX(e.at) FROM tickets t,json_each(t.data,'$.depends') d JOIN events e ON e.ticket=d.value
        WHERE t.id=s.id AND (e.action IN ('land','merged','retire','migrate') OR
          (e.action='attest' AND EXISTS (SELECT 1 FROM json_each(t.data,'$.conditions') c
            WHERE json_extract(c.value,'$.id')=d.value AND instr(e.detail,json_extract(c.value,'$.stage')||' · ')=1)))
      ) END AS upstream FROM signals s WHERE kind IS NOT NULL
    ) SELECT id,project,rev,topic,title,kind,resume,payload,later,max(updated,coalesce(upstream,0)) AS updated,
       coalesce(upstream,revision) AS revision FROM changes
    ORDER BY CASE WHEN kind='delivered' THEN 2 WHEN kind='ready' THEN 1 ELSE 0 END,updated DESC,id LIMIT 501`,
    scope,
    JSON.stringify(managers),
    account,
    account,
    JSON.stringify(managers),
    account,
    account,
    account,
    JSON.stringify(managers),
    account,
    recent,
    recent,
    actor.device,
    +(query.get('questions') === '1'),
  );
  // What its device is at, or was asked to go on with, waits for a person again
  // once its time has passed. Nothing is written then: the cursor stays.
  const next = Math.min(...rows.map((row) => row.later ?? Infinity));
  const shown = rows.filter((row) => row.later === null);
  return {
    cursor,
    observedAt,
    ...(next < Infinity ? { next } : {}),
    rows: shown.slice(0, 500).map(({ payload, later: _, ...row }) => {
      if (!payload) return row;
      const { point, owner, machine, offered, managed } = JSON.parse(payload);
      return {
        ...row,
        question: {
          text: point.text,
          choices: point.choices,
          recommendation: point.recommendation,
          audience: point.audience,
          ...(point.media ? { media: point.media } : {}),
          owner,
          machine,
          // Their answer lets the work go on: they hold the ticket, or it was
          // taken from the shared list, for its author.
          own: owner === account || !!offered,
          managed: !!managed,
        },
      };
    }),
    more: rows.length > 500,
    projects: allowed.map((p) => p.id),
  };
}
