import { randomBytes, randomUUID } from 'node:crypto';
import { connectDesk, until } from '../tests/fixtures/native.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, openSync, closeSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';
import { chromium, expect, request } from '@playwright/test';
import config from '../playwright.config.mjs';
import { strict as assert } from 'node:assert';
const exe = config.use.launchOptions;
process.umask(0o077);
const temp = mkdtempSync(join(tmpdir(), 'relais-https-'));
const key = join(temp, 'local.key'),
  cert = join(temp, 'local.crt'),
  vars = join(temp, '.dev.vars'),
  log = join(temp, 'test.log');
const server = createServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const host = '127.0.0.1',
  port = String(server.address().port),
  url = 'https://' + host + ':' + port;
server.close();
const env = {
  ...process.env,
  CI: 'true',
  WRANGLER_SEND_METRICS: 'false',
  RELAIS_HOME: join(temp, 'isolated'),
  RELAIS_DEVICE: 'Synthetic',
  RELAIS_CLAUDE: '/usr/bin/false',
};
delete env.RELAIS_PROFILE;
const fd = openSync(log, 'w', 0o600);
const cleanups = [];
const cli = (args, input = '') =>
  JSON.parse(
    execFileSync(
      resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais'),
      [...args, '--json'],
      {
        encoding: 'utf8',
        env: { ...env, RELAIS_CA_CERT: cert },
        input,
        timeout: 15000,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    ),
  );
const wrangler = resolve('node_modules/.bin/wrangler');
let background, browser;
try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:localhost',
      '-addext',
      'basicConstraints=critical,CA:FALSE',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: ['ignore', fd, fd] },
  );
  const bootstrap = randomBytes(32).toString('hex');
  writeFileSync(vars, 'RELAIS_BOOTSTRAP=' + bootstrap + '\n');
  execFileSync(wrangler, ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', temp], {
    env,
    stdio: ['ignore', fd, fd],
    timeout: 30000,
  });
  background = spawn(
    wrangler,
    [
      'dev',
      '--local',
      '--local-protocol',
      'https',
      '--https-key-path',
      key,
      '--https-cert-path',
      cert,
      '--port',
      port,
      '--ip',
      host,
      '--env-file',
      vars,
      '--persist-to',
      temp,
      '--log-level',
      'warn',
    ],
    { env, detached: true, stdio: ['ignore', fd, fd] },
  );
  let listening = false;
  for (let i = 0; i < 100; i++) {
    if (background.exitCode !== null) throw new Error('Could not start Wrangler');
    try {
      execFileSync('curl', ['--max-time', '2', '--cacert', cert, '-fsS', url + '/api/health'], {
        stdio: 'ignore',
      });
      listening = true;
      break;
    } catch {
      await delay(200);
    }
  }
  assert.ok(listening, 'Wrangler HTTPS unavailable on loopback');
  cli(['login', url, '--profile', 'trial', '--bootstrap', '--account', 'owner'], bootstrap);
  cli(['admin', 'account', 'lea']);
  const tickets = {};
  for (const project of ['visible', 'hidden']) {
    cli(['admin', 'project', project, '--space', 'Workspace-' + project]);
    tickets[project] = cli([
      'quick',
      'Ticket ' + project,
      '--project',
      project,
      '--scope',
      'src/item.ts',
      '--no-run',
    ]);
  }
  cli(['admin', 'grant', 'lea', 'visible', 'reader']);
  const { code } = cli(['admin', 'web-code', 'lea']);
  browser = await chromium.launch(exe);
  // The generated localhost certificate is trusted only by the synthetic CLI and curl.
  // The disposable browser receives a separate context, with all off-origin traffic blocked.
  const context = await browser.newContext({
    locale: 'fr-FR',
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 840 },
  });
  const page = await context.newPage();
  const signals = [];
  page.on('websocket', (socket) => {
    assert.equal(socket.url(), url.replace('https:', 'wss:') + '/api/live');
    socket.on('framereceived', (event) => signals.push(event.payload));
  });
  const offsite = [];
  await context.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === url) return route.continue();
    offsite.push(origin);
    return route.abort();
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(url + '/#code=' + code);
  await expect(page.locator('button.row')).toHaveCount(1);
  await expect(page.getByText('Ticket visible')).toHaveCount(1);
  await expect(page.getByText('Ticket hidden')).toHaveCount(0);
  await page.getByRole('navigation').getByRole('button', { name: 'Projets' }).click();
  await expect(page.locator('.project')).toHaveCount(1);
  await expect(page.locator('.project')).toContainText('Workspace-visible');
  await expect(page.locator('.project')).not.toContainText('Workspace-hidden');
  await page.locator('[data-project=visible]').click();
  await expect(page.locator('button.row')).toHaveCount(1);
  for (const [file, type] of [
    ['icon.svg', 'image/svg+xml'],
    ['icon-256.png', 'image/png'],
    ['fonts/sans-600.woff2', 'font/woff2'],
  ]) {
    const response = await context.request.get(url + '/' + file);
    assert.ok(response.ok() && response.headers()['content-type'].startsWith(type), file + ' MIME');
  }
  assert.ok(!page.url().includes(code));
  const cookies = await context.cookies();
  const cookie = cookies.find((x) => x.name === '__Host-relais');
  assert.ok(cookie?.secure && cookie.httpOnly && cookie.sameSite === 'Strict');
  assert.equal(await page.evaluate(() => document.cookie), '');
  const req = await context.request.post(url + '/api/tickets', { data: { title: 'refus' } });
  assert.equal(req.status(), 403);
  const duplicate = await context.request.post(url + '/api/auth/login', { data: { code } });
  assert.equal(duplicate.status(), 401);
  await page.getByText('Ticket visible').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await until(() => signals.includes('ready'), 'live browser subscription');
  const profile = JSON.parse(
    readFileSync(join(env.RELAIS_HOME, 'profiles', 'trial', 'profile.json'), 'utf8'),
  );
  const client = await connectDesk(
    { after: (fn) => cleanups.push(fn) },
    temp,
    {
      ...env,
      RELAIS_CA_CERT: cert,
      RELAIS_PROFILE: 'trial',
      RELAIS_NOTIFY: 'off',
      RELAIS_QUESTIONS: 'terminal',
      RELAIS_DESK: '1',
    },
    profile,
    ['visible'],
    { notify: false },
  );
  const api = await request.newContext({
    baseURL: url,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { authorization: 'Bearer ' + profile.token },
  });
  try {
    const ticket = cli(['show', tickets.visible.id]).ticket;
    const change = async (t, action, params) => {
      const res = await api.post('/api/tickets/' + t.id + '/' + action, {
        data: { ...params, rev: t.rev },
        maxRedirects: 0,
      });
      assert.equal(res.ok(), true, action + ' ' + res.status());
      return (await res.json()).ticket;
    };
    const active = await change(ticket, 'claim', { session: randomUUID() });
    await change(active, 'ask', {
      text: 'Which format?',
      choices: ['CSV', 'JSON'],
      recommendation: 'CSV',
    });
    await until(() => client.line.includes('Which format?'), 'native WSS question');
    await until(() => signals.includes('change'), 'browser WSS update');
  } finally {
    await api.dispose();
  }
  cli(['admin', 'revoke', 'lea', 'visible']);
  await expect(page.locator('button.row')).toHaveCount(0);
  await expect(page.getByText('Aucun projet accessible')).toBeVisible();
  assert.ok(signals.every((m) => ['ready', 'change', 'revoked'].includes(m)));
  assert.deepEqual(errors, []);
  assert.deepEqual(offsite, []);
  console.log(
    'Wrangler HTTPS, D1, native CLI and Chromium passed · login, __Host- cookie, read-only access, single-use code, rejected writes, private WSS alerts and automatic revocation. No cross-origin requests.',
  );
} catch (e) {
  const redact = (raw) => raw.replace(/[0-9a-f]{48,}/gi, '…');
  console.error(redact(readFileSync(log, 'utf8')).slice(-650), redact(String(e)).slice(0, 500));
  process.exitCode = 1;
} finally {
  for (const cleanup of cleanups) await cleanup();
  await browser?.close();
  if (background && background.exitCode === null) {
    process.kill(-background.pid, 'SIGTERM');
    await Promise.race([once(background, 'exit'), delay(2000, undefined, { ref: false })]);
  }
  closeSync(fd);
  rmSync(temp, { force: true, recursive: true });
}
