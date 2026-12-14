import { exchange, identity, manage, projects } from './access.js';
import { change, createBundle, detail, search, heartbeat } from './tickets.js';
import { importHistory } from './history.js';
import { costs, overview } from './metrics.js';
import { ensure, Fault, json, obj, type Store } from './foundation.js';
export type Service = {
  db: Store;
  bootstrap?: string;
  assets?: (req: Request) => Promise<Response>;
  source?: 'demo' | 'local';
};
async function body(req: Request) {
  ensure(req.headers.get('content-type')?.split(';')[0] === 'application/json', 415, 'JSON requis');
  const reader = req.body?.getReader();
  ensure(reader);
  let len = 0,
    raw = '';
  const decoder = new TextDecoder();
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    len += chunk.value.byteLength;
    ensure(len <= 196608, 413, 'Requête trop longue');
    raw += decoder.decode(chunk.value, { stream: true });
  }
  try {
    return obj(JSON.parse(raw + decoder.decode()));
  } catch {
    throw new Fault(400, 'JSON invalide');
  }
}
async function route(req: Request, service: Service) {
  const { db } = service,
    u = new URL(req.url);
  const post = req.method === 'POST',
    get = req.method === 'GET';
  ensure(post || get, 405, 'Méthode refusée');
  const path = u.pathname;
  if (!path.startsWith('/api/')) {
    ensure(
      get &&
        service.assets &&
        [
          '/',
          '/index.html',
          '/style.css',
          '/app.js',
          '/icons.js',
          '/i18n.js',
          '/ui.js',
          '/screens.js',
          '/ticket.js',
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
      'Page introuvable',
    );
    return service.assets(req);
  }
  const origin = req.headers.get('origin');
  if (origin) ensure(origin === u.origin, 403, 'Origine refusée');
  const b = post ? await body(req) : {};
  if (path === '/api/health' && get) return json({ ok: true, version: 1 });
  if (post && ['/api/auth/bootstrap', '/api/auth/enroll', '/api/auth/login'].includes(path)) {
    return exchange(db, req, path.split('/').pop()!, b, service.bootstrap);
  }
  const a = await identity(db, req);
  if (post && path === '/api/auth/logout') return manage(db, req, a, 'logout', b);
  ensure(!post || a.kind === 'device', 403, 'Le tableau de bord est en lecture seule');
  if (post && path === '/api/auth/code') return manage(db, req, a, 'code', b);
  if (post && path === '/api/admin') return manage(db, req, a, 'admin', b);
  const ps = await projects(db, a);
  if (get && path === '/api/usage') return json(await costs(db, ps, u.searchParams));
  if (post && path === '/api/admin/import') return json(await importHistory(db, a, ps, b));
  if (get && path === '/api/me') {
    if (u.searchParams.get('overview') === '1')
      return json({ actor: a, projects: await overview(db, ps), source: service.source ?? 'shared' });
    return json({ actor: a, projects: ps });
  }
  if (post && path === '/api/bundles') return json(await createBundle(db, ps, a, b), 201);
  if (path === '/api/tickets')
    return post
      ? json(await change(db, ps, a, 'create', b), 201)
      : json(await search(db, ps, u.searchParams));
  const m = path.match(/^\/api\/tickets\/(R-[A-F0-9]{10})(?:\/([a-z-]+))?$/);
  if (m && get && !m[2]) return json(await detail(db, ps, m[1]!));
  if (m && post && m[2] === 'pulse') return json(await heartbeat(db, ps, a, m[1]!, b.session));
  if (m && post && m[2]) return json(await change(db, ps, a, m[2], b, m[1]));
  throw new Fault(404, 'Route introuvable');
}
export async function serve(req: Request, service: Service): Promise<Response> {
  let res: Response;
  try {
    res = await route(req, service);
  } catch (e) {
    if (e instanceof Fault) res = json({ error: e.message }, e.status);
    else {
      const msg = String(e);
      console.error('Erreur du service', msg.split('\n')[0]?.slice(0, 200));
      res = json({ error: 'Erreur interne du service' }, 500);
    }
  }
  const h = new Headers(res.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  h.set('X-Frame-Options', 'DENY');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.url.startsWith('https:')) h.set('Strict-Transport-Security', 'max-age=31536000');
  return new Response(res.body, { status: res.status, headers: h });
}
