import { readFileSync } from 'node:fs';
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
  await expect(page.locator('#demo .transport:visible')).toHaveCount(0);
  await expect(page.locator('#demo .feature .f-scene:visible')).toHaveCount(21);
  await page.locator('#demo a[href="#solo"]').click();
  await expect(page.locator('.reel-protected .beats li:visible')).toHaveCount(11);
  await expect(page.locator('.reel-team .beats li:visible')).toHaveCount(8);
  await expect(page.locator('.reel-team')).toContainText('après remise');
  await expect(page.locator('.reel-team')).toContainText('relais/boutique/integration');
  await expect(page.locator('.reel-express')).toContainText('Livraion');
  await expect(
    page.locator(
      '.reel :is(.assignment,.beats) :is(button,input,select,a,[role=button],[tabindex],[data-tip])',
    ),
  ).toHaveCount(0);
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

test('A restored scroll offset cannot hide the linked film after a reload', async ({ page }) => {
  // Some Chromium builds restore the previous chapter's offset between
  // pageshow and the next frame when the page loads before its fonts.
  await page.addInitScript(() => {
    window.addEventListener(
      'pageshow',
      () => {
        requestAnimationFrame(() => {
          window.scrollTo(0, location.hash === '#demo-question' ? document.body.scrollHeight : 0);
        });
      },
      { once: true },
    );
  });
  for (const [hash, selector] of [
    ['express', '#express'],
    ['protected', '#protected'],
    ['demo-question', '.reel-team'],
  ]) {
    await page.goto(host.url + 'fr/#' + hash);
    await page.reload();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await expect(page.locator(selector)).toBeInViewport();
    if (hash === 'demo-question') await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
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
test('A single HTML response can play, seek and switch films without any subresources', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.route('**/*', (route) =>
    route.request().resourceType() === 'document' ? route.continue() : route.abort(),
  );
  await page.goto(host.url + 'fr/#start');
  const feature = page.locator('.feature');
  await expect(feature).toHaveClass(/playing/);
  await expect(feature).toHaveAttribute('data-phase', 'launch');
  await feature.locator('.step-next').click();
  await expect(feature).toHaveAttribute('data-phase', 'gift');
  await feature.locator('.step-next').click();
  await expect(feature).toHaveAttribute('data-phase', 'paths');
  await page.locator('#start a[href="#checkout"]').click();
  const first = page.locator('.reel-overview');
  await expect(first).toHaveClass(/playing/);
  await first.locator('.step-next').click();
  await expect(first).toHaveAttribute('data-phase', 'lead');
  await expect(first).toBeInViewport({ ratio: 0.96 });
  await expect(first).toHaveClass(/playing/);
  await first.locator('.step-prev').click();
  await expect(first).toHaveAttribute('data-phase', 'request');
  await page.locator('#modes a[href="#demo"]').click();
  await expect(feature).toHaveAttribute('data-phase', 'mission');
  await page.locator('#demo a[href="#solo"]').click();
  const team = page.locator('.reel-team');
  await expect(team).toHaveClass(/playing/);
  await team.locator('.toggle').click();
  await team.locator('[data-node="ask"]').click();
  await expect(team).toHaveClass(/paused/);
  await expect(team.locator('.shown .movie-answer.arrived')).toBeVisible();
  await team.locator('.toggle').click();
  await expect(team).toHaveClass(/playing/);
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
  await expect(page.locator('.feature .f-scene:visible')).toHaveCount(21);
  await expect(page.locator('.feature [data-beat="cost"] .f-description')).toContainText('35,5');
  await expect(page.locator('.feature [data-beat="night"] .f-caption')).toContainText('WebSocket');
  await expect(page.locator('[data-reel=team] .beats li:visible')).toHaveCount(8);
  await expect(page.locator('.reel-protected .beats li:visible')).toHaveCount(11);
  await expect(page.locator('.reel .transport:visible')).toHaveCount(0);
  await expect(page.locator('.reel-overview .mini-flow:visible')).toHaveCount(2);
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

test('All examples animate each action and hold its result until the reader advances', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  for (const [hash, kind, steps] of [
    ['solo', 'team', 'request lead issue ask resume checks approve done'],
    ['protected', 'protected', 'request lead plan consult issue ask resume checks review approve done'],
    ['express', 'express', 'request brief checks done'],
    ['questions', 'questions', 'request ask pause answer resume'],
    ['cross-project', 'cross', 'request lead api contract worker fix done'],
    ['checkout', 'overview', 'request lead ask worker checks done'],
  ]) {
    await page.goto(host.url + 'fr/#' + hash);
    const reel = page.locator('.reel-' + kind);
    await expect(reel).toHaveClass(/in-view/);
    await expect(reel.locator('.beats :is(button,input,select,a,[tabindex],[data-tip])')).toHaveCount(0);
    await expect(reel.locator('.transport')).toBeVisible();
    const team = kind === 'team' || kind === 'protected';
    const times = await reel
      .locator('[data-beat]')
      .evaluateAll((list) => list.map((el) => +el.dataset.ms));
    const sequence = steps.split(' ');
    await expect(reel.locator('.chapters .hub')).toHaveCount(sequence.length);
    if (team) {
      // The recipient of one message is the sender of the next. A manual
      // jump should provide enough context to reconstruct either side.
      const flow = await reel
        .locator('.handoff')
        .evaluateAll((nodes) =>
          nodes.map((el) => [el.firstElementChild.textContent, el.lastElementChild.textContent]),
        );
      expect(flow).toHaveLength(sequence.length);
      expect(flow[0][0]).toBe('Léa');
      expect(flow.at(-1)[1]).toBe('Fin du ticket');
      for (let i = 1; i < flow.length; i++) expect(flow[i][0]).toBe(flow[i - 1][1]);
      const manual = await reel
        .locator('li:has(.actor.person)')
        .evaluateAll((list) => list.map((el) => el.dataset.beat));
      expect(manual).toEqual(
        kind === 'team'
          ? ['request', 'ask', 'approve']
          : ['request', 'plan', 'consult', 'ask', 'approve'],
      );
    }
    expect(Math.min(...times)).toBeGreaterThanOrEqual(1500);
    const held = await reel
      .locator('[data-beat]')
      .evaluateAll((scenes) =>
        scenes.map(
          (scene) =>
            Number(scene.dataset.ms) -
            Math.max(0, ...[...scene.querySelectorAll('[data-at]')].map((e) => Number(e.dataset.at))),
        ),
      );
    expect(Math.min(...held)).toBeGreaterThanOrEqual(1500);
    const masks = await reel
      .locator('.brandMark')
      .first()
      .evaluate((el) => [null, '::before'].map((pseudo) => getComputedStyle(el, pseudo).maskImage));
    for (const [layer, name] of ['squircle', 'logo'].entries()) {
      const svg = readFileSync(new URL('../assets/' + name + '.svg', import.meta.url), 'utf8');
      expect(masks[layer]).toContain('data:image/svg+xml,' + encodeURIComponent(svg));
    }
    await expect(reel.locator('.shown .work-scene')).toBeVisible();
    await expect(reel.locator('.shown .plain')).toHaveCSS('clip-path', /inset/);
    const firstBox = await reel.boundingBox();
    // Let the first frame start, then advance one segment at a time.
    await page.clock.runFor(64);
    for (const [index, name] of sequence.entries()) {
      await expect(reel).toHaveAttribute('data-phase', name);
      await expect(reel.locator('[data-beat].shown')).toHaveAttribute('data-beat', name);
      await expect(reel.locator('[data-node].now')).toHaveAttribute('data-node', name);
      await expect(reel.locator('.shown .film-pane:visible')).toHaveCount(2);
      if (name === 'ask') await expect(reel.locator('.shown')).toContainText(/remise|promo/i);
      if (name === 'fix') await expect(reel.locator('.shown')).toContainText('deux versions');
      if (name === 'approve' && team)
        await expect(reel.locator('.shown .work-scene')).toContainText('a9c280b');
      if (name === 'resume' && team)
        await expect(reel.locator('.shown .added')).toContainText('apresRemise');
      if (name === 'checks') await expect(reel.locator('.shown .pass,.shown .green')).toHaveCount(3);
      if (name === 'done' && team)
        await expect(reel.locator('.shown .invoice.fixed .sum b')).toContainText('50 €');
      const box = await reel.boundingBox();
      expect(Math.abs(box.height - firstBox.height)).toBeLessThan(2);
      await page.clock.runFor(64);
      await page.clock.fastForward(times[index]);
      await expect(reel).toHaveClass(/complete/);
      await expect(reel.locator('.shown [data-at]:not(.arrived),.shown .writing')).toHaveCount(0);
      await page.clock.fastForward(300000);
      await expect(reel).toHaveAttribute('data-phase', name);
      await reel.locator('.step-next').click();
    }
    await expect(reel).toHaveAttribute('data-phase', sequence[0]);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('#checkout .beats li:visible')).toHaveCount(6);
  await expect(page.locator('#checkout .mini-flow:visible')).toHaveCount(2);
  await expect(page.locator('#checkout .prompt .message')).toContainText('teste les deux cas');
});
test('Both commands get the same request, edit and test the same rule, and leave different evidence', async ({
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
    await page.goto(host.url + lang + '/#checkout');
    const reel = page.locator('.reel-overview');
    await expect(reel).toHaveClass(/in-view/);
    await page.clock.runFor(64);
    await page.clock.fastForward(8100);
    const request = reel.locator('.assignment');
    await expect(request).toContainText('Léa');
    await expect(request).toContainText(lang === 'fr' ? '5 €' : '$5');
    await expect(request).toContainText(lang === 'fr' ? 'dès 50 €' : '$50 or more');
    await expect(request).toContainText(lang === 'fr' ? 'teste les deux cas' : 'test both cases');
    await expect(request).not.toContainText('.js');
    const prompt = await request.innerText();
    const shots = await reel
      .locator('[data-beat]')
      .evaluateAll((list) => list.map((el) => [el.dataset.beat, Number(el.dataset.ms)]));
    for (const [name, time] of shots) {
      await page.clock.runFor(64);
      await page.clock.fastForward(time);
      await expect(reel).toHaveAttribute('data-phase', name);
      await expect(request).toBeVisible();
      expect(await request.innerText()).toBe(prompt);
      const shot = reel.locator('.shown');
      await expect(shot.locator('.voice')).toBeVisible();
      const direct = shot.locator('.direct');
      const delegated = shot.locator('.delegated');
      await expect(direct.locator('.window-head b')).toHaveText('claude');
      await expect(delegated.locator('.window-head b')).toHaveText('claude-relais');
      if (name === 'request') {
        await expect(direct.locator('.statement')).toContainText(
          lang === 'fr' ? 'dossier de Léa' : 'Léa’s folder',
        );
        await expect(delegated.locator('.statement')).toContainText(
          lang === 'fr' ? 'copie Git' : 'Git worktree',
        );
        await expect(delegated.locator('.statement')).toContainText(
          lang === 'fr' ? 'Le brouillon reste' : 'The draft stays',
        );
        await expect(delegated.locator('.waypoint')).toHaveCount(3);
      }
      if (name === 'done') {
        await expect(direct.locator('.todo.arrived')).toHaveCount(1);
        await expect(direct.locator('.todo')).toHaveCount(2);
        await expect(delegated).toContainText('a9c280b');
        await expect(delegated.locator('.movie-answer.arrived')).toContainText(/valide|approve/);
        await expect(delegated.locator('.seal.arrived').last()).toContainText(/intact/);
      }
      if (name === 'ask') {
        await expect(delegated).toContainText('Questions');
        await expect(delegated.locator('.movie-answer.arrived > span')).toHaveText(
          await direct.locator('.identical > span').textContent(),
        );
      }
      if (name === 'lead') {
        await expect(direct.locator('.draft-row')).toContainText(
          lang === 'fr' ? 'accueil.js' : 'home.js',
        );
        await expect(direct).not.toContainText('Ticket');
        await expect(delegated.locator('.docket')).toContainText('Ticket');
        await expect(delegated.locator('.docket')).toContainText(
          lang === 'fr' ? 'panier.test.js' : 'cart.test.js',
        );
        await expect(delegated.locator('.statement')).toContainText(
          lang === 'fr' ? 'reste dans le chat' : 'stays in chat',
        );
      }
      if (name === 'worker') {
        await expect(direct.locator('.added')).toContainText('>= 50');
        await expect(delegated.locator('.added')).toHaveText(
          await direct.locator('.added').textContent(),
        );
      }
      if (name === 'checks') {
        for (const panel of [direct, delegated]) {
          await expect(panel.locator('.run code')).toHaveText('node --test');
          await expect(panel.locator('.test-line.arrived').first()).toContainText(/3 cas/);
        }
        await expect(direct.locator('.test-line')).toHaveText(
          await delegated.locator('.test-line').first().textContent(),
        );
        await expect(direct.locator('.failure.arrived')).toContainText(
          lang === 'fr' ? 'Titre manquant' : 'Missing title',
        );
        await expect(delegated.locator('.failure')).toHaveCount(0);
        await expect(delegated.locator('.test-line.arrived').last()).toContainText(
          lang === 'fr' ? 'accueil.test.js' : 'home.test.js',
        );
        await expect(delegated.locator('.seal.arrived')).toContainText('a9c280b');
      }
      await reel.locator('.step-next').click();
    }
  }
});

test('Léa opens the project, types her request, sends it and keeps it in view during the handoff', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  for (const [lang, width, height] of [
    ['fr', 1360, 820],
    ['en', 320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(host.url + lang + '/#solo');
    const film = page.locator('.reel-team');
    await expect(film).toHaveClass(/in-view/);
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(64);
    const top = film.locator('.assignment');
    const typed = film.locator('.shown .compose span[data-type]');
    const command = film.locator('.shown .run code');
    const message = top.locator('[data-utterance="request"]');
    const original = await message.textContent();
    const box = await film.boundingBox();
    await expect(top.locator('.intention')).toBeVisible();
    await expect(top.locator('.intention')).toContainText('55');
    await expect(film.locator('.shown .invoice.original .sum b')).toContainText('55');
    await expect(film.locator('.shown .shop-window .important b')).toContainText('50');
    await page.clock.fastForward(1400);
    await expect(command).toHaveClass(/writing/);
    expect(await command.innerText()).toMatch(/^clau/);
    expect(await command.innerText()).not.toContain('relais');
    await page.clock.fastForward(2000);
    await expect(command).not.toHaveClass(/writing/);
    expect(await command.innerText()).toBe('claude-relais');
    await expect(film.locator('.shown .launched.arrived')).toContainText(/Orchestra/);
    await expect(film.locator('.shown .ack')).toHaveCSS('opacity', '0');
    await page.clock.fastForward(3700);
    const partial = await typed.innerText();
    expect(partial).toContain(lang === 'fr' ? 'livraison gratuite' : 'shipping free');
    expect(partial.length).toBeLessThan(original.length);
    await expect(typed).toHaveClass(/writing/);
    await page.clock.fastForward(4100);
    expect(await typed.innerText()).toBe(original);
    await expect(film.locator('.shown .submitted')).toHaveClass(/arrived/);
    await expect(film.locator('.shown .ack')).not.toHaveClass(/arrived/);
    await page.clock.fastForward(1400);
    await expect(film.locator('.shown .ack.arrived')).toBeVisible();
    await expect(typed).not.toHaveClass(/writing/);
    const length = Number(await film.locator('.shown').getAttribute('data-ms'));
    await page.clock.fastForward(length - 12600);
    await expect(film).toHaveAttribute('data-phase', 'request');
    await film.locator('.step-next').click();
    await expect(film).toHaveAttribute('data-phase', 'lead');
    await expect(message).toBeVisible();
    expect(await message.innerText()).toBe(original);
    await expect(film.locator('.shown .conversation')).toContainText(
      lang === 'fr' ? 'Titre manquant' : 'Missing title',
    );
    await expect(film.locator('.shown .backstage')).toContainText(
      lang === 'fr' ? 'Historique du chat exclu' : 'Chat history excluded',
    );
    await expect(film.locator('.shown .backstage .file-found :is(span,b)')).toHaveText(
      lang === 'fr' ? ['panier.js', 'panier.test.js'] : ['cart.js', 'cart.test.js'],
    );
    await expect(film.locator('.shown .backstage .docket')).toContainText('Ticket');
    expect(Math.abs((await film.boundingBox()).height - box.height)).toBeLessThan(2);
  }
});

test('The home screen shows a question, a zero-call wait and a reply that resumes work on the original device', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  await page.goto(host.url + 'en/#questions');
  await page.evaluate(() => document.fonts.ready);
  const film = page.locator('.reel-questions');
  const current = film.locator('.shown');
  await expect(film).toHaveClass(/in-view/);
  const next = async (elapsed = 0) => {
    await page.clock.fastForward(Math.max(0, Number(await current.getAttribute('data-ms')) - elapsed));
    await film.locator('.step-next').click();
    await expect(film).toHaveClass(/playing/);
    await page.clock.runFor(64);
  };
  await page.clock.runFor(64);
  await expect(current.locator('.window-head b')).toHaveText(['Home · Terminal', 'Work · Terminal']);
  await next();
  await expect(current.locator('.window-head b')).toHaveText(['Home · Questions', 'Work · Agent']);
  await page.clock.fastForward(4200);
  await expect(current.locator('.asking.arrived')).toContainText('coupon');
  await next(4200);
  await page.clock.fastForward(3400);
  const timer = current.locator('[data-minutes]');
  await expect(timer).toHaveText(/^04:/);
  await expect(current.locator('.backstage .dial')).toHaveText('0');
  await page.clock.fastForward(4700);
  await expect(timer).toHaveText('10:00');
  await expect(current.locator('.backstage .dial')).toHaveText('0');
  await next(8100);
  await page.clock.fastForward(11400);
  await expect(current.locator('.movie-answer.arrived')).toContainText('Use the discounted amount.');
  await expect(current.locator('.sent.arrived')).toContainText('Answer sent');
  await next(11400);
  await expect(current.locator('.window-head b')).toHaveText(['Home · Questions', 'Work · Agent']);
  await expect(current.locator('.backstage .added')).toContainText('afterDiscount');
  await expect(current.locator('.conversation .added')).toHaveCount(0);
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
  await expect(page.locator('.feature')).not.toHaveClass(/animating/);
  await expect(page.locator('.reel-team')).not.toHaveClass(/animating/);
  await expect(page.locator('#modes .rail-indicator')).toBeVisible();
  expect(await page.locator('#modes .rail-indicator').evaluate((el) => el.getAnimations().length)).toBe(
    0,
  );
});

test('The answer animates by itself but the question stays until the reader advances', async ({
  page,
}) => {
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
  await expect(film).toHaveClass(/complete/, { timeout: 11000 });
  await expect(film).toHaveAttribute('data-phase', 'ask');
  await film.locator('.step-next').click();
  await expect(film).toHaveAttribute('data-phase', 'resume');
  await expect(film.locator('.shown')).toContainText('wakes only the implementer');
  await expect(film.locator('.beats :is(button,a,input)')).toHaveCount(0);
});
test('The full walkthrough fits a laptop and a phone without scrolling or touching the film', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const lang of ['en', 'fr']) {
    await page.goto(host.url + lang + '/#solo');
    const film = page.locator('.reel-team');
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [1280, 720],
      [820, 545],
      [390, 844],
      [375, 667],
      [320, 640],
      [320, 568],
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
  await page.goto(host.url + 'fr/#protected');
  const film = page.locator('.reel-protected');
  await expect(film).toHaveClass(/in-view/);
  const beats = await film
    .locator('[data-beat]')
    .evaluateAll((els) => els.map((e) => [e.dataset.beat, Number(e.dataset.ms)]));
  await page.clock.runFor(64);
  for (const [name, duration] of beats) {
    await page.clock.runFor(64);
    await page.clock.fastForward(9900);
    const shot = film.locator('.shown');
    await expect(shot).toHaveAttribute('data-beat', name);
    await expect(shot.locator('.beat-head .voice')).toBeVisible();
    await expect(film.locator('.assignment')).toContainText('dès 50 €');
    if (name === 'lead') await expect(shot.locator('.docket')).toContainText('Port offert');
    if (name === 'plan') await expect(shot.locator('.plan-card')).toContainText('et une promo');
    if (name === 'ask') {
      await expect(shot.locator('.coupon-math b')).toContainText('−4 €');
      await expect(shot.locator('.coupon-math strong')).toContainText('48 €');
      await expect(shot.locator('.movie-answer')).toHaveCSS('opacity', '1');
      await expect(shot.locator('.movie-answer')).toContainText('après remise');
      await expect(shot.locator('.movie-answer b')).toHaveText('Léa');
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
    await page.clock.fastForward(Math.max(0, duration - 9900));
    if (name !== 'done') await film.locator('.step-next').click();
  }
  await expect(film).toHaveAttribute('data-phase', 'done');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(film).not.toHaveClass(/in-view/);
  await page.clock.fastForward(300000);
  await expect(film).toHaveAttribute('data-phase', 'done');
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
    await page.clock.fastForward(2500);
    const draft = scene.locator('.movie-answer.drafting [data-utterance=reply]');
    await expect(draft).toHaveClass(/writing/);
    const partial = await draft.innerText();
    expect(partial.length).toBeGreaterThan(1);
    expect(partial.length).toBeLessThan((await draft.textContent()).length);
    await expect(sent).toHaveCSS('opacity', '0');
    await page.clock.fastForward(3200);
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

test('Playback buttons and chapters work in both directions without waiting for the script', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  for (const [hash, kind, lang] of [
    ['checkout', 'overview', 'fr'],
    ['solo', 'team', 'en'],
    ['protected', 'protected', 'fr'],
    ['express', 'express', 'en'],
    ['questions', 'questions', 'fr'],
    ['cross-project', 'cross', 'en'],
  ]) {
    const fr = lang === 'fr';
    await page.goto(host.url + lang + '/#' + hash);
    const film = page.locator('.reel-' + kind);
    await expect(film).toHaveClass(/playing/);
    const controls = film.locator('.transport');
    const prev = controls.getByRole('button', { name: fr ? 'Précédent' : 'Previous', exact: true });
    const next = controls.locator('.step-next');
    const pause = controls.getByRole('button', { name: 'Pause', exact: true });
    const play = controls.getByRole('button', { name: fr ? 'Revoir' : 'Replay', exact: true });
    const phases = await film
      .locator('[data-beat]')
      .evaluateAll((nodes) => nodes.map((el) => el.dataset.beat));
    const current = async (index, finished = true) => {
      const id = phases.at(index);
      await expect(film).toHaveAttribute('data-phase', id);
      await expect(controls.locator('[aria-current=step]')).toHaveAttribute('data-node', id);
      if (finished)
        await expect(film.locator('.shown [data-at]:not(.arrived),.shown .writing')).toHaveCount(0);
      await expect(film.locator('.shown .film-pane:visible')).toHaveCount(2);
      await expect(controls.getByRole('status')).toContainText(
        await film.locator('.shown .voice').textContent(),
      );
    };
    await next.click();
    await current(1, false);
    await expect(film).toHaveClass(/playing/);
    await pause.click();
    await expect(film).toHaveClass(/paused/);
    await prev.click();
    await current(0);
    await expect(prev).toBeDisabled();
    await page.keyboard.press('ArrowLeft');
    await current(0);
    await controls.locator('.hub').last().click();
    await current(-1);
    await next.click();
    await current(0);
    const target = Math.floor(phases.length / 2);
    await controls.locator('.hub').nth(target).click();
    await current(target);
    await page.keyboard.press('ArrowLeft');
    await current(target - 1);
    await page.keyboard.press('ArrowRight');
    await current(target);
    await page.keyboard.press('End');
    await current(-1);
    await page.keyboard.press('Home');
    await current(0);
    await expect(film).toHaveClass(/paused/);
    await play.click();
    await expect(film).toHaveClass(/playing/);
  }
});

test('Seeking across the reply preserves pause and reverses the typing, message and wake-up', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  await page.goto(host.url + 'fr/#solo');
  const film = page.locator('.reel-team');
  await expect(film).toHaveClass(/in-view/);
  await page.clock.runFor(64);
  const control = film.getByRole('slider', { name: 'Position dans l’étape' });
  const answer = film.locator('[data-beat=ask]');
  await film.locator('.toggle').click();
  await film.locator('[data-node=ask]').click();
  const total = Number(await control.getAttribute('max'));
  const coordinate = (box, t) => box.x + 7 + ((box.width - 14) * t) / total;
  const seek = async (seconds) => {
    await control.fill(String(Math.min(seconds, total)));
    await expect(film).toHaveAttribute('data-phase', 'ask');
  };
  await expect(answer.locator('.movie-answer')).toHaveCSS('opacity', '1');
  await expect(answer.locator('.waking')).toHaveCSS('opacity', '1');
  await expect(answer.locator('.parcel strong')).toBeVisible();
  await expect(answer).toHaveClass(/received/);
  const held = await control.inputValue();
  await page.clock.fastForward(80000);
  expect(await control.inputValue()).toBe(held);
  await seek(3);
  await expect(answer.locator('.parcel strong')).not.toBeVisible();
  await expect(answer.locator('.movie-answer')).toHaveCSS('opacity', '0');
  await expect(answer.locator('.hold')).toHaveCSS('opacity', '1');
  await seek(8);
  await expect(answer.locator('.movie-answer.drafting .writing')).toBeVisible();
  await expect(answer.locator('.parcel strong')).not.toBeVisible();
  await seek(10.5);
  await expect(answer).toHaveClass(/dispatched/);
  await expect(answer).not.toHaveClass(/received/);
  await expect(answer.locator('.sent')).toHaveCSS('opacity', '1');
  await seek(14.5);
  await expect(answer.locator('.waking')).toHaveCSS('opacity', '1');
  await expect(answer.locator('.parcel')).toHaveCSS('--along', '1');
  await expect(control).toHaveAttribute('aria-valuetext', /Léa tranche/);
  await page.keyboard.press('Control+k');
  await expect(page.locator('#query')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(film).toHaveAttribute('data-phase', 'ask');
  await page.keyboard.press('Escape');
  await film.locator('.toggle').click();
  await expect(film).toHaveClass(/playing/);
  const box = await control.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(coordinate(box, Number(await control.inputValue())), y);
  await page.mouse.down();
  await page.mouse.move(coordinate(box, 5), y, { steps: 10 });
  await expect(film).not.toHaveClass(/playing/);
  await page.clock.fastForward(45000);
  await expect(film).toHaveAttribute('data-phase', 'ask');
  await page.mouse.move(coordinate(box, total - 3), y, { steps: 7 });
  await page.mouse.up();
  await expect(film).toHaveClass(/playing/);
  await expect(film).toHaveAttribute('data-phase', 'ask');
  await page.clock.runFor(64);
  await page.clock.fastForward(6000);
  await expect(film).toHaveAttribute('data-phase', 'ask');
  await expect(film).toHaveClass(/complete/);
  await expect(film).not.toHaveClass(/playing/);
});

test('A small phone can skip and read a complete step without scrolling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(host.url + 'fr/#solo');
  const film = page.locator('.reel-team');
  await expect(film).toHaveClass(/playing/);
  const button = async (name) => {
    const locator = film.getByRole('button', { name, exact: true });
    await expect(locator).toBeInViewport({ ratio: 1 });
    await locator.click();
  };
  await button('Pause');
  for (const phase of ['lead', 'issue', 'ask', 'resume']) {
    await button('Suivant');
    await expect(film).toHaveAttribute('data-phase', phase);
    await expect(film.locator('.shown.received .parcel strong')).toBeVisible();
  }
  await button('Précédent');
  await expect(film.locator('.shown .movie-answer.arrived')).toContainText('après remise');
  await expect(film.locator('.shown .waking')).toHaveCSS('opacity', '1');
  await expect(film).toHaveClass(/paused/);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await button('Revoir');
  await expect(film).toHaveClass(/playing/);
});
