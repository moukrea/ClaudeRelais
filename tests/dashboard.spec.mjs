import { pick } from './pick.mjs';
import { test, expect } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from './fixtures/http.mjs';
test.use({ locale: 'fr-FR', colorScheme: 'light', reducedMotion: 'reduce' });
async function capture(page, info, name, fullPage = false) {
  // Playwright injects an inline stylesheet for WebKit screenshots. Keep the
  // strict CSP and console checks intact, and collect these images on the other engines.
  if (info.project.use.browserName === 'webkit') return;
  await page.screenshot({ path: info.outputPath(name + '.png'), fullPage });
}
let c, url, clean, reader, serve;
test.beforeAll(async () => {
  const { suite } = await import('./fixtures/bridge.mjs');
  const studio = suite('ui', (fn) => {
    clean = fn;
  });
  serve = (input) =>
    studio.serve('board', input, studio.home, { RELAIS_LANG: 'fr', RELAIS_DEVICE: 'Atelier' });
  const { value } = await serve({ seed: true, source: 'local' });
  url = value.url;
  c = new Client(value.profile, url);
  const { emptyUsage } = await import('../dist/core/types.js');
  const topic = join(studio.env.RELAIS_HOME, 'profiles/local/topics/sample');
  mkdirSync(topic, { recursive: true });
  for (const [project, count] of [
    ['atlas', 125],
    ['registre', 250],
  ]) {
    appendFileSync(
      join(topic, 'usage.jsonl'),
      JSON.stringify({
        at: Date.now(),
        role: 'lead',
        session: 'private-session',
        ok: true,
        project,
        usage: { ...emptyUsage(), input: count, output: 25, requests: 1, peak: count + 25 },
      }) + '\n',
    );
  }
  const { code } = await c.admin('invite', { account: 'lea' });
  const enroll = await fetch(url + '/api/auth/enroll', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, label: 'Laptop' }),
  });
  reader = new Client(await enroll.json(), url);
  await c.admin('grant', { account: 'lea', project: 'atlas', role: 'reader' });
});
test.afterAll(async () => {
  await clean?.();
});
for (const [width, height] of [
  [1440, 930],
  [390, 844],
  [320, 760],
]) {
  test('Navigation and sign-in at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text());
    });
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Accéder aux tickets' })).toBeVisible();
    await capture(page, info, 'login-' + width);
    await page.locator('#code').fill((await c.request('/api/auth/code', {})).code);
    await page.getByText('Se connecter').click();
    await expect(page.locator('button.row')).toHaveCount(7);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(await overflow()).toBe(false);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page
        .locator('.pills button')
        .evaluateAll((elements) =>
          elements.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.innerText),
        ),
    ).toEqual([]);
    await capture(page, info, 'board-' + width);
    await page.getByText('Vérifier le lien de désinscription').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Consommation mesurée')).toBeVisible();
    await expect(page.getByText('Découvertes hors périmètre')).toBeVisible();
    // The delivery is settled here. Its diff stays on the device, one command away.
    await expect(page.getByRole('button', { name: 'Approuver la livraison' })).toBeVisible();
    const message = page.locator('.callout .command code');
    await expect(message).toHaveText(/^claude-relais diff R-[A-F0-9]{10}$/);
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (s) => {
            window.copiedMessage = s;
          },
        },
      }),
    );
    await page.getByRole('button', { name: 'Copier la commande' }).click();
    expect(await page.evaluate(() => window.copiedMessage)).toEqual(await message.textContent());
    await capture(page, info, 'detail-' + width);
    expect(await overflow()).toBe(false);
    await page.keyboard.press('Escape');
    await page.locator('#search').fill('importées');
    await expect(page.locator('button.row')).toHaveCount(1);
    await page.locator('#search').fill('');
    await expect(page.locator('button.row')).toHaveCount(7);
    await pick(page, 'space', 'Atelier');
    await expect(page.locator('button.row')).toHaveCount(6);
    await page.getByRole('button', { name: 'Filtres', exact: true }).click();
    await pick(page, 'route', 'Express');
    await expect(page.locator('button.row')).toHaveCount(1);
    await page.getByRole('button', { name: 'Consommation', exact: true }).click();
    await expect(page.getByText('Répartition des tokens')).toBeVisible();
    await expect(page.locator('.device-usage')).toContainText('150 tokens');
    await page.getByRole('combobox', { name: 'Période' }).click();
    await page.getByRole('listbox').getByRole('option', { name: '30 derniers jours' }).click();
    await expect(page.locator('button.costRow').first()).toBeVisible();
    await expect(page.locator('.expressStats')).toContainText('1 tentative');
    await capture(page, info, 'usage-' + width);
    expect(await overflow()).toBe(false);
    await page.locator('button.costRow').filter({ hasText: 'Express' }).click();
    await expect(page.getByText('Créés depuis 30 jours', { exact: false })).toBeVisible();
    await expect(page.locator('button.row')).toHaveCount(1);
    await page.getByRole('button', { name: 'Réglages' }).click();
    await capture(page, info, 'settings-' + width);
    await page.getByRole('button', { name: 'Déconnexion' }).click();
    await expect(page.locator('#code')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test('Counts, cards and usage follow the workspace and project', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const code = (await c.request('/api/auth/code', {})).code;
  await page.setViewportSize({ width: 1080, height: 790 });
  await page.goto(url + '/#code=' + code);
  const nav = (name) => page.getByRole('navigation').getByRole('button', { name });
  await expect(nav('Tickets')).toContainText('7');
  await expect(nav('À traiter')).toContainText('2');
  await nav('Projets').click();
  await expect(page.locator('.project')).toHaveCount(4);
  await capture(page, info, 'projects', true);
  await pick(page, 'space', 'Atelier');
  await expect(page.locator('.project')).toHaveCount(3);
  await expect(nav('Tickets')).toContainText('6');
  await expect(nav('À traiter')).toContainText('1');
  await expect(
    page.locator('.project').filter({ hasText: 'Prisme' }).locator('progress'),
  ).toHaveAttribute('value', '1');
  await page.getByRole('button', { name: '1 à traiter' }).click();
  await expect(page.locator('#project')).toHaveValue('courrier');
  await expect(page.locator('button.row')).toHaveCount(1);
  await expect(page.locator('button.row')).toContainText('À valider');
  await nav('Consommation').click();
  await expect(page.locator('button.costRow')).toHaveCount(2);
  await pick(page, 'project', 'Prisme');
  await expect(page.locator('button.costRow')).toHaveCount(1);
  await expect(page.locator('button.costRow')).toContainText('2 / 2');
  await expect(page.locator('.coordination')).toContainText('1 reprise');
  await expect(page.locator('.coordination')).toContainText('8 requêtes');
  await expect(page.locator('.coordination')).toContainText('déjà dans le total');
  await pick(page, 'days', '7 derniers jours');
  await expect(page.locator('button.costRow')).toContainText('1 / 1');
  await expect(page.locator('.coordination')).toHaveCount(0);
  await page.locator('button.costRow').click();
  await expect(page.locator('button.row')).toHaveCount(1);
  await expect(page.locator('button.row')).toContainText('champ de recherche');
  await page.locator('[data-action=period]').click();
  await expect(page.locator('button.row')).toHaveCount(2);
  await page.locator('[data-state=delivered]').click();
  await expect(page.locator('button.row')).toHaveCount(1);
  await expect(page.locator('button.row')).toContainText('Livré');
  await page.keyboard.press('/');
  await expect(page.locator('#search')).toBeFocused();
  await page.locator('#search').fill('absent');
  await expect(page.getByText('Aucun résultat')).toBeVisible();
  await page.locator('.empty button').click();
  await expect(page.locator('button.row')).toHaveCount(2);
  await page.locator('[data-action=filters]').click();
  await pick(page, 'risk', 'Risque haut');
  await expect(page.getByText('Aucun résultat')).toBeVisible();
  expect(errors).toEqual([]);
});
test('Device totals belong to the owner browser, obey filters and never expose sessions', async ({
  page,
}) => {
  for (const [user, expected] of [
    [c, 200],
    [reader, 404],
  ]) {
    const cookie = await fetch(url + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: (await user.request('/api/auth/code', {})).code }),
    });
    const session = cookie.headers.get('set-cookie').split(';')[0];
    const get = (path) => fetch(url + '/api/' + path, { headers: { cookie: session } });
    const result = await get('device-usage');
    expect(result.status).toBe(expected);
    const overview = await (await get('me?overview=1')).json();
    expect(!!overview.deviceUsage).toBe(user === c);
    if (user === c) {
      const body = await result.text();
      expect(body).not.toContain('private-session');
      expect(body).not.toContain('atlas');
      expect(JSON.parse(body)).toMatchObject({ tokens: 425, chat: 425, implementation: 0, requests: 2 });
      expect((await (await get('device-usage?project=atlas')).json()).tokens).toBe(150);
      expect((await (await get('device-usage?space=Atelier&project=registre')).json()).tokens).toBe(0);
      expect((await get('device-usage?days=invalid')).status).toBe(400);
    }
  }
  await page.goto(url + '/?metrics=1#code=' + (await reader.request('/api/auth/code', {})).code);
  await expect(page.locator('#metrics')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.device-usage')).toHaveCount(0);
});
test('The browser identifies demo tickets', async ({ page }) => {
  const { value: demo, close } = await serve({ source: 'demo' });
  try {
    const code = (await c.request('/api/auth/code', {})).code;
    await page.goto(demo.url + '/#code=' + code);
    await expect(page.locator('.sub')).toContainText('Démo');
    await page.getByText('Vérifier le lien de désinscription').click();
    await expect(page.locator('.callout')).toContainText('Ticket fictif');
    await expect(page.locator('.callout code')).toHaveCount(0);
  } finally {
    await close();
  }
});
test('System theme, local preferences, single-use codes and languages', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const code = (await c.request('/api/auth/code', {})).code;
  await page.setViewportSize({ width: 1080, height: 700 });
  await page.goto(url);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.locator('#code').fill(code);
  await page.locator('[data-action=settings]').click();
  await page.locator('[value=en]+span').click();
  await expect(page.getByRole('dialog')).toContainText('Settings');
  await page.keyboard.press('Escape');
  await expect(page.locator('#code')).toHaveValue(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('button.row')).toHaveCount(7);
  await expect(page.locator('button.row').first()).toContainText(/\d min ago/);
  await expect(page.locator('button.row').first()).toContainText('In progress');
  await capture(page, info, 'dark-en');
  await page.getByRole('button', { name: 'Settings' }).click();
  await capture(page, info, 'settings-dark');
  await page.locator('[value=teal]+span').click();
  await page.locator('[value=light]+span').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mark')).toHaveCSS('background-color', 'rgb(13, 140, 156)');
  await page.reload();
  await expect(page.locator('button.row')).toHaveCount(7);
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(html).toHaveAttribute('data-accent', 'teal');
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({
    'relais.lang': 'en',
    'relais.theme': 'light',
    'relais.accent': 'teal',
  });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.locator('#code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#loginerror')).toContainText('Invalid or expired code');
  expect(errors).toEqual([]);
});
test('Unsupported system preferences fall back to English and dark', async ({ browser }) => {
  const page = await browser.newPage({ locale: 'es-ES' });
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => real(q.includes('prefers-color-scheme') ? 'not all' : q);
  });
  await page.goto(url);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.locator('[data-action=settings]').click();
  await expect(page.locator('[name=lang][value=system]')).toBeChecked();
  await page.locator('[value=fr]+span').click();
  await expect(html).toHaveAttribute('lang', 'fr');
  await page.locator('[name=lang][value=system]+span').click();
  await expect(html).toHaveAttribute('lang', 'en');
  await page.close();
});
test('Readers see only their own project and lose access on revocation', async ({ page }) => {
  const code = (await reader.request('/api/auth/code', {})).code;
  await page.goto(url + '/#code=' + code);
  await expect(page.locator('button.row')).toHaveCount(2);
  expect(page.url()).not.toContain(code);
  await expect(page.getByText('Registre')).toHaveCount(0);
  await page.locator('[data-action=projects]').click();
  await expect(page.locator('.project')).toHaveCount(1);
  await expect(page.locator('.project')).toContainText('Lecture');
  await expect(page.locator('.project')).toContainText('2 tickets');
  await page.locator('[data-project=atlas]').click();
  await expect(page.locator('button.row')).toHaveCount(2);
  await c.admin('revoke', { account: 'lea', project: 'atlas' });
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await expect(page.locator('button.row')).toHaveCount(0);
  await expect(page.getByText('Aucun projet accessible')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Atlas');
  await expect(page.locator('body')).not.toContainText('claude-relais init');
});
test('The browser clears expired sessions and displays shared content as text', async ({
  page,
}, info) => {
  const title = '<img src=x onerror=alert(1)> & "title"';
  const ticket = await c.create({
    project: 'atlas',
    origin: 'ui',
    title,
    criteria: '<script>window.injected=true</script>',
    scope: ['src'],
    proof: 'command',
  });
  await page.clock.install();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  const code = (await c.request('/api/auth/code', {})).code;
  await page.goto(url + '/?ticket=' + ticket.id + '#code=' + code);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('#ticketTitle')).toHaveText(title);
  await expect(page.getByRole('dialog').locator('img,script')).toHaveCount(0);
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
  await capture(page, info, 'dark');
  await page.clock.fastForward(8 * 3600000 + 3000);
  await expect(page.locator('#code')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(title);
});
test('Pagination and history preserve filters', async ({ page }) => {
  for (let n = 0; n < 24; n++)
    await c.create({
      project: 'atlas',
      origin: 'ui',
      title: 'Lot ' + n,
      criteria: 'Élément du lot',
      scope: ['src'],
      proof: 'command',
    });
  const code = (await c.request('/api/auth/code', {})).code;
  await page.goto(url + '/?q=Lot&project=atlas#code=' + code);
  await expect(page.locator('button.row')).toHaveCount(20);
  await page.getByRole('button', { name: 'Page suivante' }).click();
  await expect(page.locator('button.row')).toHaveCount(4);
  await page.locator('button.row').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('button.row')).toHaveCount(4);
  await expect(page.locator('#search')).toHaveValue('Lot');
});

test('Custom controls keep focus, slide the marker and respect reduced motion', async ({ page }) => {
  const issues = [];
  page.on('pageerror', (error) => issues.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(message.text());
  });
  const code = (await c.request('/api/auth/code', {})).code;
  await page.goto(url + '/#code=' + code);
  const space = page.getByRole('combobox', { name: 'Espace' });
  await space.focus();
  await space.press('Enter');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('a');
  await page.keyboard.press('Enter');
  await expect(space).toBeFocused();
  await expect(page.locator('#space')).toHaveValue('Atelier');
  await expect(page.locator('#project option')).toHaveCount(4);
  await expect(page.locator('#project option[value="registre"]')).toHaveCount(0);
  await page.mouse.move(2, 2);
  const settings = page.locator('[data-action=settings]');
  await settings.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Réglages');
  await settings.click();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.locator('.swatches label').first().hover();
  await expect(page.locator('dialog[open] [role=tooltip]')).toHaveText('Corail');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const indicator = page.locator('.tabs .rail-indicator');
  // How far the marker stands from the current tab.
  const gap = () =>
    indicator.evaluate((el) => {
      const from = el.getBoundingClientRect();
      const to = el.parentElement.querySelector('[aria-current]').getBoundingClientRect();
      return Math.max(Math.abs(from.left - to.left), Math.abs(from.width - to.width));
    });
  await page.locator('[data-action=inbox]').click();
  await expect(page.locator('.inbox-help')).toHaveAttribute(
    'href',
    'https://moukrea.github.io/ClaudeRelais/fr/#question-inbox',
  );
  expect(await indicator.evaluate((el) => el.getAnimations().length)).toBe(0);
  expect(await gap()).toBeLessThan(1.6);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const timing = await page.evaluate(() => {
    document.querySelector('[data-action=projects]').click();
    const animation = document.querySelector('.tabs .rail-indicator').getAnimations()[0];
    return animation?.effect.getTiming().duration;
  });
  expect(timing).toBe(380);
  await expect.poll(gap).toBeLessThan(1.6);
  expect(issues).toEqual([]);
});

test('The read-only inbox follows incoming questions, updates a visible decision, then filters the subject across projects', async ({
  page,
}) => {
  const { randomUUID } = await import('node:crypto');
  const label = 'Exports & labels';
  const userWrites = [];
  const reads = [];
  await c.admin('project', { project: 'counter', spaces: ['Messenger'] });
  let t = await c.create({
    project: 'counter',
    origin: 'chat',
    topic: label,
    title: 'Export rows',
    criteria: 'One useful file',
    scope: ['src'],
    proof: 'command',
  });
  await page.clock.install();
  const code = (await c.request('/api/auth/code', {})).code;
  await page.goto(url + '/?project=counter&inbox=1#code=' + code);
  await expect(page.getByText('Aucune réponse attendue')).toBeVisible();
  page.on('request', (req) => {
    if (req.method() !== 'GET') userWrites.push(req.url());
    else if (req.url().includes('/api/')) reads.push(req.url());
  });
  await page.waitForLoadState('networkidle');
  reads.length = 0;
  await page.clock.fastForward(30 * 60 * 1000);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  expect(reads).toEqual([]);
  t = await c.change(t, 'claim', { session: randomUUID() });
  // The question shows an image and a sound, read from the service itself.
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const wav = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([40, 0, 0, 0]),
    Buffer.from('WAVEfmt '),
    Buffer.alloc(32),
  ]).toString('base64');
  const media = '/api/tickets/' + t.id + '/media';
  await c.request(media, { n: 1, name: 'format.png', data: png });
  await c.request(media, { n: 7, name: 'tone.wav', data: wav });
  t = await c.change(t, 'ask', {
    text: 'Which format?',
    choices: ['CSV', 'JSON'],
    recommendation: 'CSV',
    audience: 'manager',
    media: [1, 7],
  });
  await expect(page.locator('.topic-group')).toContainText(label);
  await page.locator('button.row').first().click();
  await expect(page.getByRole('dialog')).toContainText('Which format?');
  await expect(page.getByRole('dialog')).toContainText('responsable');
  const picture = page.getByRole('dialog').locator('.media img');
  await expect(picture).toHaveAttribute('alt', 'format.png');
  await expect.poll(() => picture.evaluate((el) => el.complete && el.naturalWidth)).toBe(1);
  await expect(page.getByRole('dialog').locator('.media audio')).toHaveAttribute(
    'aria-label',
    'tone.wav',
  );
  t = await c.change(t, 'answer', { text: 'CSV', resume: true });
  await expect(page.getByRole('dialog')).toContainText('Réponse reçue');
  await page.locator('#detail [data-topic]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.period')).toContainText(label);
  await expect(page.locator('button.row')).toHaveCount(1);
  expect(new URL(page.url()).searchParams.get('topic')).toBe(label);
  await c.change(t, 'resume', { session: randomUUID() });
  await expect(page.locator('button.row')).toHaveCount(0);
  expect(userWrites).toEqual([]);
});
test('A question, a plan and a delivery are settled from the board. A read-only board only shows them', async ({
  page,
  browser,
}, info) => {
  const { randomUUID } = await import('node:crypto');
  const sha = 'c'.repeat(40);
  await c.admin('project', { project: 'quay', spaces: ['Messenger'] });
  let t = await c.create({
    project: 'quay',
    origin: 'chat',
    title: 'Export the quay list',
    criteria: 'One useful file',
    scope: ['src'],
    proof: 'command',
  });
  const read = async () => (await c.request('/api/tickets/' + t.id)).ticket;
  const start = async () =>
    (t = await c.change(await read(), t.started ? 'resume' : 'claim', { session: randomUUID() }));
  const dialog = page.getByRole('dialog');
  // While a ticket is open, messages appear inside it.
  const toast = dialog.getByRole('status');
  const { account } = (await c.request('/api/me')).actor;
  await start();
  t = await c.change(t, 'ask', {
    text: 'Which format?',
    choices: ['CSV', 'JSON'],
    recommendation: 'CSV',
  });
  const code = (await c.request('/api/auth/code', {})).code;
  await page.goto(url + '/?project=quay&inbox=1#code=' + code);
  await expect(page.locator('.readonly')).toHaveCount(0);
  await page.locator('button.row').first().click();
  await expect(dialog).toContainText('Which format?');
  // Nothing is sent without an answer.
  await dialog.getByRole('button', { name: 'Répondre' }).click();
  await expect(toast).toContainText('Choisis une réponse');
  await dialog.getByText('JSON', { exact: true }).click();
  // A large photo is sent smaller, a sound as it is, and one is taken back.
  const photo = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1400;
    const paper = canvas.getContext('2d');
    const noise = paper.createImageData(1400, 1400);
    for (let k = 0; k < noise.data.length; k++) noise.data[k] = k % 4 === 3 ? 255 : (k * 7919) % 251;
    for (let k = 0; k < noise.data.length; k += 4) noise.data[k] = Math.random() * 256;
    paper.putImageData(noise, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  expect(photo.length).toBeGreaterThan(1_400_000);
  const wave = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(60)]);
  const picker = dialog.getByLabel('Joindre une image ou un son');
  await picker.setInputFiles([
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') },
    { name: 'voice.wav', mimeType: 'audio/wav', buffer: wave },
  ]);
  await picker.setInputFiles({ name: 'other.wav', mimeType: 'audio/wav', buffer: wave });
  await expect(dialog.locator('.joins li')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Retirer other.wav' }).click();
  // A live update keeps them.
  t = await c.change(t, 'note', { text: 'Still waiting' });
  await expect(dialog.locator('.timeline')).toContainText('Still waiting');
  await expect(dialog.locator('.joins li')).toHaveCount(2);
  await capture(page, info, 'attachments');
  await dialog.getByRole('button', { name: 'Répondre' }).click();
  await expect(dialog).toContainText('Réponse reçue');
  await expect(dialog.locator('.timeline audio')).toHaveCount(1);
  const image = dialog.getByRole('img', { name: 'photo.jpg' });
  // The ticket may be drawn again meanwhile, which puts another picture there.
  await expect(async () => {
    await image.scrollIntoViewIfNeeded({ timeout: 1000 });
    expect(await image.evaluate((x) => x.naturalWidth)).toBeGreaterThan(500);
  }).toPass();
  t = await read();
  expect([t.state, t.lastAnswer, t.resumeRequested]).toEqual(['paused', 'JSON', true]);

  await start();
  t = await c.change(t, 'plan', { text: 'Write the exporter, then its test', high: true });
  await expect(dialog).toContainText('Write the exporter');
  await dialog.getByRole('button', { name: 'Refuser' }).click();
  await expect(toast).toContainText('Dis ce qui ne va pas');
  await dialog.getByRole('button', { name: 'Approuver le plan' }).click();
  await expect(dialog).toContainText('Réponse reçue');
  t = await read();
  expect([t.state, t.planOK]).toEqual(['paused', true]);

  const evidence = {
    sha,
    base: 'd'.repeat(40),
    files: ['src/export.ts'],
    gates: ['check', 'regression'],
    summary: 'Exports the list',
    complete: true,
  };
  await start();
  t = await c.change(t, 'submit', evidence);
  t = await c.change(t, 'review', { sha, ok: true, text: 'Review passed' });
  expect(t.point.kind).toBe('delivery');
  await expect(dialog).toContainText('ne montre pas le diff');
  await expect(dialog).toContainText(sha.slice(0, 12));
  await dialog.getByRole('button', { name: 'Demander une correction' }).click();
  await expect(toast).toContainText('Décris la correction');
  const draft = dialog.getByPlaceholder('Correction à demander');
  await draft.fill('Rename the file');
  // A live update redraws the ticket and keeps what is being written.
  t = await c.change(await read(), 'note', { text: 'Seen from the device' });
  await expect(dialog.locator('.timeline')).toContainText('Seen from the device');
  await expect(draft).toHaveValue('Rename the file');
  await expect(draft).toBeFocused();
  await dialog.getByRole('button', { name: 'Demander une correction' }).click();
  await expect(toast).toContainText('Correction demandée');
  t = await read();
  expect([t.state, t.lastAnswer, t.evidence]).toEqual(['paused', 'Rename the file', undefined]);

  // Stopped, it goes on once someone asks for it here.
  await start();
  t = await c.change(t, 'stop', {});
  await dialog.getByRole('button', { name: 'Reprendre' }).click();
  await expect(toast).toContainText('Reprise demandée');
  await expect(dialog.locator('.decide')).toContainText('Le travail reprend à son tour sur');
  await expect(dialog.locator('[data-decide]')).toHaveCount(0);
  t = await read();
  expect([t.state, t.resumeRequested, t.point.until > Date.now()]).toEqual(['paused', true, true]);

  await start();
  t = await c.change(t, 'submit', evidence);
  t = await c.change(t, 'review', { sha, ok: true, text: 'Review passed' });
  await expect(dialog.getByRole('button', { name: 'Approuver la livraison' })).toBeVisible();
  // A decision on an older revision is refused.
  const stale = await page.evaluate(
    async ([id, commit]) =>
      (
        await fetch('/api/tickets/' + id + '/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sha: commit, rev: 1 }),
        })
      ).status,
    [t.id, sha],
  );
  expect(stale).toBe(409);
  await dialog.getByRole('button', { name: 'Approuver la livraison' }).click();
  await expect(toast).toContainText('Livraison approuvée');
  t = await read();
  expect([t.state, t.evidence.approval]).toEqual(['landing', account]);
  await expect(dialog.locator('.decide')).toHaveCount(0);

  // The same store behind a read-only board.
  t = await c.change(t, 'land', { sha, delivery: 'integration' });
  let u = await c.create({
    project: 'quay',
    origin: 'chat',
    title: 'Sort the quay list',
    criteria: 'Sorted',
    scope: ['src'],
    proof: 'command',
  });
  u = await c.change(u, 'claim', { session: randomUUID() });
  u = await c.change(u, 'ask', {
    text: 'Which order?',
    choices: ['Name', 'Date'],
    recommendation: 'Name',
  });
  const closed = (await serve({ source: 'local', readOnly: true })).value.url;
  const visit = await browser.newPage({ locale: 'fr-FR' });
  await visit.goto(
    closed + '/?project=quay&inbox=1#code=' + (await c.request('/api/auth/code', {})).code,
  );
  await expect(visit.locator('.readonly')).toBeVisible();
  await visit.locator('button.row').first().click();
  await expect(visit.getByRole('dialog')).toContainText('Which order?');
  await expect(visit.locator('.decide')).toHaveCount(0);
  const refused = await visit.evaluate(
    async ([id, rev]) =>
      (
        await fetch('/api/tickets/' + id + '/answer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'Name', rev }),
        })
      ).status,
    [u.id, u.rev],
  );
  expect(refused).toBe(403);
  await visit.close();
});

test('A ticket without code shows its report, and approving it closes the ticket', async ({ page }) => {
  const { randomUUID } = await import('node:crypto');
  const head = 'e'.repeat(40);
  await c.admin('project', { project: 'almanac', spaces: ['Messenger'] });
  let t = await c.create({
    project: 'almanac',
    origin: 'chat',
    title: 'Compare the two map providers',
    criteria: 'Say which one to keep',
    proof: 'report',
  });
  t = await c.change(t, 'claim', { session: randomUUID() });
  t = await c.change(t, 'plan', { text: 'Read both, then compare' });
  t = await c.change(t, 'submit', {
    sha: head,
    base: head,
    summary: 'The second provider is cheaper',
    report: '# Result\n\nKeep the second provider.\n\n- half the price\n- same coverage <b>checked</b>',
  });
  const dialog = page.getByRole('dialog');
  await page.goto(
    url + '/?project=almanac&inbox=1#code=' + (await c.request('/api/auth/code', {})).code,
  );
  await page.locator('button.row').first().click();
  // The text is shown as written, never as markup.
  await expect(dialog.locator('.report')).toHaveText(/Keep the second provider\.\s+- half the price/);
  await expect(dialog.locator('.report')).toHaveCount(1);
  await expect(dialog.locator('.report b')).toHaveCount(0);
  await expect(dialog).toContainText('rien n’est modifié ni livré');
  await expect(dialog).not.toContainText('ne montre pas le diff');
  if (process.env.RELAIS_SHOT) await dialog.screenshot({ path: process.env.RELAIS_SHOT });
  await dialog.getByRole('button', { name: 'Approuver le rapport' }).click();
  await expect(dialog.getByRole('status')).toContainText('Rapport approuvé');
  t = (await c.request('/api/tickets/' + t.id)).ticket;
  expect([t.state, t.delivery]).toEqual(['delivered', 'Report']);
});
test('Tickets that land together name each other, and ask nobody for anything', async ({
  page,
}, info) => {
  const { randomUUID } = await import('node:crypto');
  const [sha, base] = ['a', 'b'].map((letter) => letter.repeat(40));
  await c.admin('project', { project: 'ferry', spaces: ['Messenger'] });
  await c.admin('update-project', { project: 'ferry', approval: 'checks', parallel: 2 });
  const add = async (title, on) => {
    const words = { title, criteria: 'Say it in two words', scope: ['timetable.txt'] };
    const t = await c.create({ project: 'ferry', origin: 'chat', proof: 'command', ...words });
    return c.change(t, 'claim', { session: randomUUID(), ...(on ? { on: [on.id] } : {}) });
  };
  const proof = { sha, base, files: ['timetable.txt'], gates: ['check'], plain: true, later: true };
  let first = await add('Show the winter timetable');
  first = await c.change(first, 'submit', { ...proof, summary: 'Winter is there' });
  const text = 'Ready. It lands together with another ticket that changes the same files.';
  first = await c.change(first, 'rest', { sha, text, lasts: 3600, holds: true });
  const last = await add('Show the summer timetable', first);
  const dialog = page.getByRole('dialog');
  const row = (t) => page.locator('button.row', { hasText: t.title });
  const named = (label) => dialog.locator(`dt:text-is("${label}") + dd`);
  await page.goto(url + '/?project=ferry#code=' + (await c.request('/api/auth/code', {})).code);
  await row(first).click();
  const callout = dialog.locator('.callout');
  await expect(callout).toContainText('Prêt. Il sera livré avec un autre ticket');
  await expect(callout.locator('li, button, small')).toHaveCount(0);
  await expect(dialog).toContainText('Son contrôle complet est celui du ticket avec lequel');
  await capture(page, info, 'at-rest');
  await page.keyboard.press('Escape');
  await row(last).click();
  await expect(named('Construit sur')).toContainText(first.id);
  await page.keyboard.press('Escape');
  const along = 'On its way with another ticket, which holds its work.';
  first = await c.change(first, 'rest', { sha, text: along, lasts: 3600, with: last.id });
  await page.reload();
  await row(first).click();
  await expect(callout).toContainText('En cours de livraison avec un autre ticket');
  await expect(named('Livré avec')).toContainText(last.id);
});
test('A general pause shows at every width, and leaves the board when it is lifted', async ({
  page,
}, info) => {
  const held = page.locator('.pill.held');
  await page.goto(url + '/#code=' + (await c.request('/api/auth/code', {})).code);
  await expect(page.locator('button.row').first()).toBeVisible();
  await expect(held).toHaveCount(0);
  // The board learns it without a reload.
  await c.admin('pause', { on: true });
  try {
    for (const [width, height] of [
      [1440, 930],
      [1024, 768],
      [880, 730],
      [390, 844],
      [320, 760],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(held).toBeVisible();
      await expect(held).toContainText('En pause');
      await page.evaluate(() => document.fonts.ready);
      const brand = await page.locator('.bar .brand').boundingBox();
      const badge = await held.boundingBox();
      expect(badge.y, 'pause stays in the header row at ' + width).toBeLessThan(brand.y + brand.height);
      expect(badge.x, 'pause clears the brand at ' + width).toBeGreaterThan(brand.x + brand.width);
      await expect(page.locator('.bar [data-action=settings]')).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      expect(await held.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
      await capture(page, info, 'pause-' + width);
    }
  } finally {
    await c.admin('pause', { on: false });
  }
  await expect(held).toHaveCount(0);
});
