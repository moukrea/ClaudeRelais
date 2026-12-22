import { pick } from './pick.mjs';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync('docs/benchmarks/bench-v3.json', 'utf8'));
for (const lang of process.env.RELAIS_TEST_PROPOSAL ? ['fr'] : ['en', 'fr']) {
  const en = lang === 'en',
    l = (fr, english) => (en ? english : fr);
  const path = process.env.RELAIS_TEST_PROPOSAL || l('docs/proposal.fr.html', 'docs/proposal.html');
  const html = readFileSync(path, 'utf8');
  for (const [width, height, colorScheme] of [
    [1440, 960, 'light'],
    [390, 844, 'dark'],
    [320, 760, 'light'],
  ]) {
    test('Isolated proposal · ' + lang + ' · ' + width, async ({ page }) => {
      const issues = [];
      page.on('pageerror', (err) => issues.push(err.message));
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      // Give the parent frame a site before navigating its isolated child.
      // Some Chromium builds crash on a sandboxed srcdoc under about:blank.
      const shell = 'https://guide.test/preview';
      await page.route(shell, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<style>*{margin:0;border:0}iframe{display:block;width:100%;height:100%}</style><iframe sandbox="allow-scripts"></iframe>',
        }),
      );
      await page.goto(shell);
      page.on('request', (req) => issues.push(req.url()));
      await page.route('**/*', (route) => route.abort());
      await page.locator('iframe').evaluate((frame, source) => (frame.srcdoc = source), html);
      const frame = page.frameLocator('iframe');
      if (!process.env.RELAIS_TEST_PROPOSAL) {
        await expect(frame.locator('[data-mode=here]')).toHaveAttribute('aria-pressed', 'true');
        await expect(frame.locator('#top > b')).toHaveText('Claude Relais');
        await expect(frame.locator('nav a[href="#results"]')).toHaveText(l('Archives', 'Archive'));
        await expect(frame.locator('.figures + .caption a')).toHaveAttribute(
          'href',
          lang + '/#measured-cost',
        );
        await expect(frame.locator('.figures')).toContainText('Relais 0.18.3');
        await expect(frame.locator('.figures')).toContainText(l('10,28 $', '$10.28'));
        await expect(frame.locator('.figures')).toContainText(l('7,78 $', '$7.78'));
      }
      await expect(frame.locator('#finding')).toContainText(l('84,76 %', '84.76%'));
      await expect(frame.locator('#saving')).toHaveText(l('−9,97 %', '−9.97%'));
      const overflow = async () =>
        expect(await frame.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await overflow();
      if (process.env.RELAIS_SHOTS)
        await page.screenshot({
          path: process.env.RELAIS_SHOTS + '/proposal-' + lang + '-' + width + '.png',
        });
      const rows = data.results.map(({ arm, scenario, rep, usage: u }) => [
        arm,
        scenario,
        rep,
        u.input + u.output + u.read + u.write5 + u.write60,
        u.usd,
        u.seconds,
      ]);
      expect(await frame.locator('html').evaluate(() => JSON.parse(JSON.stringify(trials)))).toEqual(
        rows,
      );
      for (const mode of [
        'direct',
        ...(process.env.RELAIS_TEST_PROPOSAL ? [] : ['here']),
        'long',
        'lot',
        'deps',
        'read',
        'quick',
      ]) {
        await frame.locator('[data-mode="' + mode + '"]').click();
        await expect(frame.locator('#command')).toContainText('claude-relais');
        await overflow();
      }
      await frame.getByRole('button', { name: l('Coût', 'Cost'), exact: true }).click();
      await expect(frame.locator('#finding')).toContainText(l('64,07 %', '64.07%'));
      await frame.getByRole('button', { name: l('Durée', 'Time'), exact: true }).click();
      await expect(frame.locator('#finding')).toContainText(l('44,52 %', '44.52%'));
      for (const item of ['limits', 'singular', 'routing']) {
        if (process.env.RELAIS_TEST_PROPOSAL) await frame.locator('#case').selectOption(item);
        else
          await pick(
            frame,
            'case',
            await frame.locator('#case option[value=' + item + ']').textContent(),
          );
        await expect(frame.locator('#finding')).toContainText(l('3 paires', '3 pairs'));
        await overflow();
      }
      if (process.env.RELAIS_TEST_PROPOSAL) await frame.locator('#case').selectOption('all');
      else await pick(frame, 'case', l('Tous les cas', 'All cases'));
      if (process.env.RELAIS_SHOTS) {
        await frame
          .locator(process.env.RELAIS_TEST_PROPOSAL ? '#banc' : '#results')
          .evaluate((el) => el.scrollIntoView());
        await page.screenshot({
          path: process.env.RELAIS_SHOTS + '/results-' + lang + '-' + width + '.png',
        });
      }
      await frame.locator('#share').press('End');
      await frame.locator('#retry').press('Home');
      await expect(frame.locator('#saving')).toHaveText(l('−59,86 %', '−59.86%'));
      await frame.locator('#retry').press('End');
      await expect(frame.locator('#saving')).toHaveText(l('+40,14 %', '+40.14%'));
      await frame.locator('#share').press('Home');
      await expect(frame.locator('#saving')).toHaveText(l('0,00 %', '0.00%'));
      await frame
        .locator('details')
        .evaluateAll((elements) => elements.forEach((el) => (el.open = true)));
      await overflow();
      expect(issues).toEqual([]);
    });
  }
}
