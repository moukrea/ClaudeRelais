import { ui, serviceMessage } from './i18n.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Me, List, Detail, Ticket } from '../core/types.js';
import { serve } from '../core/api.js';
import { Fault, codes, ensure, slug, ticketId } from '../core/foundation.js';
import {
  configPath,
  dbPath,
  label,
  localUser,
  profileName,
  protectHome,
  read,
  saveProfile,
  validateUrl,
  type Profile,
} from './config.js';
import { LocalStore, installDir } from './store.js';
import { onChange } from './alerts.js';
export type Params = Record<string, unknown>;
const mime: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  woff2: 'font/woff2',
};
export async function assets(req: Request) {
  const path = new URL(req.url).pathname;
  const file = join(installDir, 'build/web', path === '/' ? 'index.html' : path.slice(1));
  if (!existsSync(file)) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(readFileSync(file)), {
    headers: {
      'Content-Type': mime[file.split('.').pop()!] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    },
  });
}
export async function unpack<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => {
    throw new Fault(res.status, ui('Unexpected server response (') + res.status + ')');
  })) as { error?: string };
  if (!res.ok)
    throw new Fault(
      res.status,
      data.error ? serviceMessage(data.error) : ui('HTTP error ') + res.status,
    );
  return data as T;
}
export class Client {
  constructor(
    readonly profile: Profile,
    readonly db?: LocalStore,
  ) {}
  async request<T = Params>(path: string, body?: Params, timeoutMs = 20000): Promise<T> {
    ensure(path.startsWith('/api/'));
    const req = new Request((this.profile.url ?? 'http://127.0.0.1') + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + this.profile.token, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return unpack<T>(this.db ? await serve(req, { db: this.db }) : await fetch(req));
  }
  me() {
    return this.request<Me>('/api/me');
  }
  admin(action: string, params: Params = {}) {
    return this.request('/api/admin', { ...params, action });
  }
  list(query: Params = {}) {
    return this.request<List>(
      '/api/tickets?' +
        new URLSearchParams(
          Object.entries(query)
            .filter(([, v]) => v !== undefined && v !== '')
            .flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((value) => [k, String(value)])),
        ),
    );
  }
  get(id: string) {
    return this.request<Detail>('/api/tickets/' + ticketId(id));
  }
  async create(params: Params) {
    return (await this.request<Detail>('/api/tickets', params)).ticket;
  }
  async change(t: Pick<Ticket, 'id' | 'rev'>, action: string, b: Params = {}) {
    const changed = (
      await this.request<Detail>('/api/tickets/' + ticketId(t.id) + '/' + action, { ...b, rev: t.rev })
    ).ticket;
    onChange(this, changed, action);
    if (
      process.env.RELAIS_MANAGED === '1' &&
      changed.workspacePlan &&
      changed.state === 'delivered' &&
      (action === 'land' || action === 'merged')
    ) {
      const { advancePlan } = await import('./continuation.js');
      await advancePlan(this, changed, (await import('./lead.js')).detached);
    }
    return changed;
  }
  close() {
    this.db?.close();
  }
}
export async function connect(initialAccount?: string) {
  // Keep the profile of an active run even if a different terminal switches profiles.
  process.env.RELAIS_PROFILE = profileName();
  protectHome();
  if (profileName() !== 'local') {
    const p = read<Profile | undefined>(configPath(), undefined);
    ensure(p?.url, 401, ui('Run login for this profile'));
    validateUrl(p.url);
    return new Client(p);
  }
  const db = new LocalStore(dbPath());
  if (!existsSync(configPath())) {
    // A concurrent first invocation must not replace the first device.
    const p = { token: codes(), device: codes(12) };
    const hash = await import('../core/foundation.js').then((m) => m.digest(p.token));
    const account = initialAccount ? slug(initialAccount) : localUser(),
      now = Date.now();
    db.sql.exec('BEGIN IMMEDIATE');
    try {
      if (!existsSync(configPath())) {
        const owner = db.sql.prepare('SELECT id FROM accounts WHERE admin=1').get()?.id ?? account;
        db.sql.prepare('INSERT OR IGNORE INTO accounts VALUES(?,1,?)').run(owner, now);
        db.sql
          .prepare("INSERT INTO credentials VALUES(?,?,?,'device',?,NULL,?,?)")
          .run(p.device, owner, label(), hash, now, now + 3650 * 86400000);
        saveProfile('local', p);
      }
      db.sql.exec('COMMIT');
    } catch (e) {
      db.sql.exec('ROLLBACK');
      throw e;
    }
  }
  const profile = read<Profile>(configPath(), {} as Profile);
  await db.batch([
    [
      "UPDATE credentials SET label=? WHERE id=? AND label<>? AND kind='device'",
      label(),
      profile.device,
      label(),
    ],
  ]);
  return new Client(profile, db);
}
export type Binding = { account: string; instance: string; url: string };
export async function login(url: string, code: string, account?: string, expected?: Binding) {
  const origin = validateUrl(url);
  const req = new Request(origin + '/api/auth/' + (account ? 'bootstrap' : 'enroll'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      account,
      code,
      label: label(),
      expected: expected ? { account: expected.account, instance: expected.instance } : undefined,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  const result = await unpack<Profile & Binding>(await fetch(req));
  ensure(
    result.account &&
      /^[a-f0-9]{32}$/.test(result.instance) &&
      (!expected || (result.account === expected.account && result.instance === expected.instance)),
    409,
    ui('Unexpected profile identity. Check the Worker version and account.'),
  );
  return { ...result, url: origin };
}
