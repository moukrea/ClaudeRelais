import { existsSync, readFileSync, rmSync, writeFileSync, appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ensure, ticketId } from '../core/foundation.js';
import { dir, root, read, bindings } from './config.js';
import { topicDir } from './hooks.js';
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
export function running(id: string) {
  const record = read<Pointer | undefined>(marker(id), undefined);
  if (!record || !Number.isInteger(record.pid) || record.pid < 2) return;
  try {
    process.kill(record.pid, 0);
    if (record.stamp && stamp(record.pid) !== record.stamp) return;
    return record;
  } catch {
    return;
  }
}
export function interrupt(id: string) {
  const r = running(id);
  if (!r) return false;
  ensure(r.stamp && stamp(r.pid) === r.stamp, 409, 'Arrêter le processus depuis son terminal');
  process.kill(r.pid, 'SIGTERM');
  return true;
}
export async function locked<T>(id: string, project: string, run: (signal: AbortSignal) => Promise<T>) {
  const path = marker(id);
  ensure(
    !existsSync(path),
    409,
    running(id) ? 'Ce ticket est déjà en cours ici.' : 'Exécution interrompue. Utiliser recover ' + id,
  );
  const jobs = readdirSync(join(root(), 'jobs'), { withFileTypes: true }).filter(
    (f) => f.isDirectory() && /^R-[A-F0-9]{10}$/.test(f.name) && running(f.name),
  );
  ensure(jobs.length < 3, 409, 'Trois traitements déjà en cours sur le poste');
  writeFileSync(path, JSON.stringify({ pid: process.pid, stamp: stamp(process.pid), project }), {
    flag: 'wx',
    mode: 0o600,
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
    rmSync(path, { force: true });
  }
}
export function unmark(id: string) {
  ensure(!running(id), 409, 'Le travail est encore actif');
  rmSync(marker(id), { force: true });
}
export function notify(t: Ticket) {
  const message = t.id + ' · ' + stateLabels[t.state] + ' · ' + t.title.replace(/\s+/g, ' ');
  const path = bindings()[t.project];
  if (path)
    appendFileSync(join(topicDir(t.topic, path), 'updates.txt'), message + '\n', { mode: 0o600 });
  if (process.stderr.isTTY && process.env.RELAIS_BELL === '1') process.stderr.write('\u0007');
}
