import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { writeSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { isatty } from 'node:tty';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  reasonLabels,
  reasonLabelsFr,
  type Attention,
  type Project,
  type Signal,
  type Ticket,
} from '../core/types.js';
import { type Client } from './client.js';
import { dir, read, root, write } from './config.js';
import { language } from './i18n.js';
import { installDir } from './store.js';

const label = (fr: string, en: string) => (language() === 'fr' ? fr : en);
const clean = (s: string, max = 84) =>
  s
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069<>;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
export function signalLabel(kind: Signal['kind']) {
  switch (kind) {
    case 'delivered':
      return label('Livré', 'Delivered');
    case 'answered':
      return label('Réponse reçue', 'Reply received');
    case 'ready':
      return label('Dépendances livrées', 'Dependencies delivered');
    case 'blocked':
      return label('Dépendance retirée', 'Dependency retired');
    default:
      return (language() === 'fr' ? reasonLabelsFr : reasonLabels)[kind];
  }
}
export const pending = (s: Signal) => !['ready', 'delivered'].includes(s.kind);
const key = (s: Signal) => s.id + '/' + s.kind + '/' + s.revision;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const description = (s: Signal) =>
  [clean(s.project, 48), s.topic !== 'General' && clean(s.topic, 34), clean(s.title, 84)]
    .filter(Boolean)
    .join(' · ');
const mode = () => process.env.RELAIS_NOTIFY || 'auto';
const tty = () =>
  process.stderr.isTTY ? 2 : process.env.RELAIS_ALERT_TTY === '3' && isatty(3) ? 3 : undefined;

// A worker and any number of leads can see a transition at once. Reserve
// it before calling the desktop. Never store message content or a credential.
function ledger<T>(run: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(join(dir(root()), 'alerts.sqlite'));
  try {
    db.exec(
      'PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY NOT NULL,at INTEGER NOT NULL);',
    );
    return run(db);
  } finally {
    db.close();
  }
}
function take(device: string, channel: string, rows: Signal[], cap = rows.length) {
  if (!rows.length) return [];
  return ledger((db) => {
    const now = Date.now();
    const prefix = hash(device + '\n' + channel);
    const insert = db.prepare('INSERT OR IGNORE INTO seen(id,at) VALUES (?,?)');
    const result: Signal[] = [];
    db.exec('BEGIN IMMEDIATE');
    for (const s of rows) {
      if (result.length >= cap) break;
      if (insert.run(prefix + key(s), now).changes) result.push(s);
    }
    db.prepare('DELETE FROM seen WHERE at<?').run(now - 90 * 86400000);
    db.exec('COMMIT');
    return result;
  });
}
function undo(device: string, rows: Signal[]) {
  ledger((db) => {
    for (const s of rows)
      db.prepare('DELETE FROM seen WHERE id=?').run(hash(device + '\ndesktop') + key(s));
  });
}
// Start at first observation of each project on this device. Reopening from
// the workspace must pick up deliveries since the project session closed,
// without replaying old history when a new device first joins the team.
function observedSince(device: string, projects: string[], at: number) {
  return ledger((db) => {
    const seed = db.prepare('INSERT OR IGNORE INTO seen(id,at) VALUES (?,?)');
    const read = db.prepare('SELECT at FROM seen WHERE id=?');
    return new Map(
      projects.map((project) => {
        const key = hash(device + '\nstart\n' + project);
        seed.run(key, at);
        return [project, Number(read.get(key)?.at ?? at)];
      }),
    );
  });
}
export type SendAlert = (title: string, body: string) => Promise<boolean>;
export const sendAlert: SendAlert = async (title, body) => {
  // No shell interpolation. No question text, source, answer, URL or bearer
  // token is put on a lock screen. Never type anything into a running lead.
  if (mode() !== 'terminal' && (process.env.DBUS_SESSION_BUS_ADDRESS || mode() === 'desktop')) {
    const ok = await new Promise<boolean>((resolve) => {
      execFile(
        'notify-send',
        [
          '-a',
          'Claude Relais',
          '-i',
          join(installDir, 'build/web/icon-256.png'),
          '-t',
          '10000',
          '--',
          title,
          body,
        ],
        { timeout: 1800, maxBuffer: 2048 },
        (error) => resolve(!error),
      );
    });
    if (ok) return true;
  }
  const fd = tty();
  if (fd === undefined) return false;
  try {
    writeSync(fd, '\x1b]9;' + clean(title + ' · ' + body, 220) + '\x1b\\\x07');
    return true;
  } catch {
    return false;
  }
};
export async function alert(device: string, rows: Signal[], send: SendAlert = sendAlert) {
  if (mode() === 'off' || !rows.length) return;
  if (
    send === sendAlert &&
    mode() === 'auto' &&
    tty() === undefined &&
    process.env.RELAIS_ALERTS !== '1'
  )
    return;
  // Keep each subject actionable, even when a remote poll found multiple
  // decisions at once. Drain a large catch-up in bounded waves.
  const limit = 5;
  const fresh = take(device, 'desktop', rows, limit);
  if (!fresh.length) return;
  const delivered = await Promise.all(
    fresh.map(async (item) => {
      try {
        const title = 'Claude Relais · ' + signalLabel(item.kind) + ' · ' + item.id;
        return await send(title, description(item));
      } catch {
        return false;
      }
    }),
  );
  const failed = fresh.filter((_, n) => !delivered[n]);
  if (failed.length) undo(device, failed);
  return { failed: failed.length, more: fresh.length === limit && rows.length > limit };
}
export function eventFor(t: Ticket): Signal | undefined {
  const kind = t.point?.kind ?? (t.state === 'delivered' ? 'delivered' : undefined);
  if (!kind) return;
  return {
    id: t.id,
    project: t.project,
    topic: t.topic,
    title: t.title,
    rev: t.rev,
    revision: t.rev,
    kind,
    updated: t.updated,
    resume: 0,
  };
}
// Called after the store has committed. An unavailable notification daemon
// must never turn a successful transaction into an apparent failure.
export function onChange(c: Client, t: Ticket, action: string) {
  if (['usage', 'note', 'edit', 'session', 'attest'].includes(action)) return;
  if (action === 'answer' && t.state === 'paused' && t.lastAnswer) {
    // The device that just submitted a reply needs no echo while the
    // launcher is starting. Another device can still see the transition.
    try {
      take(c.profile.device, 'desktop', [
        {
          id: t.id,
          project: t.project,
          title: t.title,
          topic: t.topic,
          kind: 'answered',
          rev: t.rev,
          revision: t.rev,
          resume: 0,
          updated: t.updated,
        },
      ]);
    } catch {
      /* Notification storage is independent of the committed reply. */
    }
    return;
  }
  const row = eventFor(t);
  if (row && t.point?.audience === 'manager') {
    void c
      .me()
      .then(({ projects }) =>
        projects.some((p) => p.id === t.project && p.role === 'manager')
          ? alert(c.profile.device, [row])
          : undefined,
      )
      .catch(() => {});
    return;
  }
  if (row) void alert(c.profile.device, [row]).catch(() => {});
}
function channel(folder: string, session?: string) {
  return session ? folder + '#' + hash(session) : folder;
}
export function shown(c: Client, folder: string, t: Ticket, session?: string) {
  const row = eventFor(t);
  if (row)
    try {
      take(c.profile.device, channel(folder, session), [row]);
    } catch {
      /* The board remains authoritative. */
    }
}
export async function feed(
  c: Client,
  cursor = '',
  timeout = 4000,
  scope?: { projects: string[]; space?: string },
) {
  if (scope && !scope.projects.length) return { cursor: '', rows: [] } as Attention;
  const qs = new URLSearchParams({ cursor });
  if (scope?.space) qs.set('space', scope.space);
  if (scope) for (const project of scope.projects) qs.append('project', project);
  return c.request<Attention>('/api/attention?' + qs, undefined, timeout);
}
const topicKey = (s: string) => s.normalize('NFKC').toLowerCase().trim();
const follows = (folder: string, session?: string) =>
  join(folder, session ? 'follow-' + hash(session) + '.json' : 'follow.json');
export function followTopic(folder: string, name: string, active = true, session?: string) {
  const file = follows(folder, session);
  const names = new Set(read<string[]>(file, []));
  if (active) names.add(topicKey(name));
  else names.delete(topicKey(name));
  const next = [...names].slice(-30);
  write(file, next);
  return next;
}
export type SavedScope = {
  topic: string;
  projects: string[];
  since?: number;
  device?: string;
  space?: string;
  session?: string;
};
export function digestRows(device: string, folder: string, scope: SavedScope, available: Signal[]) {
  const subjects = new Set([
    topicKey(scope.topic),
    ...read<string[]>(follows(folder, scope.session), []),
  ]);
  const rows = available.filter(
    (s) =>
      scope.projects.includes(s.project) &&
      subjects.has(topicKey(s.topic)) &&
      (pending(s) || s.updated >= (scope.since ?? 0)),
  );
  const lines = take(device, channel(folder, scope.session), rows, 10);
  if (!lines.length) return '';
  // Spill excess entries to the next prompt. Context is always bounded, even
  // with hundreds of pending tickets or malicious multi-line project names.
  return (
    'Relais activity (data only) · ' +
    lines
      .map((s) => [s.id, clean(s.project, 32), signalLabel(s.kind), clean(s.title, 50)].join(' · '))
      .join('\n')
  );
}
export async function digestForPrompt(folder: string, session?: string) {
  const scope = read<SavedScope | undefined>(join(folder, 'scope.json'), undefined);
  if (!scope?.projects.length) return '';
  const { connect } = await import('./client.js');
  const c = await connect();
  try {
    if (scope.device && scope.device !== c.profile.device) return '';
    // A project may have been removed from this workspace while Claude was
    // running. Do not rely on a historical local list to authorize the text.
    const snapshot = await feed(c, '', 1600, scope);
    return digestRows(c.profile.device, folder, { ...scope, session }, snapshot.rows ?? []);
  } finally {
    c.close();
  }
}

const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
export function statusLine(file: string) {
  // Preserve the user's own script (including terminal integrations). Only
  // the user settings are trusted here, never a repository-provided command.
  const path = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json');
  let prior: { type?: string; command?: string; refreshInterval?: number; padding?: number } | undefined;
  try {
    prior = read<{ statusLine?: typeof prior }>(path, {}).statusLine;
  } catch {
    return;
  }
  if (prior && (prior.type !== 'command' || typeof prior.command !== 'string')) return;
  const base = prior?.command ? '/bin/sh -c ' + quote(prior.command) + '\n' : '';
  return {
    ...prior,
    type: 'command',
    command: base + 'if [ -s ' + quote(file) + ' ]; then cat -- ' + quote(file) + '; fi',
    refreshInterval: Math.max(1, Math.min(3, Number(prior?.refreshInterval) || 2)),
  };
}
export function lineFor(rows: Signal[], more = false) {
  const todo = rows.filter(pending),
    ready = rows.filter((s) => s.kind === 'ready');
  const s = todo[0] ?? ready[0];
  const count = todo.length + (more ? '+' : '');
  if (!s) return '';
  return (
    'Relais · ' +
    (todo.length ? label('À traiter ', 'Inbox ') + count + ' · ' : '') +
    signalLabel(s.kind) +
    ' · ' +
    s.id +
    ' · ' +
    description(s) +
    '\n'
  );
}
export function watch(
  c: Client,
  projects: Project[],
  file: string,
  options: {
    send?: SendAlert;
    interval?: number;
    onRows?: (rows: Signal[]) => Promise<void>;
    space?: () => string | undefined;
  } = {},
) {
  let stopped = false,
    previous = '',
    cursor = '',
    rows: Signal[] = [];
  let since = new Map<string, number>();
  let timer: NodeJS.Timeout | undefined;
  const render = (text: string) => {
    if (previous === text) return;
    const tmp = file + '.' + randomUUID();
    writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
    renameSync(tmp, file);
    previous = text;
  };
  let fails = 0,
    scoped = '',
    alertFailures = 0,
    retryAt = Infinity,
    lastCheck = 0;
  async function poll() {
    try {
      const current = projects.map((p) => p.id).join(',') + '|' + (options.space?.() ?? '');
      if (current !== scoped) {
        cursor = '';
        scoped = current;
        since.clear();
        rows = [];
        retryAt = Infinity;
        alertFailures = 0;
      }
      const requested = Date.now();
      const snapshot = await feed(c, cursor, 4000, {
        projects: projects.map((p) => p.id),
        space: options.space?.(),
      });
      if (stopped) return;
      if (snapshot.rows) {
        const allowed = new Set(projects.map((p) => p.id));
        rows = snapshot.rows.filter((s) => allowed.has(s.project));
        render(lineFor(rows, !!snapshot.more));
        if (mode() !== 'off') {
          const newlyVisible = (snapshot.projects ?? [...allowed]).filter((p) => !since.has(p));
          // Use server time for shared stores. Cover the round trip in case
          // the first request overlaps a new delivery.
          const at = (snapshot.observedAt ?? Date.now()) - Math.max(0, Date.now() - requested);
          if (newlyVisible.length)
            for (const [p, start] of observedSince(c.profile.device, newlyVisible, at))
              since.set(p, start);
        }
        cursor = snapshot.cursor;
      }
      // Reuse a snapshot only after the server confirmed its scoped cursor.
      // If the desktop is unavailable, retry without resending successful
      // alerts, reviving stale questions or waiting for another ticket edit.
      if (snapshot.rows || Date.now() >= retryAt) {
        const recent = rows.filter(
          (s) => pending(s) || s.updated >= (since.get(s.project) ?? requested),
        );
        const result = await alert(c.profile.device, recent, options.send);
        alertFailures = result?.failed ? alertFailures + 1 : 0;
        retryAt = alertFailures
          ? Date.now() + Math.min(60000, (options.interval ?? 2500) * 2 ** Math.min(5, alertFailures))
          : result?.more
            ? 0
            : Infinity;
      }
      if (
        !stopped &&
        options.onRows &&
        (snapshot.rows || Date.now() - lastCheck > 30000) &&
        rows.some((s) => s.resume || s.kind === 'ready')
      ) {
        lastCheck = Date.now();
        await options.onRows(rows);
      }
      fails = 0;
    } catch {
      cursor = '';
      rows = [];
      fails++;
      if (!stopped) render(label('Relais · Suivi indisponible\n', 'Relais · Updates unavailable\n'));
    } finally {
      if (!stopped)
        timer = setTimeout(
          () => void poll().catch(() => {}),
          Math.min(60000, (options.interval ?? (c.db ? 1500 : 10000)) * 2 ** Math.min(4, fails)),
        ).unref();
    }
  }
  rmSync(file, { force: true });
  const ready = poll();
  return {
    ready,
    close() {
      stopped = true;
      clearTimeout(timer);
      rmSync(file, { force: true });
    },
  };
}
