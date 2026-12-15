import { identity } from './access.js';
import { digest, ensure, type Store } from './foundation.js';

// A socket is a doorbell only. Never copy a bearer, ticket ID, title or
// question into a frame or a hibernation attachment.
export type Listener = { device: string; cursor: string };
export function validOrigin(req: Request) {
  const origin = req.headers.get('origin');
  return origin ? origin === new URL(req.url).origin : req.headers.has('authorization');
}
export async function liveIdentity(db: Store, req: Request) {
  ensure(req.method === 'GET' && new URL(req.url).pathname === '/api/live', 404);
  ensure(validOrigin(req), 403, 'Origin denied');
  return (await identity(db, req)).device;
}
export function changesTickets(req: Request) {
  if (req.method !== 'POST') return false;
  const path = new URL(req.url).pathname;
  return !path.endsWith('/pulse') && (!path.startsWith('/api/auth/') || path === '/api/auth/logout');
}

// Recheck membership, revocation and expiry in one query per batch. A reader
// cannot infer writes to a different project by counting wake-ups.
export async function liveCursors(db: Store, devices: string[]) {
  const cursors = new Map<string, string>();
  const now = Date.now();
  for (let i = 0; i < devices.length; i += 100) {
    const rows = await db.all<{ device: string; scope: string }>(
      `SELECT c.id AS device, json_group_array(json_array(
        a.admin,p.id,p.name,p.summary,p.spaces,m.role,v.version
      ) ORDER BY p.id) AS scope
      FROM credentials c JOIN accounts a ON c.account=a.id
      LEFT JOIN projects p ON a.admin=1 OR EXISTS(
        SELECT 1 FROM memberships u WHERE u.project=p.id AND u.account=c.account)
      LEFT JOIN memberships m ON m.project=p.id AND m.account=c.account
      LEFT JOIN project_activity v ON v.project=p.id
      WHERE c.id IN (SELECT value FROM json_each(?)) AND c.kind IN ('device','web')
        AND c.expires>? AND (c.parent IS NULL OR EXISTS(
          SELECT 1 FROM credentials parent WHERE parent.id=c.parent AND parent.kind='device' AND parent.expires>?))
      GROUP BY c.id`,
      JSON.stringify(devices.slice(i, i + 100)),
      now,
      now,
    );
    await Promise.all(rows.map(async (row) => cursors.set(row.device, await digest(row.scope))));
  }
  return cursors;
}

export type Peer = {
  read(): Listener;
  store(listener: Listener): void;
  emit(message: string): void;
  close(code: number): void;
};
export function broadcasts(db: Store, peers: () => Peer[]) {
  let queued = false,
    running: Promise<void> | undefined;
  async function drain() {
    while (queued) {
      queued = false;
      const targets = peers();
      if (!targets.length) continue;
      try {
        const devices = [...new Set(targets.map((p) => p.read().device))];
        const stamps = await liveCursors(db, devices);
        for (const target of targets) {
          try {
            const last = target.read(),
              cursor = stamps.get(last.device);
            if (!cursor) {
              target.emit('revoked');
              target.close(4001);
            } else if (cursor !== last.cursor) {
              target.store({ device: last.device, cursor });
              target.emit('change');
            }
          } catch {
            /* A client closed while its access was being checked. */
          }
        }
      } catch {
        // Reconnecting clients take a new authenticated snapshot.
        for (const target of targets)
          try {
            target.close(4011);
          } catch {}
      }
    }
  }
  return function changed() {
    queued = true;
    if (!running)
      running = drain().finally(() => {
        running = undefined;
        if (queued) void changed();
      });
    return running;
  };
}
