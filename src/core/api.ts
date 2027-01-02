import { exchange, identity, manage, paused, projects } from './access.js';
import { attach, change, createBundle, detail, join, media, search, heartbeat } from './tickets.js';
import { importHistory } from './history.js';
import { costs, overview } from './metrics.js';
import { attention } from './attention.js';
import { cards, interfaceFor, publishCard } from './links.js';
import { createRequest, createWorkspacePlan } from './workspace.js';
import { ensure, Fault, IMPORT_BYTES, json, obj, one, type Store } from './foundation.js';
import type { DeviceUsage, Project } from './types.js';
export type Service = {
  db: Store;
  bootstrap?: string;
  assets?: (req: Request) => Promise<Response>;
  source?: 'demo' | 'local';
  /** Keep browser sessions from deciding anything. */
  readOnly?: boolean;
  meter?: { owner: string; read: (projects: Project[], query: URLSearchParams) => Promise<DeviceUsage> };
};
async function body(req: Request, limit: number) {
  ensure(req.headers.get('content-type')?.split(';')[0] === 'application/json', 415, 'JSON required');
  const reader = req.body?.getReader();
  ensure(reader);
  let len = 0,
    raw = '';
  const decoder = new TextDecoder();
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    len += chunk.value.byteLength;
    ensure(len <= limit, 413, 'Request too large');
    raw += decoder.decode(chunk.value, { stream: true });
  }
  try {
    return obj(JSON.parse(raw + decoder.decode()));
  } catch {
    throw new Fault(400, 'Invalid JSON');
  }
}
async function route(req: Request, service: Service) {
  const { db } = service,
    u = new URL(req.url);
  const post = req.method === 'POST',
    get = req.method === 'GET';
  ensure(post || get, 405, 'Method not allowed');
  const path = u.pathname;
  if (!path.startsWith('/api/')) {
    ensure(
      get &&
        service.assets &&
        [
          '/',
          '/index.html',
          '/style.css',
          '/controls.css',
          '/controls.js',
          '/app.js',
          '/icons.js',
          '/i18n.js',
          '/ui.js',
          '/screens.js',
          '/ticket.js',
          '/joined.js',
          '/stats.js',
          '/types.js',
          '/icon.svg',
          '/logo.svg',
          '/squircle.svg',
          '/icon-256.png',
          '/fonts/sans-400.woff2',
          '/fonts/sans-500.woff2',
          '/fonts/sans-600.woff2',
          '/fonts/sans-700.woff2',
          '/fonts/mono-400.woff2',
          '/fonts/mono-500.woff2',
        ].includes(path),
      404,
      'Page not found',
    );
    return service.assets(req);
  }
  const origin = req.headers.get('origin');
  if (origin) ensure(origin === u.origin, 403, 'Origin denied');
  // Only an attachment or an imported history may weigh more than a ticket.
  const attachment = /^\/api\/tickets\/R-[A-F0-9]{10}\/(media|files)(?:\/([1-9]\d?))?$/.exec(path);
  const limit = attachment ? 1500000 : path === '/api/admin/import' ? IMPORT_BYTES : 196608;
  const b = post ? await body(req, limit) : {};
  if (path === '/api/health' && get) return json({ ok: true, version: 1 });
  if (post && ['/api/auth/bootstrap', '/api/auth/enroll', '/api/auth/login'].includes(path)) {
    return exchange(db, req, path.split('/').pop()!, b, service.bootstrap);
  }
  const a = await identity(db, req);
  if (post && path === '/api/auth/logout') return manage(db, req, a, 'logout', b);
  // A browser session reads the board and settles what waits for its
  // account: an answer, an approval or a correction on one ticket, or that it
  // goes on. It never creates, starts, administers or signs anything in.
  if (post && a.kind === 'web')
    ensure(
      !service.readOnly &&
        origin === u.origin &&
        /^\/api\/tickets\/R-[A-F0-9]{10}\/(answer|approve|correct|launch|files)$/.test(path),
      403,
      'The dashboard is read-only',
    );
  if (post && path === '/api/auth/code') return manage(db, req, a, 'code', b);
  if (post && path === '/api/admin') return manage(db, req, a, 'admin', b);
  const ps = await projects(db, a);
  if (get && path === '/api/attention') return json(await attention(db, ps, a, u.searchParams));
  if (get && path === '/api/usage') return json(await costs(db, ps, u.searchParams));
  // Only a browser signed in from the local owner's device can read totals.
  // No Worker, demo, second account or other device receives a meter.
  const canMeasure = async () =>
    service.source === 'local' &&
    service.meter &&
    a.admin &&
    a.kind === 'web' &&
    !!(await one(
      db,
      "SELECT 1 FROM credentials WHERE id=? AND parent=? AND kind='web' AND account=?",
      a.device,
      service.meter.owner,
      a.account,
    ));
  if (get && path === '/api/device-usage') {
    ensure(service.meter && (await canMeasure()), 404, 'Route not found');
    return json(await service.meter.read(ps, u.searchParams));
  }
  if (post && path === '/api/admin/import') return json(await importHistory(db, a, ps, b));
  if (get && path === '/api/me') {
    if (u.searchParams.get('overview') === '1')
      return json({
        ...(u.searchParams.get('live') === '1'
          ? await attention(db, ps, a, new URLSearchParams({ watch: '1' }))
          : {}),
        actor: a,
        projects: await overview(db, ps),
        source: service.source ?? 'shared',
        ...(service.readOnly ? { readOnly: true } : {}),
        ...((await canMeasure()) ? { deviceUsage: true } : {}),
        ...((await paused(db)) ? { paused: true } : {}),
      });
    // A device lets one ticket start from another only where that is known.
    return json({
      actor: a,
      projects: ps,
      chains: true,
      ...((await paused(db)) ? { paused: true } : {}),
    });
  }
  if (post && path === '/api/bundles') return json(await createBundle(db, ps, a, b), 201);
  if (post && path === '/api/workspace-plans') return json(await createWorkspacePlan(db, ps, a, b), 201);
  if (post && path === '/api/requests') return json(await createRequest(db, ps, a, b), 201);
  if (post && path === '/api/interfaces') return json(await publishCard(db, ps, a, b));
  if (get && path === '/api/interfaces') {
    const consumer = u.searchParams.get('consumer') ?? '';
    const providers = u.searchParams.getAll('provider');
    if (u.searchParams.has('manage'))
      return json(await interfaceFor(db, ps, providers[0] ?? '', consumer));
    return json(await cards(db, ps, consumer, providers.length ? providers : undefined));
  }
  if (path === '/api/tickets')
    return post
      ? json(await change(db, ps, a, 'create', b), 201)
      : json(await search(db, ps, u.searchParams));
  if (attachment) {
    const id = path.slice(13, 25);
    const table = attachment[1] as 'media' | 'files';
    if (post && !attachment[2])
      return json(await (table === 'files' ? join : attach)(db, ps, a, id, b), 201);
    ensure(get && attachment[2], 404, 'Route not found');
    const found = await media(db, ps, id, Number(attachment[2]), table);
    if (u.searchParams.get('json') === '1') return json(found);
    return new Response(
      Uint8Array.from(atob(found.data), (c) => c.charCodeAt(0)),
      { headers: { 'content-type': found.type, 'cache-control': 'private, no-store' } },
    );
  }
  const m = path.match(/^\/api\/tickets\/(R-[A-F0-9]{10})(?:\/([a-z-]+))?$/);
  if (m && get && !m[2]) return json(await detail(db, ps, m[1]!, u.searchParams.get('before')));
  if (m && post && m[2] === 'pulse') return json(await heartbeat(db, ps, a, m[1]!, b.session));
  if (m && post && m[2]) return json(await change(db, ps, a, m[2], b, m[1]));
  throw new Fault(404, 'Route not found');
}
export async function serve(req: Request, service: Service): Promise<Response> {
  let res: Response;
  try {
    res = await route(req, service);
  } catch (e) {
    if (e instanceof Fault) res = json({ error: e.message }, e.status);
    else {
      const msg = String(e);
      console.error('Service error', msg.split('\n')[0]?.slice(0, 200));
      res = json({ error: 'Internal service error' }, 500);
    }
  }
  const h = new Headers(res.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  h.set('X-Frame-Options', 'DENY');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.url.startsWith('https:')) h.set('Strict-Transport-Security', 'max-age=31536000');
  return new Response(res.body, { status: res.status, headers: h });
}
