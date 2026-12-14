import { ui } from '../local/i18n.js';
import { execFileSync } from 'node:child_process';
import { existsSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ensure, slug } from '../core/foundation.js';
import type { TicketBody, EventRow, InterfaceCard } from '../core/types.js';
import { installDir } from '../local/store.js';
import { home } from '../local/config.js';
import type { Client } from '../local/client.js';
import type { Options } from './options.js';
type ProjectRow = { id: string; name: string; spaces: string; summary: string };
type Source = {
  id: string;
  project: string;
  rev: number;
  created: number;
  updated: number;
  data: string;
};
type Unit = {
  id: string;
  rev: number;
  created: number;
  updated: number;
  data: TicketBody;
  events: EventRow[];
};
type Import = { project: string; records: Unit[] };
function snapshot(picked?: string) {
  const file = join(home, 'profiles', 'local', 'store.sqlite');
  ensure(existsSync(file), 404, ui('No local store to copy'));
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('BEGIN');
    const projects = (
      db.prepare('SELECT id,name,spaces,summary FROM projects ORDER BY id').all() as ProjectRow[]
    ).filter((p) => !picked || p.id === picked);
    ensure(projects.length, 404, ui('Project missing from the local store'));
    const rows = db.prepare(
      'SELECT id,project,rev,created,updated,data FROM tickets WHERE project=? ORDER BY created,id',
    );
    const events = db.prepare(
      'SELECT rev,at,actor,device,action,detail FROM events WHERE ticket=? ORDER BY rev',
    );
    const packages = new Map<string, Import>();
    for (const project of projects)
      for (const item of rows.all(project.id) as Source[]) {
        const { id, created, updated, rev } = item,
          data = JSON.parse(item.data) as TicketBody;
        ensure(
          !data.claim && ['delivered', 'retired', 'open'].includes(data.state),
          409,
          ui('Finish or release the claim on ') + id + ui(' before migrating'),
        );
        delete data.stageDevice;
        delete data.session;
        if (data.point?.kind !== 'request') delete data.point;
        const key = data.bundle ?? id;
        const group = packages.get(key) ?? { project: project.id, records: [] };
        group.records.push({ id, created, updated, rev, data, events: events.all(id) as EventRow[] });
        packages.set(key, group);
      }
    const ordered: Import[] = [],
      done = new Set<string>(),
      visiting = new Set<string>();
    const visit = (key: string) => {
      if (done.has(key) || !packages.has(key)) return;
      ensure(!visiting.has(key), 409, ui('Cycle in the local store'));
      visiting.add(key);
      const group = packages.get(key)!;
      group.records.sort((a, b) => (a.data.step ?? 0) - (b.data.step ?? 0));
      const first = group.records[0]!.data;
      if (first.bundle)
        ensure(
          group.records.length === first.steps &&
            group.records.every((r) => (r.data.state === 'delivered') === (first.state === 'delivered')),
          409,
          ui('Complete bundle ') + key + ui(' before migrating.'),
        );
      ensure(
        Buffer.byteLength(JSON.stringify(group)) < 190000,
        413,
        ui('History exceeds 190 KB for ') + key + ui('. Keep a local backup.'),
      );
      first.depends.forEach(visit);
      ordered.push(group);
      done.add(key);
      visiting.delete(key);
    };
    for (const key of packages.keys()) visit(key);
    const cards: InterfaceCard[] =
      !picked && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='interfaces'").get()
        ? (
            db
              .prepare(
                `SELECT provider,consumer,space,contract,requests,version FROM interfaces WHERE contract!='' ORDER BY provider,consumer`,
              )
              .all() as unknown as InterfaceCard[]
          )
            .filter((row) =>
              [row.provider, row.consumer].every((id) =>
                projects.some((p) => p.id === id && JSON.parse(p.spaces).includes(row.space)),
              ),
            )
            .map((row) => ({ ...row, requests: !!row.requests }))
        : [];
    return { projects, ordered, cards };
  } finally {
    db.close();
  }
}
async function migrate(c: Client, o: Options) {
  ensure(c.profile.url, 400, ui('Set --profile to the name of the remote store'));
  ensure((o.get('from') ?? 'local') === 'local', 400, ui('Migration starts from the local profile'));
  ensure(o.has('project') !== o.has('all'), 400, ui('Choose --project ID or --all'));
  const identity = await c.me();
  ensure(identity.actor.admin, 403, ui('Destination store administrator required'));
  const { projects, ordered, cards } = snapshot(o.has('project') ? slug(o.get('project')) : undefined);
  const known = new Set(identity.projects.map((p) => p.id));
  const result = {
    ...(cards.length ? { interfaces: cards.map((c) => c.provider + ' → ' + c.consumer) } : {}),
    target: c.profile.url,
    projects: projects.map((p) => p.id),
    tickets: ordered.reduce((n, x) => n + x.records.length, 0),
    created: 0,
    imported: 0,
    skipped: 0,
    preview: !o.has('apply'),
  };
  for (const p of projects) {
    const remote = identity.projects.find((x) => x.id === p.id);
    ensure(
      !remote ||
        (remote.name === p.name &&
          JSON.stringify(remote.spaces) === p.spaces &&
          remote.summary === p.summary),
      409,
      ui('Remote definition differs for ') + p.id,
    );
  }
  const expected = new Set(ordered.flatMap((g) => g.records.map((t) => t.id)));
  for (const group of ordered)
    for (const dep of group.records[0]!.data.depends) {
      if (!expected.has(dep)) await c.get(dep);
    }
  const publish: InterfaceCard[] = [];
  for (const card of cards) {
    const { provider, consumer } = card;
    if (known.has(provider)) {
      const remote = await c.request<InterfaceCard>(
        '/api/interfaces?' + new URLSearchParams({ provider, consumer, manage: '1' }),
      );
      if (remote.version) {
        ensure(
          card.space === remote.space &&
            card.contract === remote.contract &&
            card.requests === remote.requests,
          409,
          ui('Remote definition differs for ') + provider + ' → ' + consumer,
        );
        continue;
      }
    }
    publish.push(card);
  }
  if (result.preview)
    return { ...result, notice: ui('No data written. Review shared fields before --apply.') };
  for (const p of projects)
    if (!known.has(p.id)) {
      await c.admin('project', {
        project: p.id,
        name: p.name,
        spaces: JSON.parse(p.spaces),
        summary: p.summary,
      });
      result.created++;
    }
  for (const card of publish) await c.request('/api/interfaces', { ...card, version: 0 });
  for (const group of ordered) {
    const step = await c.request<{ imported: number; skipped: number }>('/api/admin/import', group);
    result.imported += step.imported;
    result.skipped += step.skipped;
  }
  return result;
}
export async function store(c: Client, o: Options) {
  const command = o.args[0];
  if (command === 'migrate') return migrate(c, o);
  if (command === 'backup') {
    ensure(c.db, 400, ui('For D1, use wrangler d1 export. Select --profile local for SQLite.'));
    const file = resolve(o.need(1, ui('destination path')));
    ensure(!existsSync(file), 409, ui('Destination already exists'));
    c.db.sql.prepare('VACUUM INTO ?').run(file);
    chmodSync(file, 0o600);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      ensure(
        copy.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok',
        500,
        ui('Verify the backup'),
      );
    } finally {
      copy.close();
    }
    return { file, integrity: 'ok' };
  }
  ensure(command === 'deploy', 400, ui('Expected store deploy, backup or migrate'));
  execFileSync(
    process.execPath,
    [resolve(installDir, 'scripts/deploy.mjs'), ...(o.has('dry-run') ? ['--dry-run'] : [])],
    { stdio: 'inherit', cwd: installDir },
  );
  return ui('Operation completed.');
}
