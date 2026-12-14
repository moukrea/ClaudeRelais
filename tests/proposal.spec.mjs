import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const path = process.env.RELAIS_TEST_PROPOSAL || 'docs/proposition.html';
const html = readFileSync(path, 'utf8');
const data = JSON.parse(readFileSync('docs/benchmarks/bench-v3.json', 'utf8'));
for (const [width, height, colorScheme] of [
  [1440, 960, 'light'],
  [390, 844, 'dark'],
  [320, 760, 'light'],
]) {
  test('Proposition isolée · ' + width, async ({ page }) => {
    const issues = [];
    page.on('pageerror', (err) => issues.push(err.message));
    page.on('request', (req) => issues.push(req.url()));
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.setContent(
      '<style>*{margin:0;border:0}iframe{display:block;width:100%;height:100%}</style><iframe sandbox="allow-scripts"></iframe>',
    );
    await page.locator('iframe').evaluate((frame, source) => (frame.srcdoc = source), html);
    const frame = page.frameLocator('iframe');
    await expect(frame.locator('#finding')).toContainText('84,76 %');
    await expect(frame.locator('#saving')).toHaveText('−9,97 %');
    const overflow = async () =>
      expect(await frame.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await overflow();
    if (process.env.RELAIS_SHOTS)
      await page.screenshot({ path: process.env.RELAIS_SHOTS + '/proposition-' + width + '.png' });
    const rows = data.results.map(({ arm, scenario, rep, usage: u }) => [
      arm,
      scenario,
      rep,
      u.input + u.output + u.read + u.write5 + u.write60,
      u.usd,
      u.seconds,
    ]);
    expect(await frame.locator('html').evaluate(() => JSON.parse(JSON.stringify(trials)))).toEqual(rows);
    for (const mode of ['direct', 'long', 'lot', 'deps', 'read', 'quick']) {
      await frame.locator('[data-mode="' + mode + '"]').click();
      await expect(frame.locator('#command')).toContainText('claude-relais');
      await overflow();
    }
    await frame.getByRole('button', { name: 'Coût', exact: true }).click();
    await expect(frame.locator('#finding')).toContainText('64,07 %');
    await frame.getByRole('button', { name: 'Durée', exact: true }).click();
    await expect(frame.locator('#finding')).toContainText('44,52 %');
    for (const item of ['limits', 'singular', 'routing']) {
      await frame.locator('#case').selectOption(item);
      await expect(frame.locator('#finding')).toContainText('3 paires');
      await overflow();
    }
    await frame.locator('#case').selectOption('all');
    if (process.env.RELAIS_SHOTS) {
      await frame.locator('#banc').evaluate((el) => el.scrollIntoView());
      await page.screenshot({ path: process.env.RELAIS_SHOTS + '/mesures-' + width + '.png' });
    }
    await frame.locator('#share').press('End');
    await frame.locator('#retry').press('Home');
    await expect(frame.locator('#saving')).toHaveText('−59,86 %');
    await frame.locator('#retry').press('End');
    await expect(frame.locator('#saving')).toHaveText('+40,14 %');
    await frame.locator('#share').press('Home');
    await expect(frame.locator('#saving')).toHaveText('0,00 %');
    await frame.locator('details').evaluateAll((elements) => elements.forEach((el) => (el.open = true)));
    await overflow();
    expect(issues).toEqual([]);
  });
}
