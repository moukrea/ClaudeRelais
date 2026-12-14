import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
let tmp, c, url, instance, reader;
test.beforeAll(async () => {
  // Playwright also loads this file when listing tests, outside a worker.
  tmp = mkdtempSync(join(tmpdir(), 'relais-ui-'));
  process.env.RELAIS_HOME = tmp;
  process.env.RELAIS_DEVICE = 'Atelier';
  process.env.RELAIS_PROFILE = 'local';
  const { connect, Client } = await import('../dist/local/client.js');
  const { server } = await import('../dist/local/dashboard.js');
  const { examples } = await import('../dist/local/demo.js');
  const { LocalStore } = await import('../dist/local/store.js');
  const { dbPath } = await import('../dist/local/config.js');
  const store = new LocalStore(dbPath());
  store.sql.prepare('INSERT INTO accounts VALUES(?,1,?)').run('camille', Date.now());
  store.close();
  c = await connect();
  await examples(c);
  const { code } = await c.admin('invite', { account: 'lea' });
  ({ url, instance } = await server(c.db, 0));
  const enroll = await fetch(url + '/api/auth/enroll', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, label: 'Portable' }),
  });
  reader = new Client(await enroll.json(), c.db);
  await c.admin('grant', { account: 'lea', project: 'atlas', role: 'reader' });
});
test.afterAll(() => {
  instance?.close();
  c?.close();
  if (tmp) rmSync(tmp, { force: true, recursive: true });
});
for (const [width, height] of [
  [1440, 930],
  [390, 844],
  [320, 760],
]) {
  test('Navigation et connexion à ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text());
    });
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Accéder aux tickets' })).toBeVisible();
    await page.locator('#code').fill((await c.request('/api/auth/code', {})).code);
    await page.getByText('Se connecter').click();
    await expect(page.locator('button.row')).toHaveCount(7);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(await overflow()).toBe(false);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('board-' + width + '.png') });
    await page.getByText('Vérifier le lien de désinscription').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Consommation mesurée')).toBeVisible();
    await expect(page.getByText('Découvertes hors périmètre')).toBeVisible();
    await page.screenshot({ path: info.outputPath('detail-' + width + '.png') });
    expect(await overflow()).toBe(false);
    await page.keyboard.press('Escape');
    await page.locator('#search').fill('importées');
    await expect(page.locator('button.row')).toHaveCount(1);
    await page.locator('#search').fill('');
    await expect(page.locator('button.row')).toHaveCount(7);
    if (width < 900) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.locator('#space').selectOption('Atelier');
    await expect(page.locator('button.row')).toHaveCount(6);
    await page.locator('[data-filter=route]').selectOption('express');
    await expect(page.locator('button.row')).toHaveCount(1);
    if (width < 900) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Consommation', exact: true }).click();
    await expect(page.getByText('Répartition des tokens')).toBeVisible();
    await page.getByLabel('Période').selectOption('30');
    await expect(page.locator('button.costRow').first()).toBeVisible();
    await expect(page.locator('.expressStats')).toContainText('1 tentative');
    await page.screenshot({ path: info.outputPath('usage-' + width + '.png') });
    expect(await overflow()).toBe(false);
    await page.locator('button.costRow').filter({ hasText: 'Express' }).click();
    await expect(page.getByText('Créés depuis 30 jours', { exact: false })).toBeVisible();
    await expect(page.locator('button.row')).toHaveCount(1);
    if (width < 900) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Déconnexion' }).click();
    await expect(page.locator('#code')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test('Un lecteur ne voit que son projet, même après révocation', async ({ page }) => {
  const code = (await reader.request('/api/auth/code', {})).code;
  await page.goto(url + '/#code=' + code);
  await expect(page.locator('button.row')).toHaveCount(2);
  expect(page.url()).not.toContain(code);
  await expect(page.getByText('Registre')).toHaveCount(0);
  await c.admin('revoke', { account: 'lea', project: 'atlas' });
  await page.getByRole('button', { name: 'Actualiser' }).click();
  await expect(page.locator('button.row')).toHaveCount(0);
});
test('Le navigateur efface les données à expiration et affiche le contenu partagé comme du texte', async ({
  page,
}, info) => {
  const title = '<img src=x onerror=alert(1)> & "titre"';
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
  await page.screenshot({ path: info.outputPath('dark.png') });
  await page.clock.fastForward(8 * 3600000 + 3000);
  await expect(page.locator('#code')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(title);
});
test('La pagination et l’historique conservent les filtres', async ({ page }) => {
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
