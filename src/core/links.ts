import { access } from './access.js';
import { ensure, one, slug, str, type Store } from './foundation.js';
import {
  joint,
  type Actor,
  type InterfaceCard,
  type Peer,
  type Project,
  type TicketBody,
} from './types.js';

export const graphVersion = async (db: Store) =>
  (await one<{ version: number }>(db, 'SELECT version FROM clock WHERE id=1'))!.version;
export const deviceCheck = `EXISTS (SELECT 1 FROM credentials WHERE id=? AND account=? AND kind='device' AND expires>?)`;
export const conflict = 'State changed. Refresh and retry.';
export const dependencyWithdrawn = `EXISTS (SELECT 1 FROM json_each(t.data,'$.depends') d JOIN tickets p ON p.id=d.value WHERE json_extract(p.data,'$.state')='retired')`;
export const outstanding = `FROM json_each(t.data,'$.depends') d LEFT JOIN tickets p ON p.id=d.value
  WHERE p.id IS NULL OR json_extract(p.data,'$.state')!='delivered'
    OR EXISTS (SELECT 1 FROM json_each(t.data,'$.conditions') c
      WHERE json_extract(c.value,'$.id')=d.value
      AND NOT (json_extract(c.value,'$.stage')='merged' AND json_extract(p.data,'$.link') IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM json_each(p.data,'$.milestones') m
        WHERE json_extract(m.value,'$.stage')=json_extract(c.value,'$.stage')))`;
export const noPendingDependencies = `NOT EXISTS (SELECT 1 ${outstanding})`;
/** A request its device still watches asks nothing of anyone. */
export const pending = `(json_extract(t.data,'$.point') IS NOT NULL
  AND coalesce(json_extract(t.data,'$.point.until'),0)<=unixepoch()*1000)`;
export const inboxCondition = `(${pending}
  OR (json_extract(t.data,'$.state')='paused' AND json_extract(t.data,'$.point') IS NULL AND json_extract(t.data,'$.lastAnswer') IS NOT NULL)
  OR (json_extract(t.data,'$.state') IN ('open','paused') AND json_array_length(t.data,'$.depends')>0
    AND (${dependencyWithdrawn} OR (json_extract(t.data,'$.waitingOnRequest')=1 AND ${noPendingDependencies}))))`;
export type Data = Record<string, unknown>;

const activeShare = `EXISTS(SELECT 1 FROM projects p,json_each(p.spaces) ws WHERE p.id=i.consumer AND ws.value=i.space)
 AND EXISTS(SELECT 1 FROM projects p,json_each(p.spaces) ws WHERE p.id=i.provider AND ws.value=i.space)`;
// Requesting a named card yields no provider-specific metadata until both
// endpoints have a current shared space. Readers need no repository access.
export async function cards(db: Store, ps: Project[], consumer: string, providers?: string[]) {
  access(ps, slug(consumer));
  const result = await db.all<InterfaceCard>(
    `SELECT provider,consumer,space,contract,requests,version FROM interfaces i WHERE consumer=? AND contract!='' AND ${activeShare}
    AND (? IS NULL OR provider IN (SELECT value FROM json_each(?))) ORDER BY provider LIMIT 100`,
    consumer,
    providers ? 1 : null,
    JSON.stringify(providers ?? []),
  );
  return result.map((row) => ({ ...row, requests: !!row.requests }));
}
export async function interfaceFor(db: Store, ps: Project[], provider: string, consumer: string) {
  access(ps, slug(provider), 'manager');
  const current = await one<InterfaceCard>(
    db,
    'SELECT provider,consumer,space,contract,requests,version FROM interfaces WHERE provider=? AND consumer=?',
    provider,
    slug(consumer),
  );
  return current ? { ...current, requests: !!current.requests } : { version: 0, provider, consumer };
}
export async function publishCard(db: Store, ps: Project[], a: Actor, b: Data) {
  const version = await graphVersion(db);
  const provider = slug(b.provider),
    consumer = slug(b.consumer),
    space = str(b.space, 60);
  const project = access(ps, provider, 'manager');
  const revoke = b.revoke === true;
  ensure(a.kind === 'device' && provider !== consumer, 403);
  if (!revoke)
    ensure(
      project.spaces.includes(space) && access(ps, consumer).spaces.includes(space),
      403,
      'A common workspace is required',
    );
  const previous = await interfaceFor(db, ps, provider, consumer);
  ensure(previous.version === b.version && (!revoke || previous.version > 0), 409, conflict);
  const contract = revoke ? '' : str(b.contract, 1200);
  const now = Date.now();
  const [changed] = await db.batch([
    [
      `INSERT INTO interfaces(provider,consumer,space,contract,requests,version,author,updated)
      SELECT ?,?,?,?,?,?,?,? WHERE (SELECT version FROM clock WHERE id=1)=? AND ${deviceCheck}
      AND EXISTS(SELECT 1 FROM accounts a WHERE a.id=? AND (a.admin=1 OR EXISTS(
        SELECT 1 FROM memberships m WHERE m.account=a.id AND m.project=? AND m.role='manager')))
      ON CONFLICT(provider,consumer) DO UPDATE SET space=excluded.space,contract=excluded.contract,requests=excluded.requests,
        version=excluded.version,author=excluded.author,updated=excluded.updated WHERE interfaces.version=?`,
      provider,
      consumer,
      space,
      contract,
      +(!revoke && b.requests === true),
      previous.version + 1,
      a.account,
      now,
      version,
      a.device,
      a.account,
      now,
      a.account,
      provider,
      previous.version,
    ],
  ]);
  ensure(changed, 409, conflict);
  return { version: previous.version + 1, provider, consumer, revoked: revoke };
}
export async function validateUses(db: Store, ps: Project[], t: TicketBody, project: string) {
  if (!t.uses?.length) return;
  const shared = await cards(db, ps, project, t.uses);
  ensure(
    shared.length === t.uses.length &&
      shared.every((c) => !t.workspacePlan || t.workspacePlan.space === c.space),
    409,
    'A required interface is unavailable',
  );
}

// The store verifies that the final regression ran against the exact delivered
// revisions, in order. Never accept caller-supplied project paths or commands.
export async function planParents(db: Store, ps: Project[], t: TicketBody, project: string) {
  if (!joint(t)) return [];
  const plan = t.workspacePlan!;
  const rows = await db.all<Peer & { id: string; state: string }>(
    `SELECT id,project,json_extract(data,'$.state') AS state,json_extract(data,'$.evidence.sha') AS sha
       FROM tickets WHERE json_extract(data,'$.workspacePlan.id')=?
         AND json_extract(data,'$.workspacePlan.position')<? ORDER BY json_extract(data,'$.workspacePlan.position')`,
    plan.id,
    plan.size,
  );
  ensure(
    rows.length === plan.size - 1 &&
      t.depends.length === rows.length &&
      rows.every((p, i) => p.id === t.depends[i] && p.state === 'delivered' && p.sha),
    409,
    'Deliver all workspace steps first',
  );
  ensure(
    [project, ...rows.map((p) => p.project)].every((id) =>
      ps.some((p) => p.id === id && p.spaces.includes(plan.space)),
    ),
    403,
    'The final check requires access to every project in the plan',
  );
  return rows.map(({ project, sha }) => ({ project, sha }));
}
