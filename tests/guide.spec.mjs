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
  await expect(page.locator('#demo .hub')).toHaveCount(13);
  await expect(page.locator('.reel-team .beats li:visible')).toHaveCount(10);
  await expect(page.locator('.reel-team')).toContainText('après remise');
  await expect(page.locator('.reel-team')).toContainText('relais/boutique/integration');
  await expect(page.locator('.reel-express')).toContainText('Livraion');
  await expect(
    page.locator(
      '.reel button,.reel a,.reel input,.reel [role=button],.reel [tabindex],.reel [data-switch]',
    ),
  ).toHaveCount(0);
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
    await expect(page.locator('#savings details .chart:visible')).toContainText(fr ? '84,76' : '84.76');
    await page.locator('#savings a[href="#express"]').click();

    await expect(page.locator('#express')).toBeInViewport();
    await expect(page.locator('#express')).toContainText(fr ? 'libelles.js' : 'labels.js');
    await page.reload();
    await expect(page.locator('#express')).toBeInViewport();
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
  await expect(page.locator('[data-reel=team] .beats li:visible')).toHaveCount(10);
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
      lang === 'fr' ? 'lecture seule' : 'read-only',
    );
    await expect(page.locator('.reel-questions')).toContainText(
      lang === 'fr' ? 'après remise' : 'discounted amount',
    );
    for (const id of ['window', 'device', 'chat', 'inbox', 'background']) {
      await page.goto(host.url + lang + '/#question-' + id);
      await expect(page.locator('#question-' + id)).toBeInViewport();
      await expect(page.locator('#questions')).toBeVisible();
    }
  }
});

test('All films run through reply, checks and approval without clicks and loop on their own', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  for (const [hash, kind, steps] of [
    ['demo', 'team', 'request lead plan consult ask resume checks review approve done'],
    ['express', 'express', 'brief checks done'],
    ['questions', 'questions', 'ask pause answer resume'],
    ['cross-project', 'cross', 'lead api contract worker fix done'],
    ['start', 'overview', 'request lead worker checks approve done'],
  ]) {
    await page.goto(host.url + 'fr/#' + hash);
    const reel = page.locator('.reel-' + kind);
    await expect(reel).toHaveClass(/in-view/);
    await expect(reel.locator('button,input,select,a,[tabindex],[data-tip]')).toHaveCount(0);
    const times = await reel
      .locator('[data-beat]')
      .evaluateAll((list) => list.map((el) => +el.dataset.ms));
    const sequence = steps.split(' ');
    expect(Math.min(...times)).toBeGreaterThanOrEqual(14000);
    const held = await reel
      .locator('[data-beat]')
      .evaluateAll((scenes) =>
        scenes.map(
          (scene) =>
            Number(scene.dataset.ms) -
            Math.max(0, ...[...scene.querySelectorAll('[data-at]')].map((e) => Number(e.dataset.at))),
        ),
      );
    expect(Math.min(...held)).toBeGreaterThanOrEqual(11000);
    await expect(reel.locator('.brandMark').first()).toHaveCSS('mask-image', /squircle\.svg/);
    await expect(reel.locator('.shown .work-scene')).toBeVisible();
    await expect(reel.locator('.shown .plain')).toHaveCSS('clip-path', /inset/);
    const firstBox = await reel.boundingBox();
    // Let the first frame start, then advance one segment at a time.
    await page.clock.runFor(64);
    for (const [index, name] of sequence.entries()) {
      await expect(reel).toHaveAttribute('data-phase', name);
      await expect(reel.locator('[data-beat].shown')).toHaveAttribute('data-beat', name);
      await expect(reel.locator('[data-node].now')).toHaveAttribute('data-node', name);
      if (name === 'ask') await expect(reel.locator('.shown')).toContainText(/remise|promo/i);
      if (name === 'fix') await expect(reel.locator('.shown')).toContainText('deux versions');
      if (name === 'approve' && kind === 'team')
        await expect(reel.locator('.shown .work-scene')).toContainText('a9c280b');
      if (name === 'resume' && kind === 'team')
        await expect(reel.locator('.shown .added')).toContainText('apresRemise');
      if (name === 'checks')
        await expect(reel.locator('.shown .pass,.shown .green')).toHaveCount(
          kind === 'overview' ? 2 : 3,
        );
      if (name === 'done' && kind === 'team')
        await expect(reel.locator('.shown .invoice.fixed .sum b')).toContainText('50 €');
      const box = await reel.boundingBox();
      expect(Math.abs(box.height - firstBox.height)).toBeLessThan(2);
      await page.clock.fastForward(times[index]);
    }
    await expect(reel).toHaveAttribute('data-phase', sequence[0]);
    await expect(reel).toHaveAttribute('data-cycle', '1');
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('#start .beats li:visible')).toHaveCount(6);
});
test('The request stays fixed, and the same cart goes from 55 to 50 after the two checks and the approval', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  for (const [lang, width] of [
    ['fr', 1300],
    ['en', 320],
  ]) {
    await page.setViewportSize({ width, height: 840 });
    await page.goto(host.url + lang + '/#start');
    const reel = page.locator('.reel-overview');
    await expect(reel).toHaveClass(/in-view/);
    await expect(reel.locator('.stage-command')).toContainText('claude-relais');
    const request = reel.locator('.assignment');
    await expect(request).toContainText(lang === 'fr' ? '5 €' : '$5');
    await expect(request).toContainText(lang === 'fr' ? 'dès 50 €' : '$50 or more');
    const prompt = await request.innerText();
    const shots = await reel
      .locator('[data-beat]')
      .evaluateAll((list) => list.map((el) => [el.dataset.beat, Number(el.dataset.ms)]));
    await page.clock.runFor(64);
    for (const [name, time] of shots) {
      await page.clock.fastForward(5900);
      await expect(reel).toHaveAttribute('data-phase', name);
      await expect(request).toBeVisible();
      expect(await request.innerText()).toBe(prompt);
      const shot = reel.locator('.shown');
      await expect(shot.locator('.voice')).toBeVisible();
      if (name === 'request' || name === 'done') {
        await expect(shot.locator('.van')).toBeVisible();
        const final = shot.locator('.bill-row.sum b').last();
        await expect(final).toHaveText(name === 'request' ? /55/ : /50/);
        if (name === 'done') {
          await expect(shot.locator('.bill-row.sum del')).toContainText('55');
          await expect(final).toHaveCSS('opacity', '1');
        }
      }
      if (name === 'lead') await expect(shot.locator('.passage')).toContainText('Ticket');
      if (name === 'worker') await expect(shot.locator('.added')).toContainText('>= 50');
      if (name === 'checks') await expect(shot.locator('.test-line.arrived')).toHaveCount(2);
      if (name === 'approve')
        await expect(shot.locator('.movie-answer')).toContainText(/valide|approve/);
      await page.clock.fastForward(time - 5900);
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
  await expect(page.locator('.reel-team')).not.toHaveClass(/animating/);
  await expect(page.locator('#modes .rail-indicator')).toBeVisible();
  expect(await page.locator('#modes .rail-indicator').evaluate((el) => el.getAnimations().length)).toBe(
    0,
  );
});

test('A direct link to the old question scene plays the answer automatically', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  test.setTimeout(36000);
  await page.goto(host.url + 'en/#demo-question');
  const film = page.locator('.reel-team');
  await expect(film).toHaveAttribute('data-phase', 'ask');
  await expect(film.locator('.shown .asking')).toContainText('coupon');
  await expect(film.locator('.shown .movie-answer.arrived')).toHaveCSS('opacity', '1', {
    timeout: 12500,
  });
  await expect(film.locator('.shown .movie-answer')).toContainText('discounted amount');
  await expect(film).toHaveAttribute('data-phase', 'resume', { timeout: 21000 });
  await expect(film.locator('.shown')).toContainText('wakes only the implementer');
  await expect(film.locator('button,a,input')).toHaveCount(0);
});
test('The full walkthrough fits a laptop and a phone without scrolling or touching the film', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const lang of ['en', 'fr']) {
    await page.goto(host.url + lang + '/#demo');
    const film = page.locator('.reel-team');
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [1280, 720],
      [820, 545],
      [390, 844],
      [375, 667],
      [320, 640],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(film).toHaveClass(/in-view/);
      await expect
        .poll(
          () =>
            film.evaluate((el) => {
              const { top, bottom } = el.getBoundingClientRect();
              return (
                top >=
                  parseInt(getComputedStyle(document.documentElement).getPropertyValue('--top')) - 1 &&
                bottom <= innerHeight + 1
              );
            }),
          { message: lang + ' ' + width + '×' + height },
        )
        .toBe(true);
    }
  }
});
test('The discount answer reaches the code, regression test, review and delivery on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  await page.goto(host.url + 'fr/#demo');
  const film = page.locator('.reel-team');
  await expect(film).toHaveClass(/in-view/);
  const beats = await film
    .locator('[data-beat]')
    .evaluateAll((els) => els.map((e) => [e.dataset.beat, Number(e.dataset.ms)]));
  await page.clock.runFor(64);
  for (const [name, duration] of beats) {
    await page.clock.fastForward(9900);
    const shot = film.locator('.shown');
    await expect(shot).toHaveAttribute('data-beat', name);
    await expect(shot.locator('.beat-head > span')).toBeVisible();
    await expect(film.locator('.assignment')).toContainText('dès 50 €');
    if (name === 'lead') await expect(shot.locator('.passage')).toContainText('Seuil et promo');
    if (name === 'plan') await expect(shot.locator('.plan-card')).toContainText('et une promo');
    if (name === 'ask') {
      await expect(shot.locator('.coupon-math b')).toContainText('−4 €');
      await expect(shot.locator('.coupon-math strong')).toContainText('48 €');
      await expect(shot.locator('.movie-answer')).toHaveCSS('opacity', '1');
      await expect(shot.locator('.movie-answer')).toContainText('après remise');
      await expect(shot.locator('.movie-answer b')).toHaveText('Toi');
      const wraps = await shot
        .locator('.movie-answer b')
        .evaluate((el) => el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) * 1.5);
      expect(wraps).toBe(false);
    }
    if (name === 'resume') await expect(shot.locator('.added')).toContainText('apresRemise');
    if (name === 'checks') await expect(shot.locator('.test-line').last()).toContainText('48 €');
    if (name === 'review')
      await expect(shot.locator('.agent-note')).toContainText('respectent ta réponse');
    if (name === 'approve') await expect(shot.locator('.movie-answer')).toContainText('Je valide');
    if (name === 'done') {
      await expect(shot.locator('.sum del')).toContainText('55 €');
      await expect(shot.locator('.sum b')).toHaveCSS('opacity', '1');
      await expect(shot.locator('.sum b')).toContainText('50 €');
    }
    await page.clock.fastForward(duration - 9900);
  }
  await expect(film).toHaveAttribute('data-cycle', '1');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(film).not.toHaveClass(/in-view/);
  await page.clock.fastForward(300000);
  await expect(film).toHaveAttribute('data-cycle', '1');
});
test('The question changes from idle to sent to resuming as the scripted reply arrives', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  for (const [lang, width] of [
    ['fr', 320],
    ['en', 1200],
  ]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 720 });
    await page.goto(host.url + lang + '/#demo-question');
    const scene = page.locator('.reel-team .shown');
    await expect(scene).toHaveAttribute('data-beat', 'ask');
    await page.clock.runFor(64);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    const hold = scene.locator('.hold');
    const sent = scene.locator('.sent');
    const waking = scene.locator('.waking');
    await page.clock.fastForward(5300);
    await expect(hold).toHaveCSS('opacity', '1');
    await expect(hold).toContainText(lang === 'fr' ? '0 appel' : '0 calls');
    await expect(sent).toHaveCSS('opacity', '0');
    await expect(waking).toHaveCSS('opacity', '0');
    await page.clock.fastForward(5700);
    await expect(scene.locator('.movie-answer')).toHaveCSS('opacity', '1');
    await expect(hold).toHaveCSS('opacity', '0');
    await expect(sent).toHaveCSS('opacity', '1');
    await expect(waking).toHaveCSS('opacity', '0');
    await page.clock.fastForward(3200);
    await expect(hold).toHaveCSS('opacity', '0');
    await expect(sent).toHaveCSS('opacity', '0');
    await expect(waking).toHaveCSS('opacity', '1');
    await expect(waking).toContainText(lang === 'fr' ? 'Même ticket' : 'Same ticket');
  }
});
