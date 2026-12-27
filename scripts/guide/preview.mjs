import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { once } from 'node:events';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
export async function preview() {
  const base = '/ClaudeRelais/';
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://127.0.0.1');
    const file = pathname.slice(base.length) + (pathname.endsWith('/') ? 'index.html' : '');
    const type = mime[extname(file)];
    if (
      pathname.startsWith(base) &&
      type &&
      /^((en|fr)\/)?index\.html$|^propos(al(\.fr)?|ition)\.html$|^(ui|screenshots)\/[a-z0-9/-]+\.[a-z0-9]+$/.test(
        file,
      )
    ) {
      try {
        const data = await readFile(new URL('../../docs/' + file, import.meta.url));
        res.writeHead(200, { 'Content-Type': type });
        res.end(data);
        return;
      } catch {
        /* missing asset */
      }
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${server.address().port}${base}`, close: () => server.close() };
}
if (import.meta.main) console.log((await preview()).url);
