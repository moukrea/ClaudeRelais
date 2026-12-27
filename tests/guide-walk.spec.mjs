import { test, expect } from '@playwright/test';
import { preview } from '../scripts/guide/preview.mjs';

let host;
test.beforeAll(async () => {
  host = process.env.RELAIS_GUIDE_URL ? { url: process.env.RELAIS_GUIDE_URL } : await preview();
});
test.afterAll(() => host?.close?.());
test.use({ locale: 'fr-FR', colorScheme: 'dark', reducedMotion: 'reduce' });

// Where each walkthrough lives, and the station of each of its steps.
const walks = {
  fix: ['start', ['Toi', 'Ticket', 'Chat', 'Contrôles', 'Accord', 'Livré']],
  here: ['demo', ['Toi', 'Ticket', 'Chat', 'Contrôles', 'Chat', 'Accord', 'Livré']],
  typo: ['demo', ['Toi', 'Chat', 'Contrôles', 'Accord']],
  sensitive: ['demo', ['Toi', 'Chat', 'Contrôles', 'Accord', 'Livré']],
  question: ['questions', ['Toi', 'Agent', 'Toi', 'Toi', 'Agent']],
  approve: ['review', ['Contrôles', 'Accord', 'Livré']],
  report: ['chat', ['Toi', 'Ticket', 'Agent', 'Accord', 'Livré']],
  cross: ['cross-project', ['Toi', 'Ticket', 'Livré', 'Agent', 'Contrôles', 'Livré']],
  auto: ['auto', ['Toi', 'Ticket', 'Agent', 'Contrôles', 'Livré', 'Accord', 'Toi']],
  team: ['team', ['L’équipe', 'Ticket', 'Agent', 'Accord', 'Livré']],
  list: ['team', ['L’équipe', 'Ticket', 'Agent', 'Livré', 'Agent', 'L’équipe']],
};
const find = (page, kind) => page.locator(`#${walks[kind][0]} [data-walk=${kind}]`);
const shown = (walk) => walk.locator('.walk-steps > li.on');

test('Every walkthrough shows one step at a time on the same six stations', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const [kind, [chapter, stations]] of Object.entries(walks)) {
    await page.goto(host.url + 'fr/#' + chapter);
    const walk = find(page, kind);
    await expect(walk.locator('.walk-track li')).toHaveCount(6);
    await expect(walk.locator('.walk-track li').nth(1)).toHaveText('Ticket');
    await expect(walk.locator('.walk-steps > li')).toHaveCount(stations.length);
    await expect(walk.locator('.walk-dots button')).toHaveCount(stations.length);
    await expect(walk.locator('.walk-prev')).toBeDisabled();
    for (const [i, station] of stations.entries()) {
      // One panel, one lit station, and a label that names both.
      await expect(walk.locator('.walk-steps > li:visible')).toHaveCount(1);
      await expect(walk.locator('.walk-track li.on')).toHaveText(station);
      await expect(shown(walk).locator('small')).toHaveText(
        `${i + 1} / ${stations.length} · ${station}`,
      );
      await expect(shown(walk).locator('.walk-art > *').first()).toBeVisible();
      await expect(walk.locator('.walk-dots [aria-current=step]')).toHaveCount(1);
      if (i < stations.length - 1) await walk.locator('.walk-next').click();
    }
    await expect(walk.locator('.walk-next')).toBeDisabled();
    await walk.locator('.walk-dots button').first().click();
    await expect(shown(walk).locator('small')).toContainText('1 / ');
  }
  expect(errors).toEqual([]);
});

test('A fix goes from the message to an intact draft, in six plain steps', async ({ page }) => {
  await page.goto(host.url + 'fr/#start');
  const walk = find(page, 'fix');
  const titles = [
    'Tu décris ce que tu veux',
    'Relais en fait un ticket',
    'Claude code dans une copie du projet',
    'Relais lance les contrôles',
    'Tu relis et tu donnes ton accord',
    'C’est livré, ton brouillon est intact',
  ];
  for (const [i, title] of titles.entries()) {
    await expect(shown(walk).locator('h3')).toHaveText(title);
    // A step stays short enough to read at a glance.
    const words = (await shown(walk).locator('p').innerText()).split(/\s+/).length;
    expect(words).toBeLessThan(32);
    if (i === 0) await expect(shown(walk).locator('.w-bubble')).toContainText('livraison gratuite');
    if (i === 2) await expect(shown(walk)).toContainText('brouillon intact');
    if (i === 4) await expect(shown(walk).locator('.w-row').last()).toHaveText(/No → Yes/);
    if (i < titles.length - 1) await walk.locator('.walk-next').click();
  }
  await expect(shown(walk)).toContainText('relais/boutique/integration');
  await expect(shown(walk)).toContainText('brouillon toujours là');
  // Stations left behind stay marked, and the line reaches the last one.
  await expect(walk.locator('.walk-track li.done')).toHaveCount(5);
  expect(await walk.evaluate((el) => el.style.getPropertyValue('--reach'))).toBe('5');
});

test('A question brings the work back to the reader, then to the agent', async ({ page }) => {
  await page.goto(host.url + 'fr/#questions');
  const walk = find(page, 'question');
  const at = () => walk.evaluate((el) => el.style.getPropertyValue('--at'));
  await expect(shown(walk).locator('.w-bubble')).toContainText('Fais-le en arrière-plan');
  await walk.locator('.walk-next').click();
  // The request and its ticket are behind once the agent asks.
  await expect(walk.locator('.walk-track li.done')).toHaveText(['Toi', 'Ticket']);
  expect(await at()).toBe('2');
  await expect(shown(walk).locator('.w-bubble.asking')).toContainText('Le port est offert ?');
  await walk.locator('.walk-next').click();
  expect(await at()).toBe('0');
  await expect(walk.locator('.walk-track li.on')).toHaveText('Toi');
  await walk.locator('.walk-next').click();
  await expect(shown(walk).locator('.w-bubble.mine')).toContainText('après remise');
  await walk.locator('.walk-next').click();
  expect(await at()).toBe('2');
  await expect(shown(walk)).toContainText('reprise');
});

test('A story marks the station it never visits', async ({ page }) => {
  await page.goto(host.url + 'fr/#chat');
  const report = find(page, 'report');
  await expect(report.locator('.walk-track li.skipped')).toHaveText('Contrôles');
  for (let i = 0; i < 4; i++) await report.locator('.walk-next').click();
  await expect(report.locator('.walk-track li.done')).toHaveCount(4);
  await expect(report.locator('.walk-track li.skipped')).not.toHaveClass(/done/);
  await expect(shown(report)).toContainText('aucun');
});

test('Work done by the conversation never shows an agent', async ({ page }) => {
  for (const kind of ['fix', 'here', 'typo', 'sensitive', 'question', 'auto']) {
    await page.goto(host.url + 'fr/#' + walks[kind][0]);
    const third = find(page, kind).locator('.walk-track li').nth(2);
    await expect(third).toHaveText(['question', 'auto'].includes(kind) ? 'Agent' : 'Chat');
  }
});

test('The keyboard steps through a walkthrough and the search opens the matching step', async ({
  page,
}) => {
  await page.goto(host.url + 'fr/#start');
  const walk = find(page, 'fix');
  await walk.locator('.walk-next').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(shown(walk).locator('small')).toHaveText('3 / 6 · Chat');
  await expect(walk.locator('.walk-status')).toHaveText('3 / 6 · Claude code dans une copie du projet');
  await page.keyboard.press('ArrowLeft');
  await expect(shown(walk).locator('small')).toHaveText('2 / 6 · Ticket');
  await page.goto(host.url + 'fr/#install');
  await page.keyboard.press('/');
  await page.locator('#query').fill('une revue indépendante');
  await page.keyboard.press('Enter');
  await expect(page.locator('#demo')).toBeVisible();
  await expect(shown(find(page, 'sensitive')).locator('h3')).toHaveText(
    'Après les tests, une revue indépendante',
  );
  await expect(find(page, 'sensitive')).toBeInViewport();
});

test('With reduced motion nothing moves until the reader asks', async ({ page }) => {
  await page.goto(host.url + 'fr/#start');
  const walk = find(page, 'fix');
  await expect(walk.locator('.walk-play')).toHaveAttribute('data-state', 'paused');
  await expect(walk.locator('.walk-play')).toHaveText('Lire');
  await page.waitForTimeout(400);
  await expect(walk).not.toHaveAttribute('data-playing', '');
  expect(
    await walk.locator('.walk-baton').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe('0s');
  await walk.locator('.walk-play').click();
  await expect(walk.locator('.walk-play')).toHaveText('Pause');
  await walk.locator('.walk-play').click();
  await expect(walk.locator('.walk-play')).toHaveText('Lire');
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('A walkthrough plays once, waits under the pointer and yields to the reader', async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto(host.url + 'fr/#start');
    const walk = find(page, 'fix');
    const step = () => shown(walk).locator('small');
    await page.mouse.move(2, 2);
    await expect(walk).toHaveAttribute('data-playing', '');
    await expect(walk.locator('.walk-play')).toHaveText('Pause');
    await expect(step()).toHaveText('1 / 6 · Toi');
    await page.clock.runFor(6600);
    await expect(step()).toHaveText('2 / 6 · Ticket');
    // The pointer rests on it: the reader is reading, the clock waits.
    await walk.locator('.walk-steps').hover();
    await expect(walk).toHaveAttribute('data-held', '');
    await page.clock.runFor(20000);
    await expect(step()).toHaveText('2 / 6 · Ticket');
    await page.mouse.move(2, 2);
    await expect(walk).not.toHaveAttribute('data-held', '');
    await page.clock.runFor(6600);
    await expect(step()).toHaveText('3 / 6 · Chat');
    // Any step the reader chooses ends the automatic play.
    await walk.locator('.walk-prev').click();
    await page.mouse.move(2, 2);
    await expect(walk.locator('.walk-play')).toHaveText('Lire');
    await page.clock.runFor(20000);
    await expect(step()).toHaveText('2 / 6 · Ticket');
    // Asked for, it plays to the end even under the pointer, then offers a replay.
    await walk.locator('.walk-play').click();
    await page.clock.runFor(6600 * 4);
    await expect(step()).toHaveText('6 / 6 · Livré');
    await page.clock.runFor(6600);
    await expect(walk.locator('.walk-play')).toHaveText('Revoir');
    await expect(walk).not.toHaveAttribute('data-playing', '');
    await walk.locator('.walk-play').click();
    await expect(step()).toHaveText('1 / 6 · Toi');
    await expect(walk.locator('.walk-play')).toHaveText('Pause');
  });

  test('A walkthrough below the fold waits until it is on screen', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 620 });
    await page.goto(host.url + 'fr/#demo');
    const first = page.locator('#demo [data-walk=fix]'),
      typo = find(page, 'typo');
    await expect(first).toHaveAttribute('data-playing', '');
    await expect(first).not.toHaveAttribute('data-held', '');
    await expect(typo).not.toHaveAttribute('data-playing', '');
    await typo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(typo).toHaveAttribute('data-playing', '');
    await expect(first).toHaveAttribute('data-held', '');
    // A screen too short to hold a whole walkthrough still starts it.
    await page.setViewportSize({ width: 700, height: 360 });
    await page.goto(host.url + 'fr/#questions');
    const question = find(page, 'question');
    await question.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await expect(question).toHaveAttribute('data-playing', '');
  });
});

test('Links published before the redo still open the right place', async ({ page }) => {
  for (const [hash, target] of [
    ['in-chat', '#demo [data-walk=here]'],
    ['solo', '#demo [data-walk=fix]'],
    ['protected', '#demo [data-walk=sensitive]'],
    ['express', '#demo [data-walk=typo]'],
    ['report-ticket', '#chat [data-walk=report]'],
    ['native-tools', '#start'],
    ['checkout', '#checkout .w-compare'],
    ['shared-contract', '#cross-project'],
  ]) {
    await page.goto(host.url + 'fr/#' + hash);
    await expect(page.locator(target)).toBeVisible();
  }
  // An anchor placed before a folded answer opens it.
  await page.goto(host.url + 'en/#joint-check');
  const answer = page.locator('#cross-project details[open]');
  await expect(answer).toHaveCount(1);
  await expect(answer).toContainText('RELAIS_PROJECTS');
  await expect(answer).toBeInViewport();
});

for (const width of [320, 390])
  test(`Every step of every walkthrough fits a ${width} px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    for (const lang of ['fr', 'en'])
      for (const [kind, [chapter, stations]] of Object.entries(walks)) {
        await page.goto(host.url + lang + '/#' + chapter);
        const walk = find(page, kind);
        await walk.scrollIntoViewIfNeeded();
        for (let i = 0; i < stations.length; i++) {
          const issue = await walk.evaluate((el) => {
            const root = document.documentElement;
            if (root.scrollWidth > root.clientWidth + 1) return 'page wider than the screen';
            const box = el.getBoundingClientRect();
            const wide = [
              ...el.querySelectorAll('.walk-steps > li.on *, .walk-nav *, .walk-track *'),
            ].find((node) => {
              const r = node.getBoundingClientRect();
              return r.width && (r.right > box.right + 1 || r.left < box.left - 1);
            });
            if (wide) return 'overflow: ' + wide.className + ' ' + wide.textContent.slice(0, 40);
            const dots = el.querySelector('.walk-dots');
            if (dots.scrollWidth > dots.clientWidth + 1) return 'step markers overlap the controls';
            // Each control keeps its label on one line.
            const tall = [...el.querySelectorAll('.walk-nav > button')].find(
              (b) => b.getBoundingClientRect().height > 44,
            );
            return tall ? 'wrapped control: ' + tall.className : '';
          });
          expect(issue, `${lang} ${kind} ${i + 1}`).toBe('');
          if (i < stations.length - 1) await walk.locator('.walk-next').click();
        }
      }
  });
