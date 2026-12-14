import { ui } from './i18n.js';
import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { serve } from '../core/api.js';
import { ensure } from '../core/foundation.js';
import { type Client, assets } from './client.js';
import type { Store } from '../core/foundation.js';
import { configPath, read, profileName } from './config.js';
import { deviceUsage, type LiveChat } from './meter.js';
async function input(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const part of req) {
    n += part.length;
    if (n > 196608) throw new Error('size');
    chunks.push(part);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function server(
  db: Store,
  port = 8788,
  source: 'local' | 'demo' = 'local',
  live?: () => LiveChat,
) {
  const owner =
    source === 'local' && profileName() === 'local' && read(configPath(), { device: '' }).device;
  const meter = owner
    ? {
        owner,
        read: (ps: import('../core/types.js').Project[], q: URLSearchParams) =>
          deviceUsage(ps, q, live?.()),
      }
    : undefined;
  const instance = createServer({ requestTimeout: 30000 }, async (req, res) => {
    try {
      const host = req.headers.host;
      if (
        host !== '127.0.0.1:' + req.socket.localPort ||
        !req.url?.startsWith('/') ||
        req.url.startsWith('//')
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      const request = new Request('http://' + host + req.url, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'POST' ? await input(req) : undefined,
      });
      const response = await serve(request, { db, assets, source, meter });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
  instance.listen(port, '127.0.0.1');
  await once(instance, 'listening');
  const a = instance.address();
  ensure(a && typeof a !== 'string');
  return { instance, url: 'http://127.0.0.1:' + a.port };
}
export async function dashboard(
  c: Client,
  port: number,
  auto: boolean,
  source: 'local' | 'demo' = 'local',
  filters: { project?: string; space?: string } = {},
) {
  const local = c.db ? await server(c.db, port, source) : null;
  const url = new URL(local?.url ?? c.profile.url!);
  for (const [key, value] of Object.entries(filters)) if (value) url.searchParams.set(key, value);
  try {
    const { code } = await c.request('/api/auth/code', {});
    console.log(ui('Dashboard · ') + url);
    if (auto) {
      const { browser, signInURL } = await import('./views.js');
      if (!(await browser(signInURL(url, String(code))))) console.error(ui('Open the link manually.'));
    }
    console.log(ui('Single-use code (5 min) · ') + code);
    if (local) {
      const shutdown = () => {
        local.instance.close();
        local.instance.closeAllConnections();
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      try {
        console.log(ui('Press Ctrl+C to stop.'));
        await once(local.instance, 'close');
      } finally {
        process.off('SIGINT', shutdown);
        process.off('SIGTERM', shutdown);
      }
    }
  } finally {
    if (local?.instance.listening) local.instance.close();
  }
}
