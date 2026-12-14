import { ui } from './i18n.js';
import { existsSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ensure, ticketId } from '../core/foundation.js';
import { dir, root, read, home, write } from './config.js';
import { type Ticket, stateLabels } from '../core/types.js';
type Pointer = { pid: number; stamp?: string; project: string };
const marker = (id: string) => join(dir(join(root(), 'jobs', ticketId(id))), 'running.json');
function stamp(pid: number) {
  try {
    return readFileSync('/proc/' + pid + '/stat', 'utf8')
      .split(') ')
      .at(-1)
      ?.split(' ')[19];
  } catch {
    return;
  }
}
function activeMarker(path: string) {
  let record: Pointer | undefined;
  try {
    record = read<Pointer | undefined>(path, undefined);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  if (!record || !Number.isInteger(record.pid) || record.pid < 2) return;
  try {
    process.kill(record.pid, 0);
    if (record.stamp && stamp(record.pid) !== record.stamp) return;
    return record;
  } catch {
    return;
  }
}
export function running(id: string) {
  return activeMarker(marker(id));
}
// Serialize admissions across profiles and CLI processes. A dead process is
// removed from the capacity counter, but its ticket still requires recover.
function withSlots<T>(fn: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(join(dir(home), 'runtime.sqlite'));
  try {
    db.exec(
      'PRAGMA busy_timeout=5000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS slots(path TEXT PRIMARY KEY NOT NULL);',
    );
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}
export function interrupt(id: string) {
  const r = running(id);
  if (!r) return false;
  ensure(r.stamp && stamp(r.pid) === r.stamp, 409, ui('Stop the process in its terminal'));
  process.kill(r.pid, 'SIGTERM');
  return true;
}
export async function locked<T>(id: string, project: string, run: (signal: AbortSignal) => Promise<T>) {
  const path = marker(id);
  withSlots((db) => {
    ensure(
      !existsSync(path),
      409,
      running(id)
        ? ui('This ticket is already running here.')
        : ui('Execution interrupted. Use recover ') + id,
    );
    let active = 0;
    for (const row of db.prepare('SELECT path FROM slots').all()) {
      if (activeMarker(String(row.path))) active++;
      else db.prepare('DELETE FROM slots WHERE path=?').run(row.path!);
    }
    ensure(active < 3, 409, ui('Three jobs are already running on this machine'));
    db.prepare('INSERT INTO slots(path) VALUES(?)').run(path);
    write(path, { pid: process.pid, stamp: stamp(process.pid), project });
  });
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  try {
    return await run(ctrl.signal);
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    withSlots((db) => {
      db.prepare('DELETE FROM slots WHERE path=?').run(path);
      rmSync(path, { force: true });
    });
  }
}
export function unmark(id: string) {
  withSlots((db) => {
    ensure(!running(id), 409, ui('The job is still active'));
    const path = marker(id);
    db.prepare('DELETE FROM slots WHERE path=?').run(path);
    rmSync(path, { force: true });
  });
}
export function notify(t: Ticket) {
  const text = [t.id, t.project, stateLabels[t.state], t.point?.kind, t.title.replace(/\s+/g, ' ')]
    .filter(Boolean)
    .join(' · ');
  const base = join(root(), 'topics');
  if (existsSync(base)) {
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{20}$/.test(entry.name)) continue;
      const folder = join(base, entry.name);
      const link = read<{ topic: string; projects: string[] } | null>(join(folder, 'scope.json'), null);
      if (link?.topic !== t.topic || !link.projects.includes(t.project)) continue;
      write(join(folder, 'updates', t.updated + '-' + t.id + '-' + t.rev + '.json'), {
        id: t.id,
        project: t.project,
        text,
      });
    }
  }
  if (process.stderr.isTTY && process.env.RELAIS_BELL === '1') process.stderr.write('\u0007');
}
