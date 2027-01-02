import { access, paused } from './access.js';
import {
  codes,
  number,
  ensure,
  Fault,
  one,
  slug,
  ticketId,
  obj,
  str,
  sniff,
  MEDIA_BYTES,
  type Scalar,
  type Stmt,
  type Store,
} from './foundation.js';
import { evolve, specification } from './lifecycle.js';
import { inboxCondition, outstanding, planParents, validateUses } from './links.js';
import {
  active,
  finale,
  intermediate,
  joint,
  type Actor,
  type Detail,
  type Joined,
  type EventRow,
  type List,
  type Media,
  type Project,
  type Ticket,
  type TicketBody,
} from './types.js';
type RecordRow = {
  id: string;
  project: string;
  rev: number;
  created: number;
  updated: number;
  author: string;
  data: string;
};
/** What the store works out for a ticket each time it is read. */
type Computed = { blocked: number; busy: number; overlap: string | null; pulse?: number | null };
type Data = Record<string, unknown>;
const fields = 'id,project,author,created,updated,rev,data';
const conflict = 'State changed. Refresh and retry.';
const unique = 'This project already runs as many tickets as it allows';
const onHold = 'Launches are paused. Lift the pause with claude-relais admin pause --off.';
const roleFor = (kinds: string) =>
  `EXISTS(SELECT 1 FROM credentials c JOIN accounts a ON c.account=a.id WHERE c.id=? AND c.expires>? AND c.kind IN (${kinds})
 AND (a.admin=1 OR EXISTS(SELECT 1 FROM memberships m WHERE m.account=c.account AND m.project=? AND m.role=? AND m.role IN ('member','manager'))))`;
const roleCheck = roleFor("'device'");
/** What a browser session may settle on a ticket that waits for its account. */
export const decisions = ['answer', 'approve', 'correct', 'launch'];
const stateExpr = "json_extract(data,'$.state')";
const blockedExpr = `(SELECT count(*) ${outstanding})`;
// The other tickets of a project that an agent works on now. A ticket a person
// or their conversation does by hand is not one, nor a review left to a person,
// nor a claim whose device gave no sign for ten minutes: it holds no place, and
// finds its work where it left it when it comes back.
const running = `x.project=t.project AND x.id!=t.id AND json_extract(x.data,'$.state') IN ('working','review','landing')
  AND coalesce(json_extract(x.data,'$.claim.manual'),0)=0 AND json_extract(x.data,'$.point') IS NULL
  AND (coalesce(json_extract(x.data,'$.claim.watched'),0)=0 OR max(x.updated,coalesce((SELECT seen FROM activity a
    WHERE a.ticket=x.id AND a.device=json_extract(x.data,'$.claim.device') AND a.session=json_extract(x.data,'$.session')),0))>unixepoch()*1000-600000)`;
// A project is busy once those tickets fill the places it allows.
const busyExpr = `((SELECT count(*) FROM tickets x WHERE ${running})>=coalesce((SELECT parallel FROM capacity c WHERE c.project=t.project),1))`;
// One that waits for the next ticket, to land with it: nobody works on it, and
// it keeps its files for the time its device has said.
const resting = `x.project=t.project AND x.id!=t.id AND json_extract(x.data,'$.state')='landing'
  AND json_extract(x.data,'$.point.holds')=1 AND json_extract(x.data,'$.point.until')>unixepoch()*1000`;
// The files and folders of a scope, each as a prefix that ends with a slash.
const paths = (of: string) =>
  `(SELECT rtrim(substr(value,1,instr(value||':',':')-1),'/')||'/' AS p FROM json_each(${of}.data,'$.scope'))`;
// One of them that names a file or a folder this open ticket names too. A
// report changes no file, and a ticket without a scope tells nothing. Nor do
// those it starts from count, which may be left out as long as they rest.
const overlapBut = (
  left: string,
) => `CASE WHEN json_extract(t.data,'$.state')='open' AND json_extract(t.data,'$.proof')!='report' THEN (SELECT x.id FROM tickets x WHERE (${running} OR ${resting}${left})
  AND json_extract(x.data,'$.proof')!='report' AND EXISTS(SELECT 1 FROM ${paths('t')} m,${paths('x')} n
    WHERE substr(m.p,1,length(n.p))=n.p OR substr(n.p,1,length(m.p))=m.p) ORDER BY x.updated,x.id LIMIT 1) END`;
const overlapExpr = overlapBut('');
const overlapOn = overlapBut(' AND x.id NOT IN (SELECT value FROM json_each(?))');
const computed = `${blockedExpr} AS blocked, ${busyExpr} AS busy, ${overlapExpr} AS overlap, (SELECT seen FROM activity a WHERE a.ticket=t.id AND a.device=json_extract(t.data,'$.claim.device') AND a.session=json_extract(t.data,'$.session')) AS pulse`;
export async function heartbeat(db: Store, ps: Project[], a: Actor, id: string, session: unknown) {
  ensure(a.kind === 'device' && typeof session === 'string', 403);
  const project = (
    await one<{ project: string }>(db, 'SELECT project FROM tickets WHERE id=?', ticketId(id))
  )?.project;
  ensure(project, 404, 'Ticket not found');
  const perm = access(ps, project, 'member');
  const now = Date.now();
  const [changed] = await db.batch([
    [
      `INSERT OR REPLACE INTO activity(ticket,device,session,seen) SELECT id,?,?,? FROM tickets
    WHERE id=? AND json_extract(data,'$.claim.device')=? AND json_extract(data,'$.session')=? AND json_extract(data,'$.claim.watched')=1
      AND ${stateExpr} IN ('working','review','landing') AND ${roleCheck}`,
      a.device,
      session,
      now,
      id,
      a.device,
      session,
      a.device,
      now,
      project,
      perm.role,
    ],
  ]);
  ensure(changed, 409, 'Inactive claim or session');
  return { seen: now };
}
const canSee = (ps: Project[], p: string) => ps.some((v) => v.id === p);
async function visibleRows(db: Store, ps: Project[], rows: (RecordRow & Computed)[]): Promise<Ticket[]> {
  const parsed = rows.map(({ data, ...r }) => ({ ...r, ...(JSON.parse(data) as TicketBody) }));
  const ids = [...new Set(parsed.flatMap((t) => t.depends))];
  const hidden = new Map<string, NonNullable<Ticket['outside']>[number]>();
  const withdrawn = new Set<string>();
  if (ids.length) {
    for (const d of await db.all<{ id: string; project: string; state: string; point?: string }>(
      "SELECT id,project,json_extract(data,'$.state') AS state,json_extract(data,'$.point.kind') AS point FROM tickets WHERE id IN (SELECT value FROM json_each(?))",
      JSON.stringify(ids),
    )) {
      if (d.state === 'retired') withdrawn.add(d.id);
      if (!canSee(ps, d.project))
        hidden.set(
          d.id,
          d.state === 'retired'
            ? 'withdrawn'
            : d.state === 'delivered'
              ? 'delivered'
              : d.point === 'request'
                ? 'pending'
                : 'accepted',
        );
    }
  }
  return parsed.map(({ pulse, overlap, ...t }) => {
    const depends = t.depends.filter((id) => !hidden.has(id));
    const outside = t.depends.filter((id) => hidden.has(id)).map((id) => hidden.get(id)!);
    if (t.evidence?.peers) t.evidence.peers = t.evidence.peers.filter((p) => canSee(ps, p.project));
    const lastSeen = t.claim?.watched && active(t) ? Math.max(pulse ?? 0, t.updated) : undefined;
    return {
      ...t,
      ...(lastSeen ? { lastSeen, stale: Date.now() - lastSeen > 120000 } : {}),
      busy: !!t.busy,
      // Null says that nothing overlaps, and absent that nothing was compared.
      ...(t.state === 'open' ? { overlap } : {}),
      ready:
        t.state === 'open' &&
        !t.point &&
        t.started &&
        (t.notBefore ?? 0) <= Date.now() &&
        !t.busy &&
        !t.blocked &&
        !(joint(t) && outside.length),
      ...(outside.length ? { outside, ...(joint(t) ? { needsAccess: true as const } : {}) } : {}),
      hidden: t.depends.length - depends.length,
      ...(t.conditions ? { conditions: t.conditions.filter((c) => !hidden.has(c.id)) } : {}),
      ...(t.depends.some((id) => withdrawn.has(id)) ? { withdrawn: true as const } : {}),
      depends,
    };
  });
}
export async function detail(
  db: Store,
  ps: Project[],
  id: string,
  before?: string | null,
): Promise<Detail> {
  const last = before ? number(Number(before), 1, 1e9) : undefined;
  const rows = await db.all<RecordRow & Computed>(
    `SELECT ${fields}, ${computed} FROM tickets t WHERE id=?`,
    ticketId(id),
  );
  ensure(rows[0] && canSee(ps, rows[0].project), 404, 'Ticket not found');
  const ticket = (await visibleRows(db, ps, rows))[0]!;
  const events = await db.all<EventRow>(
    'SELECT rev,at,actor,device,action,detail FROM events WHERE ticket=? AND rev<=? ORDER BY rev DESC LIMIT 200',
    id,
    last ? Math.min(last - 1, ticket.rev) : ticket.rev,
  );
  const joined = await db.all<Joined>(
    'SELECT rev,n,type,name,size FROM files WHERE ticket=? AND rev BETWEEN ? AND ? ORDER BY n',
    id,
    events.at(-1)?.rev ?? 0,
    events[0]?.rev ?? 0,
  );
  const files = joined.length ? { files: joined } : {};
  if (!ticket.findings?.length) return { ticket, events, ...files };
  const keys = ticket.findings.map((_, k) => 'finding-' + ticket.id + '-' + (k + 1));
  const links = await db.all<{ id: string; origin: string }>(
    "SELECT id,json_extract(data,'$.origin') AS origin FROM tickets WHERE project=? AND json_extract(data,'$.origin') IN (SELECT value FROM json_each(?))",
    ticket.project,
    JSON.stringify(keys),
  );
  return {
    ticket,
    events,
    ...files,
    followups: Object.fromEntries(links.map((x) => [keys.indexOf(x.origin) + 1, x.id])),
  };
}
const recent = 'updated DESC,id';
export async function search(db: Store, ps: Project[], p: URLSearchParams): Promise<List> {
  const projectIds = new Set(p.getAll('project').filter(Boolean));
  const selected = ps.filter(
    (pr) =>
      (!p.get('space') || pr.spaces.includes(p.get('space')!)) &&
      (!projectIds.size || projectIds.has(pr.id)),
  );
  const where = ['project IN (SELECT value FROM json_each(?))'],
    args: Scalar[] = [JSON.stringify(selected.map((pr) => pr.id))];
  const q = p.get('q')?.trim();
  if (p.get('days') && p.get('days') !== '0') {
    const days = Number(p.get('days'));
    ensure(Number.isInteger(days) && days > 0 && days <= 3650);
    where.push('created>=?');
    args.push(Date.now() - days * 86400000);
  }
  if (p.get('since')) {
    const since = Number(p.get('since'));
    ensure(Number.isSafeInteger(since) && since >= 0, 400, 'Use a time in milliseconds');
    where.push('updated>=?');
    args.push(since);
  }
  if (q) {
    ensure(q.length < 300);
    // Each word must be found, wherever it stands: a search is typed as a
    // few keywords more often than as the exact phrase.
    for (const word of q.split(/\s+/).slice(0, 12)) {
      where.push(
        `instr(lower(t.id||' '||json_extract(data,'$.title')||' '||json_extract(data,'$.criteria')||' '||json_extract(data,'$.external')||' '||json_extract(data,'$.topic')),lower(?))>0`,
      );
      args.push(word);
    }
  }
  for (const field of ['topic', 'risk', 'route', 'assignee', 'bundle', 'workspacePlan'] as const) {
    if (p.get(field)) {
      where.push(
        "json_extract(data,'$." + (field === 'workspacePlan' ? 'workspacePlan.id' : field) + "')=?",
      );
      args.push(p.get(field));
    }
  }
  if (p.get('mine')) {
    where.push(
      "(author=? OR json_extract(data,'$.assignee')=? OR json_extract(data,'$.claim.account')=?)",
    );
    args.push(p.get('mine'), p.get('mine'), p.get('mine'));
  }
  if (p.get('inbox') === '1') where.push(inboxCondition);
  if (p.get('findings') === '1') where.push("json_array_length(data,'$.findings')>0");
  if (p.get('ready') === '1') {
    where.push(
      `${stateExpr}='open' AND json_extract(data,'$.point') IS NULL AND json_extract(data,'$.started')=1 AND coalesce(json_extract(data,'$.notBefore'),0)<=? AND ${blockedExpr}=0 AND NOT ${busyExpr}`,
    );
    args.push(Date.now());
  }
  const group = await db.all<{ state: string; count: number }>(
    `SELECT ${stateExpr} AS state,count(*) AS count FROM tickets t WHERE ${where.join(' AND ')} GROUP BY state`,
    ...args,
  );
  const counts = Object.fromEntries(group.map((r) => [r.state, r.count]));
  const state = p.get('state');
  const filtered = group.filter(
    (r) =>
      !state ||
      (state === 'active'
        ? !['delivered', 'retired'].includes(r.state)
        : state.split(',').includes(r.state)),
  );
  const total = filtered.reduce((s, r) => s + r.count, 0);
  const offset = Math.max(0, Number.parseInt(p.get('offset') ?? '0', 10) || 0),
    limit = Math.max(1, Math.min(100, Number.parseInt(p.get('limit') ?? '40', 10) || 40));
  if (!total) return { tickets: [], offset, counts, total };
  const order = p.get('workspacePlan')
    ? "json_extract(data,'$.workspacePlan.position')"
    : p.get('bundle')
      ? "json_extract(data,'$.step')"
      : p.get('order') === 'priority'
        ? "json_extract(data,'$.priority'),created,id"
        : recent;
  // The cursor of the last ticket read: the next page starts right after it,
  // whatever has moved to the top since.
  const after = /^(\d{1,15})-(R-[A-F0-9]{10})$/.exec(p.get('after') ?? '');
  ensure(after ? order === recent && !offset : !p.get('after'), 400, 'Start again without a cursor');
  if (after) {
    where.push('(updated<? OR (updated=? AND id>?))');
    args.push(Number(after[1]), Number(after[1]), after[2]!);
  }
  // The page is chosen first. Only its tickets are then read whole and
  // compared with the others.
  const rows = await db.all<RecordRow & Computed>(
    `SELECT ${fields},${computed} FROM tickets t WHERE id IN (
      SELECT id FROM tickets t WHERE ${where.join(' AND ')} AND ${stateExpr} IN (SELECT value FROM json_each(?))
      ORDER BY ${order} LIMIT ? OFFSET ?) ORDER BY ${order}`,
    ...args,
    JSON.stringify(filtered.map((r) => r.state)),
    limit + 1,
    offset,
  );
  const end = rows.length > limit && order === recent ? rows[limit - 1] : undefined;
  return {
    tickets: await visibleRows(db, ps, rows.slice(0, limit)),
    total,
    offset,
    counts,
    ...(end ? { next: end.updated + '-' + end.id } : {}),
  };
}
export async function checkGraph(db: Store, ps: Project[], t: TicketBody, id: string, project: string) {
  await validateUses(db, ps, t, project);
  if (t.assignee !== '*')
    ensure(
      await one(
        db,
        `SELECT 1 FROM accounts a WHERE id=? AND (admin=1 OR EXISTS(SELECT 1 FROM memberships m WHERE m.account=a.id AND project=? AND role IN ('manager','member')))`,
        t.assignee,
        project,
      ),
      400,
      'The assignee lacks permission to work on this project',
    );
  if (t.depends.length) {
    const dep = JSON.stringify(t.depends);
    const links = await db.all<{ project: string; bundle?: string; step?: number; steps?: number }>(
      "SELECT project,json_extract(data,'$.bundle') AS bundle,json_extract(data,'$.step') AS step,json_extract(data,'$.steps') AS steps FROM tickets WHERE id IN (SELECT value FROM json_each(?))",
      dep,
    );
    ensure(
      links.length === t.depends.length && links.every((p) => canSee(ps, p.project)),
      404,
      'Inaccessible dependency',
    );
    ensure(
      links.every((p) => !intermediate(p) || p.bundle === t.bundle),
      409,
      'Use the final ticket ID of the bundle',
    );
    const cycle = await one(
      db,
      `WITH RECURSIVE tree(v) AS (SELECT value FROM json_each(?) UNION SELECT j.value FROM tree r JOIN tickets t ON t.id=r.v JOIN json_each(t.data,'$.depends') j)
    SELECT 1 FROM tree WHERE v=? LIMIT 1`,
      dep,
      id,
    );
    ensure(!cycle, 409, 'Circular dependency');
  }
}
// Each stage is a real ticket. A single INSERT creates the immutable chain or none of it.
export async function createBundle(db: Store, ps: Project[], a: Actor, b: Data) {
  ensure(a.kind === 'device', 403);
  const project = slug(b.project);
  const perm = access(ps, project, 'member');
  const design = str(b.design, 4000),
    topic = str(b.topic, 100),
    now = Date.now();
  ensure(
    Array.isArray(b.tasks) && b.tasks.length >= 2 && b.tasks.length <= 12,
    400,
    'A bundle contains 2 to 12 tickets',
  );
  const ids = b.tasks.map(() => 'R-' + codes(5).toUpperCase()),
    bundle = ids.at(-1)!;
  const rows = b.tasks.map((v, i) => {
    const task = obj(v);
    ensure(
      !task.depends && !task.conditions && !task.assignee && !task.bundle && !task.route,
      400,
      'The bundle defines step dependencies and the assignee',
    );
    const t = specification(
      {
        proof: 'command',
        ...task,
        design,
        topic,
        bundle,
        origin: 'bundle-' + bundle,
        depends: i ? [ids[i - 1]] : b.depends,
      },
      a,
    );
    return { id: ids[i], data: { ...t, step: i + 1, steps: ids.length } };
  });
  const version = (await one<{ version: number }>(db, 'SELECT version FROM clock WHERE id=1'))!.version;
  await checkGraph(db, ps, rows[0]!.data, ids[0]!, project);
  for (const row of rows.slice(1)) await validateUses(db, ps, row.data, project);
  const [count] = await db.batch([
    [
      `INSERT INTO tickets(id,project,author,created,updated,data,actor,device,action,detail)
    SELECT json_extract(value,'$.id'),?,?,?,?,json_extract(value,'$.data'),?,?,'create',json_extract(value,'$.data.title')
    FROM json_each(?) WHERE (SELECT version FROM clock WHERE id=1)=? AND ${roleCheck}`,
      project,
      a.account,
      now,
      now,
      a.account,
      a.label,
      JSON.stringify(rows),
      version,
      a.device,
      now,
      project,
      perm.role,
    ],
  ]);
  ensure(count, 409, conflict);
  return search(db, ps, new URLSearchParams({ bundle }));
}
async function attachSeriesProof(db: Store, t: TicketBody, b: Data) {
  const rows = await db.all<{ id: string; data: string }>(
    "SELECT id,data FROM tickets WHERE json_extract(data,'$.bundle')=? AND json_extract(data,'$.step')<? ORDER BY json_extract(data,'$.step')",
    t.bundle!,
    t.step!,
  );
  ensure(rows.length === t.steps! - 1, 409, 'Incomplete bundle');
  const assumptions: string[] = [],
    scope: string[] = [];
  for (const row of rows) {
    const stage = JSON.parse(row.data) as TicketBody;
    ensure(stage.state === 'delivered' && stage.evidence, 409, 'Incomplete step');
    if (stage.risk === 'high') b.high = true;
    if (stage.proof === 'visual' || !stage.evidence.complete) b.complete = false;
    for (const note of stage.evidence.assumptions)
      assumptions.push((row.id + ' · ' + note).slice(0, 400));
    scope.push(...stage.evidence.files);
  }
  ensure(!b.assumptions || (Array.isArray(b.assumptions) && b.assumptions.length <= 8));
  b.assumptions = [...assumptions, ...((b.assumptions ?? []) as unknown[])];
  return scope;
}
export async function change(
  db: Store,
  ps: Project[],
  a: Actor,
  action: string,
  b: Data,
  existing?: string,
  at = Date.now(),
): Promise<Detail> {
  const browser = a.kind === 'web';
  ensure(!browser || (existing && decisions.includes(action)), 403, 'The dashboard is read-only');
  // Only the local demo supplies an event time. Always evaluate credentials
  // against the real clock, independently of the timeline being illustrated.
  const now = Date.now();
  const version = (await one<{ version: number }>(db, 'SELECT version FROM clock WHERE id=1'))!.version;
  // Only an explicit member action turns an observation into a draft. The
  // clock guard below also serializes two simultaneous conversions.
  const follow = action === 'follow' && existing;
  if (follow) {
    const source = await detail(db, ps, follow);
    const t = source.ticket;
    access(ps, t.project, 'member');
    ensure(
      t.rev === b.rev && t.state === 'delivered',
      409,
      'Deliver the source ticket before opening a follow-up.',
    );
    const index = number(b.index, 1, 12);
    const item = t.findings?.[index - 1];
    ensure(item && Number.isInteger(index), 404, 'Finding not found');
    const linked = source.followups?.[index];
    ensure(!linked, 409, 'Already tracked by ' + linked);
    b = {
      project: t.project,
      title: b.title ?? item.slice(0, 180),
      criteria: b.criteria,
      proof: b.proof ?? 'command',
      scope: b.scope,
      topic: t.topic,
      origin: 'finding-' + t.id + '-' + index,
      depends: [t.bundle ?? t.id],
    };
    existing = undefined;
  }
  const id = existing ? ticketId(existing) : 'R-' + codes(5).toUpperCase();
  let count: number | undefined;
  try {
    if (!existing) {
      const project = slug(b.project);
      const perm = access(ps, project, 'member');
      const t = specification(b, a);
      ensure(follow || !t.origin.startsWith('finding-'), 400, 'Use follow for a finding');
      ensure(!t.bundle, 400, 'Use the bundle command');
      ensure(
        t.assignee === a.account || perm.role === 'manager',
        403,
        'Only a manager can assign tickets',
      );
      await checkGraph(db, ps, t, id, project);
      [count] = await db.batch([
        [
          `INSERT INTO tickets(id,project,author,created,updated,data,actor,device,action,detail) SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT version FROM clock WHERE id=1)=? AND ${roleCheck}`,
          id,
          project,
          a.account,
          at,
          at,
          JSON.stringify(t),
          a.account,
          a.label,
          'create',
          t.title,
          version,
          a.device,
          now,
          project,
          perm.role,
        ],
      ]);
    } else {
      const row = await one<RecordRow>(db, 'SELECT ' + fields + ' FROM tickets WHERE id=?', id);
      ensure(row && canSee(ps, row.project), 404, 'Ticket not found');
      const perm = access(ps, row.project, 'member');
      ensure(b.rev === row.rev, 409, conflict);
      const t: TicketBody = JSON.parse(row.data);
      const prior = action === 'submit' && finale(t) ? await attachSeriesProof(db, t, b) : [];
      const shown = !!t.point?.media?.length;
      const joined = speaks.includes(action) ? await chosen(db, id, a, b.files) : [];
      if (action === 'ask') b = { ...b, media: await bound(db, id, b.media) };
      const detailText = evolve(
        t,
        action,
        b,
        a,
        row.author,
        perm.role === 'manager',
        at,
        prior,
        perm.questions ?? 2,
        perm.approval,
      );
      if (
        joint(t) &&
        ['claim', 'resume', 'submit', 'approve', 'land', 'published', 'merged'].includes(action)
      ) {
        const peers = await planParents(db, ps, t, row.project);
        if (action === 'submit')
          ensure(
            JSON.stringify(t.evidence?.peers) === JSON.stringify(peers),
            409,
            'Joint check revisions do not match the delivered commits',
          );
      }
      if (action === 'edit') await checkGraph(db, ps, t, id, row.project);
      if (action === 'claim' || action === 'resume') {
        ensure(!(await paused(db)), 409, onHold);
        await validateUses(db, ps, t, row.project);
        const block = await one<{ blocked: number }>(
          db,
          `SELECT ${blockedExpr} AS blocked FROM tickets t WHERE id=?`,
          id,
        );
        ensure(!block?.blocked, 409, 'Dependencies must be delivered first');
        if (t.bundle && t.step! > 1) {
          const previous = await one<{ device: string }>(
            db,
            "SELECT json_extract(data,'$.stageDevice') AS device FROM tickets WHERE id=?",
            t.depends[0]!,
          );
          ensure(previous?.device === a.device, 403, 'Continue on the device that owns the bundle');
        }
      }
      // An agent that starts or goes on needs a free place in its project. A
      // finished commit that only has to land takes none.
      const admission = action === 'claim' || action === 'resume';
      const admitted = admission && t.state !== 'landing' && !t.claim?.manual;
      if (admitted) {
        const full = await one<{ busy: number }>(
          db,
          `SELECT ${busyExpr} AS busy FROM tickets t WHERE id=?`,
          id,
        );
        ensure(!full?.busy, 409, unique);
      }
      // Started by itself, never beside a ticket that changes the same files.
      // Asked for by name, it starts all the same.
      const alone = action === 'claim' && b.auto === true;
      const on = JSON.stringify(t.on ?? []);
      if (alone) {
        const other = await one<{ id: string | null }>(
          db,
          `SELECT ${overlapOn} AS id FROM tickets t WHERE id=?`,
          on,
          id,
        );
        ensure(!other?.id, 409, 'Another ticket changes the same files: ' + other?.id);
      }
      ensure(JSON.stringify(t).length < 120000, 400, 'Ticket too long');
      // Only a graph edit needs an unchanged global snapshot. On claim/resume,
      // the revision pins the ticket and its dependency list. Check the parents
      // atomically with the write, so independent projects can start together.
      // The place and the files are checked again with the write: two starts
      // cannot share the last one.
      const ready =
        (admission ? ` AND ${blockedExpr}=0 AND (SELECT paused FROM installation WHERE id=1)=0` : '') +
        (admitted ? ` AND NOT ${busyExpr}` : '') +
        (alone ? ` AND (${overlapOn}) IS NULL` : '');
      // A ticket keeps the attachments of its pending question only. They go
      // with this write, and only if this write is the one that landed.
      const keep = t.point?.media?.map((m) => m.n) ?? [];
      const sweep: Stmt[] =
        action === 'ask' || (shown && !keep.length)
          ? [
              [
                'DELETE FROM media WHERE ticket=? AND n NOT IN (SELECT value FROM json_each(?)) AND (SELECT data FROM tickets WHERE id=?)=?',
                id,
                JSON.stringify(keep),
                id,
                JSON.stringify(t),
              ],
            ]
          : [];
      [count] = await db.batch([
        [
          `UPDATE tickets AS t SET updated=?,rev=rev+1,data=?,actor=?,device=?,action=?,detail=? WHERE id=? AND rev=? AND (?=0 OR (SELECT version FROM clock WHERE id=1)=?) AND ${browser ? roleFor("'device','web'") : roleCheck}${ready}`,
          at,
          JSON.stringify(t),
          a.account,
          a.label,
          action,
          detailText,
          id,
          row.rev,
          +(
            action === 'edit' ||
            (admission && !!t.uses?.length) ||
            (joint(t) &&
              ['claim', 'resume', 'submit', 'approve', 'land', 'published', 'merged'].includes(action))
          ),
          version,
          a.device,
          now,
          row.project,
          perm.role,
          ...(alone ? [on] : []),
        ],
        ...sweep,
        // Shown by this entry of the history, if this write is the one that landed.
        ...(joined.length
          ? [
              [
                'UPDATE files SET rev=? WHERE ticket=? AND n IN (SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM tickets WHERE id=? AND rev=? AND actor=? AND action=? AND detail=?)',
                row.rev + 1,
                id,
                JSON.stringify(joined),
                id,
                row.rev + 1,
                a.account,
                action,
                detailText,
              ] as Stmt,
            ]
          : []),
      ]);
    }
  } catch (e) {
    if (String(e).includes('UNIQUE constraint failed')) throw new Fault(409, unique);
    throw e;
  }
  ensure(count, 409, conflict);
  return detail(db, ps, id);
}

/** The attachments a question names, as stored for its ticket. */
async function bound(db: Store, id: string, wanted: unknown): Promise<Media[]> {
  if (wanted === undefined) return [];
  ensure(
    Array.isArray(wanted) && wanted.length <= 7 && new Set(wanted).size === wanted.length,
    400,
    'List the attachments by number',
  );
  const rows = await db.all<Media>('SELECT n,type,name,size FROM media WHERE ticket=? ORDER BY n', id);
  const chosen = rows.filter((r) => wanted.includes(r.n));
  ensure(chosen.length === wanted.length, 400, 'Upload each attachment before asking');
  const sounds = chosen.filter((m) => m.type.startsWith('audio/')).length;
  ensure(
    sounds <= 1 && chosen.length - sounds <= 6,
    400,
    'A question shows at most six images and one sound',
  );
  return chosen;
}
/** The actions by which a person speaks, and may show a file. */
const speaks = ['answer', 'correct', 'note'];
/** The files an answer, a correction or a note names, sent by its author and not shown yet. */
async function chosen(db: Store, id: string, a: Actor, wanted: unknown): Promise<number[]> {
  if (wanted === undefined) return [];
  ensure(
    Array.isArray(wanted) && wanted.length <= 7 && new Set(wanted).size === wanted.length,
    400,
    'List the files by number, seven at most',
  );
  const rows = await db.all<{ n: number }>(
    'SELECT n FROM files WHERE ticket=? AND account=? AND rev IS NULL',
    id,
    a.account,
  );
  const found = rows.map((r) => r.n).filter((n) => wanted.includes(n));
  ensure(found.length === wanted.length, 400, 'Upload each file first');
  return found;
}
/** Name, type and bytes of an uploaded image or sound, once checked. */
function upload(b: Data): Omit<Media, 'n'> & { data: string } {
  const name = str(b.name ?? 'attachment', 120);
  ensure(!/[\\/"]/.test(name), 400, 'Give a file name without its folder');
  const data = b.data;
  ensure(
    typeof data === 'string' &&
      data.length % 4 === 0 &&
      data.length <= Math.ceil(MEDIA_BYTES / 3) * 4 &&
      /^[A-Za-z0-9+/]*={0,2}$/.test(data),
    400,
    'Expected base64 data of at most 1 MB',
  );
  const size = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  ensure(size > 0 && size <= MEDIA_BYTES, 400, 'Expected base64 data of at most 1 MB');
  const type = sniff(Uint8Array.from(atob(data.slice(0, 24)), (c) => c.charCodeAt(0)));
  ensure(type, 415, 'Attach a PNG, JPEG, WebP or GIF image, or an MP3, OGG or WAV sound');
  return { type, name, size, data };
}
/** Keeps a file for the next answer, correction or note of its author. */
export async function join(db: Store, ps: Project[], a: Actor, id: string, b: Data): Promise<Media> {
  const { type, name, size, data } = upload(b);
  const row = await one<{ project: string }>(db, 'SELECT project FROM tickets WHERE id=?', ticketId(id));
  ensure(row && canSee(ps, row.project), 404, 'Ticket not found');
  const perm = access(ps, row.project, 'member');
  const now = Date.now();
  const browser = a.kind === 'web';
  const stored = await db.batch([
    // Sent, then never shown: the person changed their mind.
    ['DELETE FROM files WHERE ticket=? AND rev IS NULL AND created<?', id, now - 86400000],
    [
      `INSERT INTO files(ticket,n,account,created,type,name,size,data)
    SELECT id,(SELECT coalesce(max(n),0)+1 FROM files WHERE ticket=t.id),?,?,?,?,?,? FROM tickets t
    WHERE id=? AND (SELECT coalesce(max(n),0) FROM files WHERE ticket=t.id)<40 AND ${browser ? roleFor("'device','web'") : roleCheck}`,
      a.account,
      now,
      type,
      name,
      size,
      data,
      id,
      a.device,
      now,
      row.project,
      perm.role,
    ],
  ]);
  ensure(stored[1], 409, 'This ticket already holds 40 files. Give a link instead.');
  const last = await one<{ n: number }>(
    db,
    'SELECT max(n) AS n FROM files WHERE ticket=? AND account=? AND created=? AND name=? AND size=?',
    id,
    a.account,
    now,
    name,
    size,
  );
  return { n: last!.n, type, name, size };
}
/** Stores an image or a sound for the next question of a ticket being worked on. */
export async function attach(db: Store, ps: Project[], a: Actor, id: string, b: Data): Promise<Media> {
  ensure(a.kind === 'device', 403, 'The dashboard is read-only');
  const n = number(b.n, 1, 7);
  ensure(Number.isInteger(n), 400, 'Number the attachment from 1 to 7');
  const { type, name, size, data } = upload(b);
  const row = await one<{ project: string }>(db, 'SELECT project FROM tickets WHERE id=?', ticketId(id));
  ensure(row && canSee(ps, row.project), 404, 'Ticket not found');
  const perm = access(ps, row.project, 'member');
  const [stored] = await db.batch([
    [
      `INSERT INTO media(ticket,n,type,name,size,data) SELECT id,?,?,?,?,? FROM tickets
    WHERE id=? AND json_extract(data,'$.claim.device')=? AND ${stateExpr}='working' AND ${roleCheck}
    ON CONFLICT(ticket,n) DO UPDATE SET type=excluded.type,name=excluded.name,size=excluded.size,data=excluded.data`,
      n,
      type,
      name,
      size,
      data,
      id,
      a.device,
      a.device,
      Date.now(),
      row.project,
      perm.role,
    ],
  ]);
  ensure(stored, 409, 'Only the device working on a ticket attaches to its question');
  return { n, type, name, size };
}
/** One attachment of a ticket the reader can see, with its bytes in base64. */
export async function media(db: Store, ps: Project[], id: string, n: number, table: 'media' | 'files') {
  const row = await one<Media & { project: string; data: string }>(
    db,
    `SELECT t.project,m.n,m.type,m.name,m.size,m.data FROM ${table} m JOIN tickets t ON t.id=m.ticket WHERE m.ticket=? AND m.n=?`,
    ticketId(id),
    n,
  );
  ensure(row && canSee(ps, row.project), 404, 'Attachment not found');
  const { project: _, ...found } = row;
  return found;
}
