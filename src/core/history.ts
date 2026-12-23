import { access } from './access.js';
import {
  digest,
  one,
  list,
  ensure,
  number,
  obj,
  pick,
  slug,
  str,
  ticketId,
  verbatim,
  type Store,
  type Stmt,
} from './foundation.js';
import { addUsage, proof, specification } from './lifecycle.js';
import { checkGraph } from './tickets.js';
import { planParents } from './links.js';
import {
  intermediate,
  emptyUsage,
  joint,
  stages,
  roles,
  runCounts,
  type Actor,
  type Project,
  type EventRow,
  type TicketBody,
} from './types.js';

// The only importable unit is a single inactive ticket or a whole, inactive chain.
// Reconstruct the public fields rather than accepting a database row from a client.
function normalize(raw: unknown, a: Actor, previous: string[]) {
  const x = obj(raw),
    id = ticketId(x.id),
    data = obj(x.data);
  const created = number(x.created, 0, Number.MAX_SAFE_INTEGER);
  const updated = number(x.updated, created, Number.MAX_SAFE_INTEGER);
  const offered = data.assignee === '*' || data.offered === true;
  const t: TicketBody = specification({ ...data, assignee: offered ? '*' : a.account }, a);
  ensure(!data.claim, 409, 'Release all claims before migrating');
  t.state = pick(data.state, ['open', 'retired', 'delivered'] as const);
  if (data.workspacePlan) {
    const plan = obj(data.workspacePlan);
    const id = str(plan.id, 12),
      space = str(plan.space, 60),
      size = number(plan.size, 2, 12),
      position = number(plan.position, 1, size);
    ensure(
      /^W-[0-9A-F]{10}$/.test(id) &&
        Number.isInteger(size) &&
        Number.isInteger(position) &&
        t.design &&
        !t.bundle &&
        t.origin === 'workspace-' + id,
      409,
      'Invalid workspace plan',
    );
    t.workspacePlan = { id, space, size, position };
    ensure(!joint(t) || t.proof === 'regression', 409, 'A joint regression check is required');
  }
  if (data.point) {
    ensure(
      t.state === 'open' &&
        t.origin.startsWith('request-') &&
        obj(data.point).kind === 'request' &&
        t.assignee === '*',
    );
    t.point = { kind: 'request', text: t.criteria, choices: ['Accept', 'Decline'] };
  }
  if (data.declined && t.origin.startsWith('request-') && t.state === 'retired') t.declined = true;
  if (t.bundle) {
    t.step = number(data.step, 1, 12);
    t.steps = number(data.steps, 2, 12);
  }
  for (const key of ['questions', 'attempts', 'reviews'] as const)
    t[key] = number(data[key] ?? 0, 0, 1e9);
  addUsage(t.usage, data.usage);
  if (data.afterReply) {
    const raw = obj(data.afterReply);
    const runs = number(raw.runs, 1, Math.min(t.questions, 100)),
      partial = number(raw.partial, 0, runs);
    const usage = emptyUsage();
    addUsage(usage, raw.usage);
    ensure(
      Number.isInteger(runs) &&
        Number.isInteger(partial) &&
        (Object.keys(usage) as (keyof typeof usage)[]).every((k) => usage[k] <= t.usage[k] + 1e-8),
      400,
      'Invalid post-reply usage',
    );
    t.afterReply = { runs, partial, usage };
  }
  if (data.findings) t.findings = list(data.findings, 12, 400);
  if (data.calls) {
    const calls = obj(data.calls),
      normalized = runCounts();
    for (const k of Object.keys(normalized) as (keyof typeof normalized)[]) {
      normalized[k] = number(calls[k] ?? 0, 0, 1e9);
      ensure(Number.isInteger(normalized[k]));
    }
    t.calls = normalized;
  }
  if (data.costs) {
    const costs = obj(data.costs);
    t.costs = {};
    for (const role of roles) {
      if (costs[role] === undefined) continue;
      const cost = obj(costs[role]);
      t.costs[role] = { requests: number(cost.requests, 0, 1e9), usd: number(cost.usd, 0, 1e9) };
      const waits = number(cost.waits ?? 0, 0, t.costs[role].requests);
      ensure(Number.isInteger(t.costs[role].requests) && Number.isInteger(waits));
      if (waits) t.costs[role].waits = waits;
    }
  }
  if (data.lastAnswer) t.lastAnswer = str(data.lastAnswer, 12000);
  if (t.state === 'delivered') {
    if (data.milestones) {
      ensure(Array.isArray(data.milestones) && data.milestones.length <= 3 && !intermediate(t));
      t.milestones = data.milestones.map((raw) => {
        const m = obj(raw);
        return {
          stage: pick(m.stage, stages),
          reference: str(m.reference, 100),
          at: number(m.at, 0, updated),
          by: slug(m.by),
          ...(m.auto === true ? { auto: true as const } : {}),
        };
      });
    }
    if (data.plan) t.plan = str(data.plan, 1600);
    const e = obj(data.evidence);
    t.evidence = proof(t, e, number(e.checkedAt, 0, Number.MAX_SAFE_INTEGER), previous);
    if (e.review) t.evidence.review = str(e.review, 1600);
    if (e.approval)
      t.evidence.approval = /^auto:(checks|review|report)$/.test(String(e.approval))
        ? String(e.approval)
        : slug(e.approval);
    ensure(
      t.risk !== 'high' || (t.evidence.review && (intermediate(t) || t.evidence.approval)),
      409,
      'Missing historical review',
    );
    ensure(
      intermediate(t) ||
        t.evidence.approval ||
        (t.evidence.complete && !t.evidence.assumptions.length && t.proof !== 'visual'),
      409,
      'Missing historical approval',
    );
    t.delivery = str(data.delivery, 500);
    if (data.link) {
      t.link = str(data.link, 500);
      ensure(/^https:\/\/[^\s]+$/.test(t.link));
    }
  }
  ensure(
    Array.isArray(x.events) && x.events.length === x.rev && x.events.length > 0,
    400,
    'Incomplete history',
  );
  const events = x.events.map((v, k): EventRow => {
    const row = obj(v);
    ensure(row.rev === k + 1 && row.action !== 'migrate');
    return {
      rev: k + 1,
      at: number(row.at, 0, Number.MAX_SAFE_INTEGER),
      actor: slug(row.actor),
      device: str(row.device, 64),
      action: str(row.action, 40),
      // Kept as written: a quoted text must come out unchanged.
      detail: verbatim(row.detail, 12000),
    };
  });
  return { id, t, created, updated, events };
}
const different = 'This ID already has a different history. No data was overwritten.';
const added = `INSERT INTO events SELECT ?,json_extract(value,'$.rev'),json_extract(value,'$.at'),json_extract(value,'$.actor'),json_extract(value,'$.device'),json_extract(value,'$.action'),json_extract(value,'$.detail') FROM json_each(?)`;
/**
 * D1 takes two megabytes at most in one bound value, so a long history is
 * written by several statements of the same batch.
 */
function slices(events: EventRow[]) {
  const parts: string[] = [];
  let part: EventRow[] = [],
    size = 0;
  for (const e of events) {
    // Three bytes at most for each UTF-16 unit, escaped or not.
    const weight = 3 * e.detail.length + 600;
    if (part.length && size + weight > 900000) {
      parts.push(JSON.stringify(part));
      part = [];
      size = 0;
    }
    part.push(e);
    size += weight;
  }
  if (part.length) parts.push(JSON.stringify(part));
  return parts;
}
export async function importHistory(db: Store, a: Actor, ps: Project[], body: Record<string, unknown>) {
  ensure(a.admin && a.kind === 'device', 403, 'Only the administrator can migrate tickets');
  const project = slug(body.project);
  access(ps, project, 'manager');
  const rows = body.records;
  ensure(Array.isArray(rows) && rows.length > 0 && rows.length <= 12);
  const old: string[] = [];
  const normalized = rows.map((row) => {
    const item = normalize(row, a, old);
    if (item.t.evidence) old.push(...item.t.evidence.files);
    return item;
  });
  const first = normalized[0]!,
    last = normalized.at(-1)!;
  if (first.t.bundle) {
    const complete = first.t.state === 'delivered';
    for (const [k, { t }] of normalized.entries()) {
      ensure(
        t.bundle === last.id &&
          t.step === k + 1 &&
          t.steps === rows.length &&
          (t.state === 'delivered') === complete &&
          t.assignee === first.t.assignee &&
          t.design === first.t.design &&
          t.topic === first.t.topic,
        409,
        'Incomplete bundle',
      );
      if (k)
        ensure(
          t.depends.length === 1 && t.depends[0] === normalized[k - 1]!.id,
          409,
          'Invalid bundle order',
        );
    }
  } else ensure(rows.length === 1);
  const ids = normalized.map((x) => x.id);
  ensure(new Set(ids).size === ids.length, 409);
  const fingerprint = await digest(JSON.stringify({ project, rows }));
  const known = await db.all<{ id: string; project: string; hash: string }>(
    `SELECT t.id,t.project,e.detail AS hash FROM tickets t LEFT JOIN events e ON e.ticket=t.id AND e.action='migrate' WHERE t.id IN (SELECT value FROM json_each(?))`,
    JSON.stringify(ids),
  );
  // A ticket already imported is only ever extended, and only alone: the
  // history known here must be the beginning of the new one, and nothing may
  // have happened to the ticket in this store since.
  let grown: { rev: number; hash: string } | undefined;
  if (known.length) {
    ensure(known.length === ids.length && known.every((r) => r.project === project), 409, different);
    if (known.every((r) => r.hash === fingerprint))
      return { imported: 0, skipped: known.length, updated: 0 };
    ensure(normalized.length === 1, 409, different);
    const row = (await one<{ rev: number; created: number; action: string; detail: string }>(
      db,
      'SELECT rev,created,action,detail FROM tickets WHERE id=?',
      first.id,
    ))!;
    ensure(
      row.action === 'migrate',
      409,
      'This ticket changed here since its import. No data was overwritten.',
    );
    const stored = await db.all<EventRow>(
      'SELECT rev,at,actor,device,action,detail FROM events WHERE ticket=? AND rev<? ORDER BY rev',
      first.id,
      row.rev,
    );
    ensure(
      row.created === first.created &&
        stored.length === row.rev - 1 &&
        stored.length < first.events.length &&
        stored.every((e, k) => {
          const next = first.events[k]!;
          return (
            (['rev', 'at', 'actor', 'device', 'action'] as const).every((key) => e[key] === next[key]) &&
            // Earlier versions trimmed each event on import.
            (e.detail === next.detail || e.detail === next.detail.trim())
          );
        }),
      409,
      different,
    );
    grown = { rev: row.rev, hash: row.detail };
  }
  const plan = first.t.workspacePlan;
  if (plan) {
    // The steps before this one. A ticket being extended is already among the stored ones.
    const previous = await db.all<{ project: string; id: string; data: string }>(
      `SELECT project,id,data FROM tickets WHERE json_extract(data,'$.workspacePlan.id')=? AND (?=0 OR json_extract(data,'$.workspacePlan.position')<?) ORDER BY json_extract(data,'$.workspacePlan.position')`,
      plan.id,
      +!!grown,
      plan.position,
    );
    const ids = previous.map((p) => p.id);
    ensure(
      access(ps, project).spaces.includes(plan.space) &&
        previous.length === plan.position - 1 &&
        previous.every((p, i) => {
          const body: TicketBody = JSON.parse(p.data);
          return (
            p.project !== project &&
            body.workspacePlan?.position === i + 1 &&
            body.workspacePlan?.size === plan.size &&
            body.workspacePlan.space === plan.space &&
            body.topic === first.t.topic &&
            body.design === first.t.design
          );
        }) &&
        JSON.stringify(first.t.depends) === JSON.stringify(joint(first.t) ? ids : ids.slice(-1)),
      409,
      'Incomplete workspace plan',
    );
    if (joint(first.t) && first.t.state === 'delivered') {
      const peers = await planParents(db, ps, first.t, project);
      ensure(
        JSON.stringify(peers) === JSON.stringify(first.t.evidence?.peers),
        409,
        'Joint check revisions do not match the delivered commits',
      );
    }
  }
  await checkGraph(db, ps, { ...first.t, uses: undefined }, first.id, project);
  const batch: Stmt[] = [],
    now = Date.now();
  const logged: Stmt = [
    "INSERT INTO access_log(at,actor,action,detail) SELECT ?,?,'migrate',? WHERE changes()>0",
    now,
    a.account,
    project + ' ' + ids.join(' '),
  ];
  if (grown) {
    // Every statement carries the same guard, so the batch lands whole or not at all.
    const guard = `EXISTS(SELECT 1 FROM tickets g WHERE g.id=? AND g.rev=? AND g.action='migrate' AND g.detail=?)
      AND EXISTS(SELECT 1 FROM credentials c JOIN accounts a ON c.account=a.id WHERE c.id=? AND c.kind='device' AND c.expires>? AND a.admin=1)`;
    const held: [string, number, string, string, number] = [
      first.id,
      grown.rev,
      grown.hash,
      a.device,
      now,
    ];
    const parts = slices(first.events.slice(grown.rev - 1));
    const changed = (
      await db.batch([
        [
          `DELETE FROM events WHERE ticket=? AND rev=? AND action='migrate' AND ${guard}`,
          first.id,
          grown.rev,
          ...held,
        ],
        ...parts.map((part): Stmt => [`${added} WHERE ${guard}`, first.id, part, ...held]),
        [
          `UPDATE tickets SET updated=?,rev=?,data=?,actor=?,device=?,action='migrate',detail=? WHERE id=? AND ${guard}`,
          now,
          first.events.length + 1,
          JSON.stringify(first.t),
          a.account,
          a.label,
          fingerprint,
          first.id,
          ...held,
        ],
        logged,
      ])
    )[parts.length + 1];
    ensure(changed, 409, 'State changed. Refresh and retry.');
    return { imported: 0, skipped: 0, updated: 1 };
  }
  for (const { id, t, created, events } of normalized) {
    batch.push([
      `INSERT INTO tickets(id,project,author,created,updated,rev,data,actor,device,action,detail)
      SELECT ?,?,?,?,?,?,?,?,?, 'migrate',? WHERE EXISTS(SELECT 1 FROM credentials c JOIN accounts a ON c.account=a.id WHERE c.id=? AND c.kind='device' AND c.expires>? AND a.admin=1)`,
      id,
      project,
      a.account,
      created,
      now,
      events.length + 1,
      JSON.stringify(t),
      a.account,
      a.label,
      fingerprint,
      a.device,
      now,
    ]);
    for (const part of slices(events)) batch.push([added, id, part]);
  }
  batch.push([
    "INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,'migrate',?)",
    now,
    a.account,
    project + ' ' + ids.join(' '),
  ]);
  await db.batch(batch);
  return { imported: ids.length, skipped: 0, updated: 0 };
}
