import { readFileSync } from 'node:fs';
import { pick } from './pick.mjs';
import { test, expect } from '@playwright/test';
import { preview } from '../scripts/guide/preview.mjs';
import { usageData, usageRows } from '../scripts/guide/usages.mjs';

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
  await expect(page.locator('#start h1')).toHaveText('What does Relais add to Claude Code?');
  await page.close();
});

test('Folder map, walkthrough, filters, copy and search use only local resources', async ({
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

  await expect(page.locator('#start .directories')).toContainText('Espace');
  await expect(page.locator('#start .directories')).toContainText('Studio/boutique/src/');
  if (browserName === 'chromium') {
    await page.locator('#start .snippet [data-copy]').first().click();
    await expect(page.locator('#toast')).toHaveText('Copié');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('claude-relais');
  }
  await page.locator('#modes [href="#demo"]').click();
  await expect(page.locator('#demo .walk')).toHaveCount(4);
  await expect(page.locator('#demo .walk-steps > li:visible')).toHaveCount(4);
  await expect(page.locator('#demo [data-walk=fix]')).toContainText('relais/boutique/integration');
  await expect(page.locator('#demo [data-walk=express]')).toContainText('Livraion');
  // A step is something to read: its only controls are the ones under it.
  await expect(
    page.locator('.walk-steps :is(button,input,select,a,[role=button],[tabindex])'),
  ).toHaveCount(0);
  await page.locator('#demo a[href="#questions"]').click();
  await expect(page.locator('#questions [data-walk=question]')).toContainText('après remise');
  await page.goBack();
  await expect(page.locator('#demo')).toBeVisible();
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
    const current = page.locator('#savings .chain-cost');
    const chart = current.locator('[data-chain]:visible');
    const prices = (...values) => values.map((v) => (fr ? v.replace('.', ',') + ' $' : '$' + v));
    const total = chart.locator('.chain-row b');
    await expect(chart).toHaveAttribute('data-chain', '0');
    await expect(current).not.toContainText(/0\.13\.0|0\.14\.0|Paire|Pair |Pauses/);
    await expect(chart.locator('h2')).toContainText('0.22.7 · Opus 5.6');
    await expect(total).toHaveText(prices('4.50', '3.76'));
    await expect(chart.locator('.chain-total strong')).toHaveText(fr ? '16,5 % de moins' : '16.5% less');
    await expect(chart.locator('.chain-step')).toHaveCount(8);
    await expect(chart.locator('.chain-step .lower')).toHaveCount(7);
    // Each run stays in sight behind the average, and so does the model before.
    await current.getByRole('button', { name: fr ? 'Essai 1' : 'Run 1' }).click();
    await expect(total).toHaveText(prices('5.13', '4.09'));
    await current.getByRole('button', { name: fr ? 'Essai 2' : 'Run 2' }).click();
    await expect(total).toHaveText(prices('3.92', '3.67'));
    const spread = page.locator('#savings .chain-cost + p');
    await expect(spread).toContainText('Opus 5.5');
    await expect(spread.locator('b, strong').last()).toHaveText(fr ? '34,2 % de moins' : '34.2% less');
    await expect(page.locator('#savings .chart:visible')).toHaveCount(0);
    await page.goto(host.url + lang + '/#archive-cost');
    const graph = page.locator('#savings .chart:visible');
    await expect(graph).toHaveCount(1);
    await expect(graph).toContainText('Version 0.1');
    await expect(page.locator('#savings')).toContainText(fr ? 'Une seule reprise' : 'One resumption');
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
    await expect(page.locator('#savings details .chart:visible').last()).toContainText(
      fr ? '84,76' : '84.76',
    );
    // The three published pairs are a plain table, with both units.
    const rows = page.locator('#savings .measures:not(.usages) tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText(fr ? '29 745 tokens' : '29,745 tokens');
    await expect(rows.first()).toContainText(fr ? '−35,5 %' : '−35.5%');
    await page.locator('#archive-cost + details > summary').click();
    await expect(page.locator('#savings .notice')).toBeHidden();
    for (const id of ['measured-cost', 'extra-turn']) {
      await page.goto(host.url + lang + '/#' + id);
      await expect(page.locator('#savings')).toBeVisible();
    }
    await expect(page.locator('#savings .notice')).toBeVisible();
    await page.goto(host.url + lang + '/#savings');
    await page.locator('#savings a[href="#express"]').click();

    await expect(page.locator('#express')).toBeInViewport();
    await expect(page.locator('#express')).toContainText(fr ? 'libelles.js' : 'labels.js');
    await page.reload();
    await expect(page.locator('#express')).toBeInViewport();
  }
});

test('The other ways of working show their result on a phone too', async ({ page }) => {
  for (const [lang, width] of [
    ['fr', 1280],
    ['fr', 390],
    ['en', 360],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(host.url + lang + '/#savings');
    const rows = page.locator('#savings .usages tbody tr');
    await expect(rows).toHaveCount(usageRows(usageData).length);
    // Whichever row saves the most, one of them says by how much.
    await expect(rows.locator('.less').first()).toContainText(lang === 'fr' ? 'de moins' : 'less');
    for (const row of await rows.all()) {
      const { x, width: wide } = await row.locator('td').last().boundingBox();
      expect(x >= 0 && x + wide <= width).toBe(true);
    }
  }
});

test('A restored scroll offset cannot hide the linked walkthrough after a reload', async ({ page }) => {
  // Some Chromium builds restore the previous chapter's offset between
  // pageshow and the next frame when the page loads before its fonts.
  await page.addInitScript(() => {
    window.addEventListener(
      'pageshow',
      () => {
        requestAnimationFrame(() => {
          window.scrollTo(0, location.hash === '#solo' ? document.body.scrollHeight : 0);
        });
      },
      { once: true },
    );
  });
  for (const [hash, selector] of [
    ['express', '#express'],
    ['protected', '#protected'],
    ['solo', '#demo [data-walk=fix]'],
  ]) {
    await page.goto(host.url + 'fr/#' + hash);
    await page.reload();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await expect(page.locator(selector)).toBeInViewport();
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
test('A single HTML response can play and step a walkthrough without any subresources', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.route('**/*', (route) =>
    route.request().resourceType() === 'document' ? route.continue() : route.abort(),
  );
  await page.goto(host.url + 'fr/#start');
  const fix = page.locator('#start [data-walk=fix]');
  await expect(fix).toHaveAttribute('data-playing', '');
  await expect(fix.locator('.walk-steps > li.on h3')).toHaveText('Tu décris ce que tu veux');
  await fix.locator('.walk-next').click();
  await expect(fix).not.toHaveAttribute('data-playing', '');
  await expect(fix.locator('.walk-steps > li.on h3')).toHaveText('Relais en fait un ticket');
  await expect(fix.locator('.walk-track li.on')).toHaveText('Ticket');
  await page.locator('#modes a[href="#demo"]').click();
  await expect(page.locator('#demo [data-walk=fix]')).toHaveAttribute('data-playing', '');
});

test('A streamed language switch never flashes the full transcript before the requested chapter', async ({
  page,
}) => {
  // Sample the layout mid-parse, before the scripts at the end of the page
  // have reached the browser. The preview server usually delivers it at once.
  await page.route('**/en/', async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    const sample = `<script>window.duringLoad = Array.from(document.querySelectorAll('article')).filter(a => a.offsetHeight).map(a => a.id)</script>`;
    await route.fulfill({ response, body: html.replace('</main>', '</main>' + sample) });
  });
  await page.goto(host.url + 'en/#space');
  expect(await page.evaluate(() => window.duringLoad)).toEqual([]);
  await expect(page.locator('article:visible h1')).toHaveText('Create a workspace');
  await expect(page.locator('html[data-loading]')).toHaveCount(0);
});

test('The full guide remains available with scripts disabled', async ({ browser }) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 720 },
  });
  await page.goto(host.url + 'fr/#access');
  await expect(page.locator('#access')).toBeVisible();
  await expect(page.locator('#access [data-view="2"]')).toContainText('web-code');
  await expect(page.locator('#access [data-view="2"]')).toBeVisible();
  // Every step of every walkthrough is a numbered list item, with no control.
  await expect(page.locator('#start [data-walk=fix] .walk-steps > li:visible')).toHaveCount(6);
  await expect(page.locator('#questions [data-walk=question] .walk-steps > li:visible')).toHaveCount(4);
  await expect(page.locator('#demo [data-walk=plan] .walk-steps > li:visible')).toHaveCount(5);
  await expect(page.locator('#demo [data-walk=here] .walk-steps > li:visible')).toHaveCount(7);
  await expect(page.locator('#savings .chain-chart:visible')).toHaveCount(5);
  await expect(page.locator('.walk-nav:visible')).toHaveCount(0);
  await expect(page.locator('#checkout .w-compare .w-card:visible')).toHaveCount(2);
  await expect(page.locator('#savings .measures:not(.usages)')).toContainText('35,5');
  await expect(page.locator('#questions .channel-row:visible')).toHaveCount(5);
  await expect(page.locator('#switchLanguage')).toHaveAttribute('href', '../en/');
  await page.close();
});

test('The question channels have stable links and explain who may resume work', async ({ page }) => {
  for (const lang of ['en', 'fr']) {
    await page.goto(host.url + lang + '/#questions');
    await expect(page.locator('#questions .channel-row')).toHaveCount(5);
    await expect(page.locator('#questions')).toContainText(
      lang === 'fr' ? 'Un responsable' : 'A project manager',
    );
    await expect(page.locator('#questions')).toContainText(
      lang === 'fr' ? 'approuver une livraison' : 'approve a delivery',
    );
    await expect(page.locator('#questions [data-walk=question]')).toContainText(
      lang === 'fr' ? 'après remise' : 'discounted amount',
    );
    for (const id of ['window', 'device', 'chat', 'inbox', 'background']) {
      await page.goto(host.url + lang + '/#question-' + id);
      await expect(page.locator('#question-' + id)).toBeInViewport();
      await expect(page.locator('#questions')).toBeVisible();
    }
    // Links published before the walkthroughs were redone still land here.
    for (const id of ['remote-reply', 'overnight', 'question-routes']) {
      await page.goto(host.url + lang + '/#' + id);
      await expect(page.locator('#questions')).toBeVisible();
    }
  }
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
  await expect(page.locator('#demo [data-walk=fix]')).not.toHaveAttribute('data-playing', '');
  await expect(page.locator('#modes .rail-indicator')).toBeVisible();
  expect(await page.locator('#modes .rail-indicator').evaluate((el) => el.getAnimations().length)).toBe(
    0,
  );
});
