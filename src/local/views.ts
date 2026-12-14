import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { writeFileSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensure } from '../core/foundation.js';
import type { Ticket } from '../core/types.js';
import type { Client } from './client.js';
import { root, dir } from './config.js';
import { language } from './i18n.js';
import { server } from './dashboard.js';

export function guideLink() {
  return (
    'https://moukrea.github.io/ClaudeRelais/' +
    (['fr', 'en'].includes(process.env.RELAIS_LANG ?? '') ? language() + '/' : '')
  );
}
export function browser(url: URL) {
  return new Promise<boolean>((resolve) => {
    const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url.href], {
      stdio: 'ignore',
      detached: true,
    });
    const timeout = setTimeout(() => resolve(true), 2000);
    child.once('error', () => {
      clearTimeout(timeout);
      resolve(false);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      resolve(code === 0);
    });
    child.unref();
  });
}

export function signInURL(url: URL, code: string) {
  const u = new URL(url.href);
  const fragment = new URLSearchParams({ code });
  const lang = process.env.RELAIS_LANG;
  if (lang === 'en' || lang === 'fr' || lang === 'system') fragment.set('lang', lang);
  u.hash = fragment.toString();
  return u;
}

// The dashboard lives as long as this conversation. The sign-in code goes to
// the desktop browser, never to the model, ticket, transcript or launcher log.
export function conversationViews(
  c: Client,
  open = browser,
  live?: () => import('./meter.js').LiveChat,
) {
  let instance: Server | undefined;
  let localURL: string | undefined;
  const cards = new Set<() => void>();
  return {
    live,
    // The local URL contains a random handle only. The first valid navigation
    // consumes it. Neither the handle nor the underlying secret goes to MCP.
    async reveal(kind: 'invite' | 'web-code', account: string, code: string, expires: number) {
      const path = '/' + randomUUID();
      const worker = c.profile.url!;
      let host = '',
        shown = false;
      const listener = createServer((req, res) => {
        if (
          shown ||
          req.method !== 'GET' ||
          req.url !== path ||
          req.headers.host !== host ||
          req.headers.origin ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'none')
        ) {
          res.writeHead(404).end();
          return;
        }
        shown = true;
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy':
            "default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none';frame-ancestors 'none'",
          Connection: 'close',
        });
        res.end(codeCard(kind, account, code, worker, expires));
        close();
      });
      function close() {
        cards.delete(close);
        clearTimeout(timer);
        listener.close();
      }
      const timer = setTimeout(close, Math.max(1000, Math.min(60000, expires - Date.now()))).unref();
      cards.add(close);
      try {
        listener.listen(0, '127.0.0.1');
        await once(listener, 'listening');
        listener.unref();
        const address = listener.address();
        ensure(address && typeof address !== 'string');
        host = '127.0.0.1:' + address.port;
        if ((await open(new URL('http://' + host + path))) || shown) return 'browser';
      } catch {
        // A terminal can show the credential when a desktop is unavailable.
      }
      close();
      if (process.stderr.isTTY && process.stdin.isTTY) {
        console.error('\nClaude Relais · ' + account + ' · ' + worker + '\n' + code + '\n');
        return 'terminal';
      }
      return undefined;
    },
    async dashboard(filters: { project?: string; space?: string } = {}) {
      if (c.db && !instance) {
        const local = await server(c.db, 0, 'local', live);
        instance = local.instance;
        instance.unref();
        localURL = local.url;
      }
      const url = new URL(localURL ?? c.profile.url!);
      for (const [key, value] of Object.entries(filters)) if (value) url.searchParams.set(key, value);
      const { code } = await c.request('/api/auth/code', {});
      ensure(typeof code === 'string', 409, 'Dashboard sign-in unavailable');
      const opened = await open(signInURL(url, code));
      if (!opened && process.stderr.isTTY) console.error('\n' + url.href + ' · ' + code + '\n');
      return {
        opened,
        dashboard: url.href,
        local: !!c.db,
        ...(!opened
          ? { hint: 'No desktop browser. The one-time code is shown only in the interactive terminal.' }
          : {}),
      };
    },
    async guide() {
      const link = guideLink();
      return { opened: await open(new URL(link)), guide: link };
    },
    close() {
      for (const close of cards) close();
      instance?.close();
      instance?.closeAllConnections();
      instance = undefined;
      localURL = undefined;
    },
  };
}
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function codeCard(
  kind: 'invite' | 'web-code',
  account: string,
  code: string,
  worker: string,
  expires: number,
) {
  const l = (en: string, fr: string) => (language() === 'fr' ? fr : en);
  const title =
    kind === 'invite'
      ? l('Device invitation', 'Invitation d’un poste')
      : l('Dashboard access', 'Accès au tableau de bord');
  const how =
    kind === 'invite'
      ? l(
          'Enter the code at the hidden prompt during Relais setup on the new device.',
          'Saisis le code à l’invite masquée pendant la configuration de Relais sur le nouveau poste.',
        )
      : l(
          'Open this address and paste the code on the dashboard sign-in page.',
          'Ouvre cette adresse puis colle le code sur la page de connexion au tableau de bord.',
        );
  return `<!doctype html><html lang="${language()}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>Claude Relais · ${title}</title>
  <style>
  :root{color-scheme:dark;--bg:#0f0f10;--card:#1f1f22;--fg:#f2f2f0;--accent:#ff8a65}
  @media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f1f1ef;--card:#fff;--fg:#141414;--accent:#b43e1d}}
  body{margin:0;display:grid;place-items:center;min-height:100vh;background:var(--bg);color:var(--fg);font:16px/1.5 "IBM Plex Sans",system-ui,sans-serif;overflow-wrap:anywhere}
  main{max-width:34rem;padding:clamp(20px,4vw,36px);border-radius:20px;margin:16px;background:var(--card);min-width:0}
  h1{line-height:1.13;letter-spacing:-.03em}b{color:var(--accent)}
  code{display:block;font:16px/1.4 "IBM Plex Mono",monospace;user-select:all;border-radius:12px;padding:14px;background:var(--bg);margin:7px 0 18px}
  </style></head><body><main><b>Claude Relais · ${escape(account)}</b><h1>${title}</h1>
  <p>${l('Share these two values only with the recipient over a private channel. Keep the code out of the conversation.', 'Transmets ces deux valeurs au destinataire par un canal privé. Garde le code en dehors de la conversation.')}</p>
  <strong>${l('Address', 'Adresse')}</strong><code>${escape(worker)}</code>
  <strong>${l('One-time code · expires at', 'Code à usage unique · expire à')} ${new Date(expires).toLocaleTimeString(language())}</strong><code>${escape(code)}</code>
  <p>${how}</p><small>${l('This page opens once. Close it after copying the code.', 'Cette page ne s’ouvre qu’une fois. Ferme-la après avoir copié le code.')}</small></main></body></html>`;
}

// A large review stays on the working device instead of being sent twice
// through the model. The static sheet can neither approve nor publish.
export function reviewSheet(
  t: Ticket,
  diff: string,
  branch: string,
  delivery: string,
  worktree: string,
) {
  const e = t.evidence!;
  const l = (en: string, fr: string) => (language() === 'fr' ? fr : en);
  const path = join(dir(join(root(), 'jobs', t.id)), 'review-' + e.sha + '.html');
  const tmp = path + '.' + randomUUID() + '.tmp';
  const lines = diff
    .split('\n')
    .map((line) => {
      const kind = /^diff --git /.test(line)
        ? 'file'
        : /^(\+[^+]|[+]$)/.test(line)
          ? 'added'
          : /^(-[^-]|-$)/.test(line)
            ? 'removed'
            : '';
      return kind ? `<span class="${kind}">${escape(line)}</span>` : escape(line);
    })
    .join('\n');
  const fields = [
    [l('Destination', 'Destination'), delivery + ' · ' + branch],
    ['Commit', e.sha],
    [l('Acceptance criteria', 'Critères'), t.criteria],
    [l('Checks', 'Contrôles'), e.gates.join('\n')],
    [l('Review', 'Revue'), e.review],
    [l('Assumptions', 'Hypothèses'), e.assumptions.join('\n')],
    [l('Inspect files here', 'Fichiers à examiner ici'), worktree],
  ]
    .filter((x) => x[1])
    .map(([label, value]) => `<dt>${label}</dt><dd>${escape(value!)}</dd>`)
    .join('');
  const text = `<!doctype html><html lang="${language()}"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>Claude Relais · ${t.id}</title>
  <style>
  :root{color-scheme:dark;--bg:#0f0f10;--card:#1f1f22;--fg:#f2f2f0;--accent:#ff8a65;--add:#59cc8b;--remove:#ff9082}
  @media(prefers-color-scheme:light){:root{color-scheme:light;--bg:#f1f1ef;--card:#fff;--fg:#141414;--accent:#b43e1d;--add:#167342;--remove:#aa321d}}
  body{max-width:1080px;padding:24px 16px;margin:auto;background:var(--bg);color:var(--fg);font:16px/1.5 "IBM Plex Sans",system-ui,sans-serif;overflow-wrap:anywhere}
  b,.file{color:var(--accent)}h1{font-size:clamp(24px,4vw,36px);line-height:1.15;letter-spacing:-.03em}
  dl,pre{background:var(--card);border-radius:16px;padding:20px;white-space:pre-wrap}
  dl{display:grid;grid-template-columns:1fr 4fr;gap:12px}dt{font-weight:600}dd{margin:0}
  pre{font:14px/1.5 "IBM Plex Mono",monospace}.added{color:var(--add)}.removed{color:var(--remove)}
  @media(max-width:600px){dl{grid-template-columns:1fr}dd{margin-top:-6px}}
  </style></head>
  <body><b>Claude Relais · ${t.project} · ${t.id}</b><h1>${escape(t.title)}</h1>
  <p>${l('Read-only local copy. Check binary files and visual changes in the worktree. Give your decision in the conversation.', 'Copie locale en lecture seule. Vérifie les fichiers binaires et le rendu dans le worktree. Donne ta décision dans la conversation.')}</p>
  <dl>${fields}</dl><pre>${lines}</pre>
  <b>${l('End of diff', 'Fin des modifications')} · ${e.sha.slice(0, 12)}</b></body></html>`;
  writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
  renameSync(tmp, path);
  return pathToFileURL(path);
}
