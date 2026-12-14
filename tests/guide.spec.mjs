import { pick } from './pick.mjs';
import { test, expect } from '@playwright/test';
import { preview } from '../scripts/guide/preview.mjs';

let host;
test.beforeAll(async () => {
  host = process.env.RELAIS_GUIDE_URL ? { url: process.env.RELAIS_GUIDE_URL } : await preview();
});
test.afterAll(() => host?.close?.());
test.use({ locale: 'fr-FR', colorScheme: 'light', reducedMotion: 'reduce' });
test('The guide follows the system, honours shareable links and restores preferences', async ({
  page,
}) => {
  const root = page.locator('html');
  await page.goto(host.url + '#space');
  await expect(root).toHaveAttribute('lang', 'fr');
  await expect(page.locator('#space')).toBeVisible();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('#language')).toHaveValue('system');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await pick(page, 'theme', 'Clair');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await pick(page, 'language', 'English');
  await expect(root).toHaveAttribute('lang', 'en');
  await expect(page.locator('article:visible h1')).toHaveText('Create a workspace');
  await expect(page.locator('#theme')).toHaveValue('light');
  await pick(page, 'theme', 'System');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await pick(page, 'language', 'System');
  await expect(root).toHaveAttribute('lang', 'fr');
  await expect(page.locator('#space')).toBeVisible();
  await page.goto(host.url + 'en/#access');
  await expect(page.locator('article:visible h1')).toHaveText('Join or invite');
});

test('English and dark are the fallbacks when system preferences are unavailable', async ({
  browser,
}) => {
  const page = await browser.newPage({ locale: 'it-IT' });
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => real(q.includes('prefers-color-scheme') ? 'not all' : q);
  });
  await page.goto(host.url);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#start h1')).toHaveText('Talk to the orchestrator');
  await page.close();
});

test('Folder selection, walkthrough, filters, copy and search use only local resources', async ({
  page,
  browserName,
}) => {
  const issues = [];
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400 || !r.url().startsWith(host.url)) issues.push(r.url());
  });
  if (browserName === 'chromium')
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(host.url).origin });
  await page.goto(host.url + 'fr/');
  await expect(page.locator('.actor:visible')).toContainText('Espace Studio');
  await page.getByRole('button', { name: 'boutique', exact: true }).click();
  await expect(page.locator('.actor:visible')).toContainText('Projet boutique');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.termPath:visible')).toContainText('/boutique/src');
  if (browserName === 'chromium') {
    await page.locator('.term:visible [data-copy]').click();
    await expect(page.locator('#toast')).toHaveText('Copié');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('claude-relais');
  }
  await page.locator('#modes [href="#demo"]').click();
  const act = page.locator('.act:visible');
  await expect(act).toContainText('claude-relais');
  await expect(page.locator('[data-play]')).toHaveText('Lire');
  await page.locator('[data-play]').click();
  await expect(page.locator('[data-play]')).toHaveText('Pause');
  await page.locator('[data-next]').click();
  await expect(act).toContainText('Délégué');
  await page.locator('[data-next]').click();
  await expect(act).toContainText('Sur demande');
  await expect(page.locator('[data-next]')).toBeDisabled();
  await page.locator('[data-answer="1"]').click();
  await expect(act).toContainText('3 / 3');
  await expect(act.locator('[data-result]')).toHaveText('—');
  await page.locator('[data-next]').click();
  await expect(act).toContainText('return "—"');
  await expect(act).toContainText('node --test');
  await expect(act).toContainText('relais/boutique/integration');
  await expect(page.locator('[data-next]')).toBeDisabled();
  await act.locator('[data-approve]').click();
  await expect(act).toContainText('Intacte');
  await expect(act).toContainText('a9c280b');
  await page.locator('button[data-mode=express]').click();
  await page.locator('[data-next]').click();
  await expect(act).toContainText('Express');
  await page.locator('[data-scene="3"]:visible').click();
  await expect(act).toContainText('?? null');
  await expect(act).toContainText('Intégrer 8c7d67e');
  await expect(act).toContainText('relais/boutique/integration');
  await act.locator('[data-approve]').click();
  await expect(act).toContainText('8c7d67e');
  await page.goBack();
  await expect(page.locator('#start')).toBeVisible();
  await page.keyboard.press('/');
  await page.locator('#query').fill('supprimer un compte');
  await page.keyboard.press('Enter');
  await expect(page.locator('#access details[open]')).toContainText('remove-account');
  await page.keyboard.press('Control+k');
  await page.locator('#query').fill('inviter');
  await page.keyboard.press('Escape');
  await expect(page.locator('#searchBox')).toBeHidden();
  await page.locator('#modes [href="#commands"]').click();
  await page.locator('#filterCommands').fill('apercu-factice');
  await expect(page.locator('#noCommand')).toBeVisible();
  await page.locator('#filterCommands').fill('previsualiser retrait');
  await expect(page.locator('.commandRow:visible')).toHaveCount(1);
  await expect(page.locator('.commandRow:visible')).toContainText('admin remove-account');
  expect(issues).toEqual([]);
});

test('Savings distinguish whole conversations from implementation-only comparisons', async ({
  page,
}) => {
  for (const lang of ['en', 'fr']) {
    const fr = lang === 'fr';
    await page.goto(host.url + lang + '/#savings');
    const graph = page.locator('#savings .chart:visible');
    await expect(graph).toHaveCount(1);
    await expect(graph).toContainText(fr ? '35,50' : '35.50');
    await expect(graph).toContainText('Claude Code');
    await page
      .locator('#savings .metrics')
      .first()
      .getByRole('button', { name: fr ? 'Coût API' : 'API cost' })
      .click();
    await expect(graph).toContainText(fr ? '15,14' : '15.14');
    await expect(page.locator('#savings .notice')).toContainText(fr ? '40 265' : '40,265');
    await page.locator('#savings summary').last().click();
    await expect(page.locator('#savings details .chart:visible')).toContainText(fr ? '84,76' : '84.76');
    await page.locator('#savings a[href="#express"]').click();
    await expect(page.locator('[data-film]')).toHaveAttribute('data-mode', 'express');
    await expect(page.locator('.act:visible')).toContainText(fr ? 'prix.cjs' : 'price.cjs');
    await page.reload();
    await expect(page.locator('[data-film]')).toHaveAttribute('data-mode', 'express');
  }
});

for (const lang of ['en', 'fr']) {
  test('All chapters fit from phone to desktop · ' + lang, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(host.url + lang + '/');
    await expect(page.locator('html')).toHaveAttribute('data-enhanced', 'true');
    await page.evaluate(() => document.fonts.ready);
    const broken = await page.evaluate(() =>
      [...document.querySelectorAll('a[href^="#"]')]
        .map((a) => a.hash)
        .filter((h) => !document.getElementById(h.slice(1))),
    );
    expect(broken).toEqual([]);
    for (const width of [320, 390, 768, 881, 1240]) {
      // Exercise a fresh document at each width. WebKit limits the number
      // of History API calls per page, including programmatic chapter changes.
      const sample = await page.context().newPage();
      sample.on('pageerror', (e) => errors.push(e.message));
      await sample.setViewportSize({ width, height: 820 });
      await sample.goto(host.url + lang + '/');
      await sample.evaluate(() => document.fonts.ready);
      const overflow = await sample.evaluate(() => {
        const issues = [];
        const check = (id) => {
          const root = document.documentElement;
          if (root.scrollWidth > root.clientWidth + 1)
            issues.push([id, root.scrollWidth - root.clientWidth]);
        };
        document.querySelectorAll('details').forEach((el) => {
          el.open = true;
        });
        for (const el of document.querySelectorAll('article')) {
          document.querySelector('a[href="#' + el.id + '"]').click();
          if (el.hidden) issues.push([el.id, 'navigation failed']);
          check(el.id);
          for (const button of el.querySelectorAll('[data-index]')) {
            button.click();
            check(el.id + ' ' + button.textContent);
          }
        }
        return issues;
      });
      await sample.close();
      expect(overflow, lang + ' ' + width).toEqual([]);
    }
    await page.setViewportSize({ width: 320, height: 710 });
    await page.locator('#menu').click();
    await page.locator('#chapters a[href="#storage"]').click();
    await expect(page.locator('#storage')).toBeVisible();
    await expect(page.locator('#chapters')).toBeHidden();
    await page.locator('#storage [data-index="1"]').click();
    await expect(page.locator('.network:visible')).toContainText('Worker + D1');
    await page.locator('#mobileSearch').click();
    await page.locator('#query').fill('wrangler');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('#cloud')).toBeVisible();
    await page.goto(host.url + lang + '/#tickets');
    await page.locator('figure img').scrollIntoViewIfNeeded();
    await expect
      .poll(() => page.locator('figure img').evaluate((img) => img.naturalWidth))
      .toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}
test('The full guide remains available with scripts disabled', async ({ browser }) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 720 },
  });
  await page.goto(host.url + 'fr/#access');
  await expect(page.locator('#access')).toBeVisible();
  await expect(page.locator('#access [data-view="2"]')).toContainText('web-code');
  await expect(page.locator('#access [data-view="2"]')).toBeVisible();
  await expect(page.locator('#demo .film-transcript li:visible')).toHaveCount(6);
  await expect(page.locator('#questions [data-after-text]:visible')).toHaveCount(4);
  await expect(page.locator('#switchLanguage')).toHaveAttribute('href', '../en/');
  await page.close();
});

test('The guide explains where a question goes and what actually resumes', async ({ page }) => {
  for (const lang of ['fr', 'en']) {
    const fr = lang === 'fr';
    await page.goto(host.url + lang + '/#questions');
    const area = page.locator('#questions');
    await expect(area).toContainText('15 minutes');
    const tabs = area.locator('.channels [data-index]');
    const sample = area.locator('[data-channel]:visible');
    const data = fr
      ? [
          ['prix manque', 'même ticket'],
          ['sans réveiller Claude', 'En attente'],
          ['fermes le chat', 'À traiter'],
          ['maison', 'bureau'],
        ]
      : [
          ['no price', 'same ticket'],
          ['without waking Claude', 'Waiting'],
          ['close the chat', 'Inbox'],
          ['home', 'work'],
        ];
    for (const [i, [before, after]] of data.entries()) {
      await tabs.nth(i).click();
      await expect(sample.locator('[data-before-text]')).toContainText(before);
      await expect(sample.locator('[data-after-text]')).toBeHidden();
      await sample.locator('[data-try]').click();
      await expect(sample.locator('[data-after-text]')).toBeVisible();
      await expect(sample.locator('[data-after-text]')).toContainText(after);
      await expect(sample.locator('[data-again]')).toBeFocused();
      await sample.locator('[data-again]').click();
      await expect(sample.locator('[data-before-text]')).toBeVisible();
    }
    await page.keyboard.press('/');
    await page.locator('#query').fill(fr ? 'notification système' : 'system notification');
    await page.keyboard.press('Enter');
    await expect(sample).toHaveAttribute('data-channel', '1');
    await expect(page).toHaveURL(host.url + lang + '/#question-background');
    await page.reload();
    await expect(sample).toHaveAttribute('data-channel', '1');
    await expect(area.locator('.channels .rail-indicator')).toBeVisible();
    await area.locator('a[href="#demo-question"]').click();
    const film = page.locator('[data-film]');
    await expect(film).toHaveAttribute('data-step', 'question');
    await page.reload();
    await expect(film).toHaveAttribute('data-step', 'question');
    await page.keyboard.press('2');
    await expect(film).toHaveAttribute('data-step', 'tests');
    await expect(film.locator('.act:visible [data-result]')).toHaveText('—');
    await page.goto(host.url + lang + '/#demo-question');
    await expect(film).toHaveAttribute('data-step', 'question');
    const links = film.locator('.channel-links a');
    await expect(links).toHaveCount(data.length);
    for (let i = 0; i < data.length; i++) {
      const hash = await links.nth(i).getAttribute('href');
      await links.nth(i).click();
      await expect(page).toHaveURL(host.url + lang + '/' + hash);
      await expect(sample).toHaveAttribute('data-channel', String(i));
      await expect(page.locator('#switchLanguage')).toHaveAttribute('href', new RegExp(hash + '$'));
      await page.goBack();
      await expect(film).toHaveAttribute('data-step', 'question');
    }
    await film.locator('[data-answer="1"]').click();
    await expect(page).toHaveURL(host.url + lang + '/#demo');
    await expect(film.locator('.act:visible')).toContainText('3 / 3');
  }
});

test('The walkthrough animates a handoff, pauses for a reply and never auto-approves', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1180, height: 910 });
  await page.goto(host.url + 'en/#demo');
  const film = page.locator('[data-film]');
  const frame = page.locator('.act:visible');
  await expect(film).toHaveClass(/running/);
  await page.keyboard.press('/');
  await expect(page.locator('#searchBox')).toBeVisible();
  await expect(film).not.toHaveClass(/running/);
  await page.keyboard.press('Escape');
  await expect(film).toHaveClass(/running/);
  const parcel = film.locator('.parcel');
  await film.locator('[data-speed]').click();
  await film.locator('[data-speed]').click();
  await expect(film.locator('[data-speed]')).toHaveText('2×');
  await expect(parcel).toBeVisible();
  await film.locator('[data-play]').click();
  const bar = film.locator('.chapters [aria-pressed=true]:visible i');
  const progress = await bar.getAttribute('style');
  await page.waitForTimeout(140);
  expect(await bar.getAttribute('style')).toBe(progress);
  await film.locator('[data-play]').click();
  await expect(frame).toContainText('What if', { timeout: 8500 });
  await expect(film).not.toHaveClass(/running/);
  await expect(film).toHaveClass(/waiting/);
  await expect(film.locator('[data-next]')).toBeDisabled();
  await film.locator('[data-scene="5"]').click();
  await expect(frame).toHaveClass(/act-question/);
  await film.locator('[data-answer="0"]').focus();
  await page.keyboard.press('1');
  await expect(frame.locator('[data-result]')).toHaveText('On request');
  await expect(frame).toHaveClass(/act-approval/, { timeout: 6500 });
  await expect(film).not.toHaveClass(/running/);
  await expect(frame).toContainText('return "On request"');
  await expect(frame).toContainText('relais/shop/integration');
  await film.locator('[data-scene="5"]').click();
  await expect(frame).toHaveClass(/act-approval/);
  await frame.locator('[data-approve]').click();
  await expect(frame).toContainText('Unchanged');
  await expect(frame).toContainText('0e1ad45');
  await film.locator('[data-reset]').click();
  await expect(frame).toHaveClass(/act-request/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(film).not.toHaveClass(/running/);
  await expect(film.locator('.sim-prompt .untyped:visible')).toHaveCount(0);
});

test('Menus and tooltips stay inside a phone viewport and support the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(host.url + 'en/#questions');
  const theme = page.locator('#theme-trigger');
  await theme.hover();
  await expect(page.getByRole('tooltip')).toContainText('Switch theme');
  await expect(page.getByRole('tooltip')).toContainText('System');
  await theme.click();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const menu = page.getByRole('listbox');
  await expect(menu.getByRole('option', { selected: true })).toHaveText('System');
  const bounds = await menu.boundingBox();
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(313);
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(theme).toBeFocused();
  await expect(page.locator('#theme')).toHaveValue('system');
  await page.keyboard.press('d');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#language-trigger').click();
  await page.locator('#questions h1').click();
  await expect(menu).toHaveCount(0);
  await theme.press('ArrowDown');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await page.locator('#modes a[href="#demo"]').click();
  await expect(page.locator('[data-film]')).not.toHaveClass(/running/);
  await expect(page.locator('#modes .rail-indicator')).toBeVisible();
  expect(await page.locator('#modes .rail-indicator').evaluate((el) => el.getAnimations().length)).toBe(
    0,
  );
});

test('The two-project walkthrough pauses at the alert, carries the answer and exposes a failing joint test', async ({
  page,
}) => {
  for (const lang of ['fr', 'en']) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(host.url + lang + '/#cross-project');
    const card = page.locator('[data-cross]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-step', '0');
    await card.locator('[data-x-next]').click();
    await expect(card.locator('.x-sample:visible')).toContainText('price: number | null');
    await card.locator('[data-x-next]').click();
    await expect(card.locator('.x-hold')).toBeVisible();
    await expect(card.locator('[data-x-next]')).toBeDisabled();
    await card.locator('[data-cross-choice="2"]').click();
    await expect(card.locator('.x-sample:visible [data-picked]')).toHaveText('—');
    await card.locator('[data-x-next]').click();
    await expect(card.locator('.x-result:visible b')).toHaveText([
      lang === 'fr' ? 'Gratuit' : 'Free',
      '—',
    ]);
    await card.locator('[data-toggle-fail]').click();
    await expect(card.locator('.x-result:visible b')).toHaveText(['—', '—']);
    await expect(card.locator('.x-steps')).toContainText(
      lang === 'fr' ? 'bloque la livraison' : 'blocks delivery',
    );
    await card.locator('[data-x-play]').click();
    await expect(card).toHaveAttribute('data-step', '0');
  }
});
test('Workspace routes move under normal motion and wait indefinitely for the human', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(host.url + 'fr/#cross-project');
  const card = page.locator('[data-cross]');
  await expect(card.locator('[data-cargo="0"]')).toBeVisible();
  await expect(card).toHaveAttribute('data-step', '2', { timeout: 11000 });
  await expect(card).toHaveClass(/x-arrived/);
  await page.waitForTimeout(600);
  await expect(card).toHaveAttribute('data-step', '2');
  await card.locator('[data-cross-choice="1"]').click();
  await expect(card.locator('[data-cargo="1"]')).toBeVisible();
  await expect(card).toHaveAttribute('data-step', '4');
});
