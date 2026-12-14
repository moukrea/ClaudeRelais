import { access } from './access.js';
import {
  digest,
  list,
  ensure,
  number,
  obj,
  pick,
  slug,
  str,
  ticketId,
  type Store,
  type Stmt,
} from './foundation.js';
import { addUsage, proof, specification } from './lifecycle.js';
import { checkGraph } from './tickets.js';
import {
  intermediate,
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
  const t: TicketBody = specification({ ...data, assignee: data.assignee === '*' ? '*' : a.account }, a);
  ensure(!data.claim, 409, 'Terminer les prises avant la migration');
  t.state = pick(data.state, ['open', 'retired', 'delivered'] as const);
  if (t.bundle) {
    t.step = number(data.step, 1, 12);
    t.steps = number(data.steps, 2, 12);
  }
  for (const key of ['questions', 'attempts', 'reviews'] as const)
    t[key] = number(data[key] ?? 0, 0, 1e9);
  addUsage(t.usage, data.usage);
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
  if (data.lastAnswer) t.lastAnswer = str(data.lastAnswer, 1600);
  if (t.state === 'delivered') {
    if (data.plan) t.plan = str(data.plan, 1600);
    const e = obj(data.evidence);
    t.evidence = proof(t, e, number(e.checkedAt, 0, Number.MAX_SAFE_INTEGER), previous);
    if (e.review) t.evidence.review = str(e.review, 1600);
    if (e.approval) t.evidence.approval = slug(e.approval);
    ensure(
      t.risk !== 'high' || (t.evidence.review && (intermediate(t) || t.evidence.approval)),
      409,
      'Revue historique manquante',
    );
    ensure(
      intermediate(t) ||
        t.evidence.approval ||
        (t.evidence.complete && !t.evidence.assumptions.length && t.proof !== 'visual'),
      409,
      'Validation historique manquante',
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
    'Historique incomplet',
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
      detail: str(row.detail, 3000, 0),
    };
  });
  return { id, t, created, updated, events };
}
export async function importHistory(db: Store, a: Actor, ps: Project[], body: Record<string, unknown>) {
  ensure(a.admin && a.kind === 'device', 403, 'Migration réservée à l’administrateur');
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
        'Chantier incomplet',
      );
      if (k)
        ensure(
          t.depends.length === 1 && t.depends[0] === normalized[k - 1]!.id,
          409,
          'Ordre de chantier corrompu',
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
  if (known.length) {
    ensure(
      known.length === ids.length && known.every((r) => r.hash === fingerprint && r.project === project),
      409,
      'Identifiant existant avec un historique différent. Aucun écrasement.',
    );
    return { imported: 0, skipped: known.length };
  }
  await checkGraph(db, ps, first.t, first.id, project);
  const batch: Stmt[] = [],
    now = Date.now();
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
    batch.push([
      `INSERT INTO events SELECT ?,json_extract(value,'$.rev'),json_extract(value,'$.at'),json_extract(value,'$.actor'),json_extract(value,'$.device'),json_extract(value,'$.action'),json_extract(value,'$.detail') FROM json_each(?)`,
      id,
      JSON.stringify(events),
    ]);
  }
  batch.push([
    "INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,'migrate',?)",
    now,
    a.account,
    project + ' ' + ids.join(' '),
  ]);
  await db.batch(batch);
  return { imported: ids.length, skipped: 0 };
}
