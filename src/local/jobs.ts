import { ui } from './i18n.js';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ensure, ticketId } from '../core/foundation.js';
import { dir, root, read, home, write } from './config.js';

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
  return record && alive(record) ? record : undefined;
}
function alive(record: Pick<Pointer, 'pid' | 'stamp'>) {
  if (!Number.isInteger(record.pid) || record.pid < 2) return false;
  try {
    process.kill(record.pid, 0);
    return !record.stamp || stamp(record.pid) === record.stamp;
  } catch {
    return false;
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
      'PRAGMA busy_timeout=5000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS slots(path TEXT PRIMARY KEY NOT NULL); CREATE TABLE IF NOT EXISTS starting(path TEXT PRIMARY KEY NOT NULL,pid INTEGER NOT NULL,stamp TEXT);',
    );
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}
// Reserve a slot while a detached process is starting. Several independent
// chats may receive the same release at once. Defer before consuming a
// single-use permission if the device has no capacity.
function available(db: DatabaseSync, path: string) {
  let active = 0,
    other = false;
  for (const row of db.prepare('SELECT path FROM slots').all()) {
    if (activeMarker(String(row.path))) active++;
    else db.prepare('DELETE FROM slots WHERE path=?').run(row.path!);
  }
  for (const row of db.prepare('SELECT path,pid,stamp FROM starting').all()) {
    if (alive({ pid: Number(row.pid), stamp: row.stamp ? String(row.stamp) : undefined })) {
      active++;
      if (row.path === path) other = true;
    } else db.prepare('DELETE FROM starting WHERE path=?').run(row.path!);
  }
  return !other && active < 3;
}
export function canLaunchHere(id: string) {
  const path = marker(id);
  return !existsSync(path) && withSlots((db) => available(db, path));
}
export function launchWhenFree<T extends { pid?: number }>(id: string, launch: () => T) {
  const path = marker(id);
  return withSlots((db) => {
    if (existsSync(path) || !available(db, path)) return;
    const task = launch();
    if (task?.pid)
      db.prepare('INSERT INTO starting(path,pid,stamp) VALUES(?,?,?)').run(
        path,
        task.pid,
        stamp(task.pid) ?? null,
      );
    return task;
  });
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
    db.prepare('DELETE FROM starting WHERE path=? AND pid=?').run(path, process.pid);
    ensure(available(db, path), 409, ui('Three jobs are already running on this machine'));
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
