// Check the public film with its real controls and its published totals.
// The clock only skips the wait, it never clicks an on-screen decision.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { preview } from '../scripts/guide/preview.mjs';

let host;
test.beforeAll(async () => {
  host = process.env.RELAIS_GUIDE_URL ? { url: process.env.RELAIS_GUIDE_URL } : await preview();
});
test.afterAll(() => host?.close?.());
test.use({ locale: 'fr-FR', colorScheme: 'dark', reducedMotion: 'no-preference' });
const sequence =
  'gift paths same tokens cost overhead mission native plan brief block alerts night wake api share joint fix receipt'.split(
    ' ',
  );
const price = JSON.parse(
  readFileSync(new URL('../docs/benchmarks/conversation.json', import.meta.url)),
).rows;

test('Both parts play without interaction, with time to read after every result', async ({ page }) => {
  test.setTimeout(45000);
  await page.clock.install({ time: new Date('2026-03-07T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-03-07T10:00:01Z'));
  await page.goto(host.url + 'fr/#start');
  const film = page.locator('.feature');
  await expect(film).toHaveClass(/playing/);
  const scene = film.locator('.f-scene.shown');
  const chapters = film.locator('.chapters .hub:visible');
  await expect(film.locator('.f-scenes :is(button,input,select,a,textarea,[tabindex])')).toHaveCount(0);
  await page.clock.runFor(64);
  for (const [i, name] of sequence.entries()) {
    await expect(scene).toHaveAttribute('data-beat', name);
    await expect(film.locator('.chapters [aria-current=step]')).toHaveAttribute('data-node', name);
    await expect(chapters).toHaveCount(i < 6 ? 6 : 13);
    await expect(film.locator('[aria-pressed=true]')).toHaveAttribute('data-part', i < 6 ? '0' : '1');
    const duration = Number(await scene.getAttribute('data-ms'));
    const hold = Number(await scene.getAttribute('data-settled'));
    expect(duration - hold).toBeGreaterThanOrEqual(10000);
    await expect(scene.locator('.f-comment .arrived')).toHaveCount(0);
    await page.clock.fastForward(hold);
    await expect(scene.locator('[data-at]:not(.arrived),.writing')).toHaveCount(0);
    if (name === 'block') await expect(scene.locator('[data-status]').first()).toHaveText('Question');
    if (name === 'night') await expect(scene.locator('[data-clock]')).toHaveText('08:00');
    if (name === 'wake') await expect(scene.locator('[data-status]').first()).toHaveText('En cours');
    if (name === 'api')
      await expect(scene.locator('[data-status]')).toHaveText(['Intégrée', 'En cours']);
    if (name === 'joint') await expect(scene.locator('[data-status]').last()).toHaveText('Bloquée');
    if (name === 'fix') await expect(scene.locator('[data-status]').last()).toHaveText('À valider');
    if (name === 'receipt')
      await expect(scene.locator('[data-status]')).toHaveText(['Intégrée', 'Intégrée']);
    await page.clock.fastForward(duration - hold);
  }
  await expect(film).toHaveAttribute('data-cycle', '1');
  await expect(film).toHaveAttribute('data-phase', 'gift');
});

for (const lang of ['fr', 'en'])
  test(
    'Displayed savings match the paired conversations and show the separate counterexample · ' + lang,
    async ({ page }) => {
      const fr = lang === 'fr';
      await page.goto(host.url + lang + '/#measured-cost');
      const film = page.locator('.feature');
      await expect(film).toHaveAttribute('data-phase', 'cost');
      await film.locator('.toggle').click();
      const go = async (name) => film.locator('[data-node="' + name + '"]').click();
      const pairs = [1, 2, 3].map((i) =>
        ['direct', 'relais'].map((arm) => price.find((row) => row.arm === arm && row.trial === i)),
      );
      const current = film.locator('.shown');
      await go('paths');
      await expect(current.locator('.f-amount')).toHaveText(
        pairs[0].map((r) => r.turns + (fr ? ' tours' : ' turns')),
      );
      await go('same');
      await expect(current.locator('.f-proofline b')).toHaveText(
        fr
          ? ['0 €', '0 €', 'null', 'null', 'Erreur', 'Erreur']
          : ['$0', '$0', 'null', 'null', 'Error', 'Error'],
      );
      await go('tokens');
      await expect(current.locator('[data-count]')).toHaveText(
        pairs[0].map((r) => r.tokens.toLocaleString(lang)),
      );
      await go('cost');
      for (const [index, key] of ['tokens', 'usd'].entries()) {
        const sorted = pairs.map(([d, r]) => 1 - r[key] / d[key]).sort((a, b) => a - b);
        const median = sorted[1].toLocaleString(lang, {
          style: 'percent',
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });
        await expect(current.locator('.study-result b').nth(index)).toHaveText('−' + median);
      }
      await expect(current.locator('.f-scene-meta')).toContainText('v0.1');
      await go('overhead');
      for (const amount of [29575, 19347, 40265])
        await expect(current.locator('.f-meters')).toContainText(amount.toLocaleString(lang));
      await film.locator('.step-next').click();
      await expect(film).toHaveAttribute('data-phase', 'mission');
      await film.locator('.step-prev').click();
      await expect(film).toHaveAttribute('data-phase', 'overhead');
      await expect(film).toHaveClass(/paused/);
    },
  );

test('Seeking in the overnight story rewinds both the reply and the device state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(host.url + 'fr/#demo');
  const film = page.locator('#demo .feature');
  await expect(film).toHaveAttribute('data-phase', 'mission');
  await film.locator('.toggle').click();
  const slider = film.getByRole('slider');
  const offsets = await film.locator('.f-scene[data-act="1"]').evaluateAll((list) => {
    let t = 0;
    return Object.fromEntries(
      list.map((e) => {
        const offset = t;
        t += Number(e.dataset.ms);
        return [e.dataset.beat, offset / 1000];
      }),
    );
  });
  const scene = film.locator('.shown');
  const seek = async (name, s) => {
    await slider.fill(String((offsets[name] + s).toFixed(1)));
    await expect(film).toHaveAttribute('data-phase', name);
  };
  await seek('alerts', 10);
  await expect(scene.locator('.f-route b')).toHaveText([
    'Notification',
    'Répondre',
    'Répondre',
    'Lecture seule',
  ]);
  await seek('night', 0.8);
  await expect(scene.locator('[data-clock]')).toHaveText('18:00');
  await seek('night', 4.8);
  await expect(scene.locator('[data-clock]')).toHaveText(/^00:5/);
  await expect(scene.locator('.zero-meter b')).toHaveText('0');
  await seek('wake', 5);
  await expect(scene.locator('.f-waiting')).toBeVisible();
  const packet = scene.locator('.f-track span');
  const before = await packet.boundingBox();
  await seek('wake', 8);
  await expect(scene.locator('.f-waiting')).toBeHidden();
  expect((await packet.boundingBox()).x).toBeGreaterThan(before.x + 16);
  await expect(scene.locator('[data-status]')).toHaveText(['En cours', 'Attend l’API']);
  await expect(scene.locator('.f-row.arrived').last()).toContainText('1 reprise');
  await seek('wake', 2);
  await expect(scene.locator('.f-waiting')).toBeVisible();
  await expect(packet).toHaveCSS('opacity', '0');
  await expect(scene.locator('.writing')).toHaveCount(1);
  await expect(scene.locator('.f-row.arrived')).toHaveCount(0);
  await expect(scene.locator('[data-status]')).toHaveText(['Question', 'Attend l’API']);
  await seek('api', 5);
  await expect(scene.locator('[data-status]')).toHaveText(['À valider', 'Attend l’API']);
  await seek('joint', 10);
  await expect(scene.locator('.f-execution')).toContainText('55 € ≠ 50 €');
  await film.locator('.step-next').click();
  await expect(scene.locator('.f-row.arrived').last()).toContainText('50 €');
  await page.keyboard.press('End');
  await expect(scene.locator('.f-total b')).toHaveText('50 €');
  await page.keyboard.press('Home');
  await expect(film).toHaveAttribute('data-phase', 'mission');
  await film.locator('[data-part="0"]').click();
  await expect(film).toHaveAttribute('data-phase', 'gift');
  await expect(film).toHaveClass(/paused/);
  await film.locator('.toggle').click();
  await film.locator('[data-part="1"]').click();
  await expect(film).toHaveClass(/playing/);
  await expect(film).toHaveAttribute('data-phase', 'mission');
  expect(Number(await slider.inputValue())).toBeLessThan(3);
});

test('Links to an explanation start the right scene or reach the matching static text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const film = page.locator('.feature');
  for (const [hash, name] of [
    ['question-routes', 'alerts'],
    ['remote-reply', 'wake'],
    ['overnight', 'night'],
    ['measured-cost', 'cost'],
    ['joint-check', 'joint'],
  ]) {
    await page.goto(host.url + 'en/#' + hash);
    await expect(film).toHaveClass(/playing/);
    await expect(film.locator('.shown')).toHaveAttribute('data-beat', name);
    await expect(film.locator('.player')).toBeInViewport({ ratio: 0.98 });
    // Switch while requestAnimationFrame is active, not only on first paint.
    const slider = film.getByRole('slider');
    await expect(slider).not.toHaveValue(await slider.inputValue());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(film.locator('.transport')).toBeHidden();
    await expect(film.locator('[data-beat="' + name + '"] .f-description')).toBeInViewport({
      ratio: 0.97,
    });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(film).toHaveClass(/playing/);
    await expect(film.locator('.shown')).toHaveAttribute('data-beat', name);
    await expect(film.locator('.player')).toBeInViewport({ ratio: 0.98 });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(film.locator('[data-beat="joint"] .f-description')).toBeInViewport({ ratio: 0.97 });
  await expect(film.locator('[data-beat="cost"] .f-description')).toContainText('35.5%');
  await expect(film.locator('[data-beat="night"] .f-caption')).toContainText('WebSocket');
});

// Check the completed frames, not only the first screen. A caption, the
// branch labels or a newly translated prompt can be taller than its peers.
for (const lang of ['fr', 'en'])
  test(
    'Each scene and its controls fit phones in both orientations and laptops · ' + lang,
    async ({ page }) => {
      test.setTimeout(45000);
      await page.goto(host.url + lang + '/#start');
      await page.evaluate(() => document.fonts.ready);
      const film = page.locator('.feature');
      await film.locator('.toggle').click();
      for (const [width, height] of [
        [320, 568],
        [375, 667],
        [390, 844],
        [430, 932],
        [568, 320],
        [667, 375],
        [844, 390],
        [915, 412],
        [768, 1024],
        [981, 710],
        [1280, 720],
        [1366, 768],
        [1600, 900],
      ]) {
        await page.setViewportSize({ width, height });
        const issues = await film.evaluate((el) => {
          const rect = (e) => e.getBoundingClientRect();
          const clipped = [];
          window.scrollTo(0, 0);
          for (const button of el.querySelectorAll('.hub')) {
            button.click();
            const scene = el.querySelector('.shown');
            const { beat } = scene.dataset;
            const frame = rect(scene.querySelector('.f-stage'));
            const visual = rect(scene.querySelector('.f-visual').firstElementChild);
            const box = rect(el);
            const ledger = scene.querySelector('.f-ledger');
            const caption = rect(scene.querySelector('.f-comment'));
            const controls = rect(el.querySelector('.player'));
            const header = rect(document.querySelector('header'));
            const check = (bad, why) => {
              if (bad) clipped.push(beat + ' · ' + why);
            };
            check(box.left < -1 || box.right > innerWidth + 1, 'width');
            check(box.top < header.bottom - 2 || box.bottom > innerHeight + 2 || scrollY > 1, 'page');
            check(controls.bottom > innerHeight + 2 || controls.top < caption.bottom - 2, 'controls');
            check(visual.top < frame.top - 2 || visual.bottom > frame.bottom + 2, 'illustration');
            check(ledger?.offsetHeight && rect(ledger).bottom > visual.top + 2, 'status');
            for (const target of scene.querySelectorAll('.f-stage,.tile,.f-comment,.f-heading')) {
              check(target.scrollWidth > target.clientWidth + 2, 'overflow ' + target.className);
            }
          }
          return clipped;
        });
        expect(issues, width + ' × ' + height).toEqual([]);
      }
    },
  );

test('The overnight index tells the story in order and takes the reader back to a running film', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(host.url + 'fr/#demo');
  const film = page.locator('.feature');
  const index = page.locator('.film-index');
  const ids = await index.locator('a').evaluateAll((nodes) => nodes.map((a) => a.dataset.chapter));
  expect(ids).toEqual([
    'mission',
    'plan',
    'alerts',
    'night',
    'wake',
    'api',
    'share',
    'joint',
    'fix',
    'receipt',
  ]);
  for (const name of ['share', 'night', 'wake', 'joint', 'fix']) {
    const link = index.locator('[data-chapter="' + name + '"]');
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'step');
    await expect(film).toHaveAttribute('data-phase', name);
    await expect(film).toHaveClass(/playing/);
    await expect(film.locator('.player')).toBeInViewport({ ratio: 0.99 });
  }
  await page.goBack();
  await expect(film).toHaveAttribute('data-phase', 'joint');
  await expect(film).toHaveClass(/playing/);
});
