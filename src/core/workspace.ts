import { access } from './access.js';
import { codes, ensure, obj, one, slug, str, ticketId, type Store } from './foundation.js';
import { specification } from './lifecycle.js';
import { cards, conflict, deviceCheck, graphVersion, type Data } from './links.js';
import { checkGraph, detail, search } from './tickets.js';
import type { Actor, Project, TicketBody } from './types.js';

const currentWriters = `EXISTS (SELECT 1 FROM accounts a WHERE a.id=? AND (a.admin=1 OR NOT EXISTS (
 SELECT 1 FROM json_each(?) p WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.account=a.id AND m.project=p.value AND m.role IN ('member','manager')))))`;
const freshId = () => 'R-' + codes(5).toUpperCase();

// One real ticket per repository. Unlike a single-project bundle, every
// intermediate commit lands independently and needs its own delivery checks.
export async function createWorkspacePlan(db: Store, ps: Project[], a: Actor, b: Data) {
  ensure(a.kind === 'device', 403);
  const version = await graphVersion(db);
  const space = str(b.space, 60),
    topic = str(b.topic, 100),
    design = str(b.design, 1600);
  ensure(
    Array.isArray(b.tasks) && b.tasks.length >= 2 && b.tasks.length <= 12,
    400,
    'A workspace plan needs 2 to 12 projects',
  );
  const id = 'W-' + codes(5).toUpperCase(),
    size = b.tasks.length,
    ids = b.tasks.map(freshId);
  const rows = b.tasks.map((item, i) => {
    const task = obj(item),
      project = slug(task.project);
    ensure(access(ps, project, 'member').spaces.includes(space), 403, 'A common workspace is required');
    const t = specification(
      {
        title: task.title,
        criteria: task.criteria,
        scope: task.scope,
        risk: task.risk,
        keepTests: task.keepTests,
        uses: task.uses,
        topic,
        design,
        origin: 'workspace-' + id,
        proof: i === size - 1 ? 'regression' : (task.proof ?? 'command'),
        depends: i === size - 1 ? ids.slice(0, i) : ids.slice(Math.max(0, i - 1), i),
      },
      a,
    );
    t.workspacePlan = { id, space, position: i + 1, size };
    return { project, id: ids[i]!, data: t };
  });
  const targets = rows.map((t) => t.project);
  ensure(new Set(targets).size === size, 400, 'Choose one ticket per project');
  for (const row of rows) await checkGraph(db, ps, { ...row.data, depends: [] }, row.id, row.project);
  const now = Date.now();
  const [changed] = await db.batch([
    [
      `INSERT INTO tickets(id,project,author,created,updated,data,actor,device,action,detail)
       SELECT json_extract(value,'$.id'),json_extract(value,'$.project'),?,?,?,json_extract(value,'$.data'),?,?,'create',json_extract(value,'$.data.title')
       FROM json_each(?) WHERE (SELECT version FROM clock WHERE id=1)=? AND ${deviceCheck} AND ${currentWriters}`,
      a.account,
      now,
      now,
      a.account,
      a.label,
      JSON.stringify(rows),
      version,
      a.device,
      a.account,
      now,
      a.account,
      JSON.stringify(targets),
    ],
  ]);
  ensure(changed, 409, conflict);
  return search(db, ps, new URLSearchParams({ workspacePlan: id }));
}

// A request crosses the project boundary once, with an explicit public
// brief. The ticket ID, local topic, notes, question, answers, claim, and
// device name stay in the source project. No execution rights are conferred.
export async function createRequest(db: Store, ps: Project[], a: Actor, b: Data) {
  ensure(a.kind === 'device', 403);
  const version = await graphVersion(db),
    source = ticketId(b.id),
    target = slug(b.project);
  const row = await one<{ data: string; project: string; rev: number; author: string }>(
    db,
    'SELECT data,project,rev,author FROM tickets WHERE id=?',
    source,
  );
  ensure(row, 404, 'Ticket not found');
  const perm = access(ps, row.project, 'member');
  ensure(target !== row.project, 400, 'Choose a different project for the request');
  const t: TicketBody = JSON.parse(row.data);
  ensure(
    t.claim ? t.claim.account === a.account : row.author === a.account || perm.role === 'manager',
    403,
  );
  ensure(t.point?.audience !== 'manager' || perm.role === 'manager', 403);
  ensure(row.rev === b.rev, 409, conflict);
  ensure(
    !t.workspacePlan &&
      !t.bundle &&
      !t.waitingOnRequest &&
      t.depends.length < 16 &&
      ((t.state === 'open' && !t.point) ||
        (t.state === 'waiting' && t.point?.kind === 'question') ||
        (t.state === 'paused' && t.point?.kind === 'pause')),
    409,
    'Choose a draft or a ticket stopped on a question',
  );
  const shared = (await cards(db, ps, row.project, [target]))[0];
  const direct = ps.find(
    (p) => p.id === target && p.role !== 'reader' && p.spaces.includes(str(b.space, 60)),
  );
  ensure(
    perm.spaces.includes(str(b.space, 60)) && (direct || (shared?.requests && shared.space === b.space)),
    403,
    'No request channel to this project',
  );
  const id = freshId(),
    now = Date.now();
  const request = specification(
    {
      title: b.title,
      criteria: str(b.criteria, 1200),
      topic: str(b.topic ?? 'Requests', 100),
      scope: b.scope,
      assignee: '*',
      origin: 'request-' + row.project,
      proof: 'command',
    },
    a,
  );
  request.point = { kind: 'request', text: request.criteria, choices: ['Accept', 'Decline'] };
  t.depends.push(id);
  if (t.state !== 'open') {
    if (t.point?.kind === 'question' && b.resume === true && t.claim?.account === a.account)
      t.resumeRequested = true;
    t.state = 'paused';
    t.waitingOnRequest = true;
    delete t.point;
    delete t.lastAnswer;
  }
  const [created, linked] = await db.batch([
    [
      `INSERT INTO tickets(id,project,author,created,updated,data,actor,device,action,detail)
     SELECT ?,?,?,?,?,?,?,'Relais','create',? WHERE (SELECT version FROM clock WHERE id=1)=? AND ${deviceCheck} AND ${currentWriters}`,
      id,
      target,
      a.account,
      now,
      now,
      JSON.stringify(request),
      a.account,
      request.title,
      version,
      a.device,
      a.account,
      now,
      a.account,
      JSON.stringify([row.project, ...(direct ? [target] : [])]),
    ],
    [
      `UPDATE tickets SET updated=?,rev=rev+1,data=?,actor=?,device=?,action='request',detail=?
     WHERE id=? AND rev=? AND EXISTS(SELECT 1 FROM tickets WHERE id=?)`,
      now,
      JSON.stringify(t),
      a.account,
      a.label,
      target,
      source,
      row.rev,
      id,
    ],
  ]);
  ensure(created && linked, 409, conflict);
  return {
    source: (await detail(db, ps, source)).ticket,
    ...(ps.some((p) => p.id === target) ? { target: id } : {}),
  };
}
