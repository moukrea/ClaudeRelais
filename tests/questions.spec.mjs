import { test, expect } from '@playwright/test';
import { desk, until } from './fixtures/native.mjs';

test.use({ locale: 'fr-FR', colorScheme: 'dark' });
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(7500);
});

async function withWindow(page, exercise) {
  const done = [];
  try {
    const fixture = desk({
      after(cb) {
        done.unshift(cb);
      },
    });
    const { attach, launch, opened, env, running } = fixture;
    env.RELAIS_LANG = 'system';
    const monitor = await attach();
    const { id } = launch();
    await until(
      () => opened().length && monitor.line.includes('Which value?') && !running(id),
      'question window',
    );
    const address = new URL(opened()[0]);
    const leaks = [];
    page.on('pageerror', (e) => leaks.push(e.message));
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.origin !== address.origin || url.search || url.hash) leaks.push(url.pathname);
    });
    await page.goto(address.href);
    await expect(page.locator('#question')).toHaveText('Which value?');
    expect(page.url()).toEqual(address.origin + '/');
    await exercise({ ...fixture, id, address });
    expect(leaks).toEqual([]);
  } finally {
    await page.close();
    for (const cleanup of done) await cleanup();
  }
}

test('A single-use window lets the user choose by keyboard and resumes only the suspended work', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await withWindow(page, async ({ id, address, get, running, opened }) => {
    const button = page.getByRole('button', { name: 'Répondre et reprendre' });
    await expect(button).toBeDisabled();
    await expect(page.locator('input[name=answer]:checked')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const replay = await context.newPage();
    await replay.goto(address.href);
    await expect(replay.locator('h2')).toHaveText('Fenêtre déconnectée');
    await expect(replay.locator('#question')).toHaveCount(0);
    await replay.close();
    const choice = page.locator('input[name=answer]').first();
    await choice.focus();
    await page.keyboard.press('Space');
    await expect(button).toBeEnabled();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('h2')).toHaveText('Tout est à jour');
    await until(() => !running(id) && get(id).state === 'approval', 'resumed agent');
    expect(get(id).lastAnswer).toBe('Choice forty-two');
    expect(get(id).afterReply.runs).toBe(1);
    expect(get(id).point.kind).toBe('delivery');
    expect(opened()).toHaveLength(1);
  });
});

test('A live second question preserves draft, focus and explicit choices in each ticket', async ({
  page,
}) => {
  await withWindow(page, async ({ id, cli, opened, get, running }) => {
    const custom = page.locator('#custom');
    await page.getByText('Écrire une autre réponse', { exact: true }).click();
    await expect(custom).toBeFocused();
    const text = 'Choice forty-two, even when the previous value was 0.';
    await custom.fill(text);
    await custom.evaluate((el) => el.setSelectionRange(6, 12));
    const other = cli(
      'ticket',
      'Another change',
      '--criteria',
      'Return 42 elsewhere',
      '--scope',
      'other.cjs',
      '--start',
      '--background',
    );
    await expect(page.locator('[data-q]')).toHaveCount(2);
    await expect(custom).toBeFocused();
    expect(await custom.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([6, 12]);
    await page.getByText('Another change').click();
    await expect(custom).toBeHidden();
    await expect(page.locator('#answerForm .primary')).toBeDisabled();
    await page.getByText('Zero', { exact: true }).click();
    await page.getByText('Expected result').click();
    await expect(custom).toHaveValue(text);
    await page.locator('[data-action=settings]').click();
    await page.locator('label:has([name=lang][value=en])').click();
    await page.locator('label:has([name=theme][value=light])').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(custom).toHaveValue(text);
    await page.getByRole('button', { name: 'Reply and resume' }).click();
    await expect(page.locator('[data-q]')).toHaveCount(1);
    await expect(page.locator('[name=answer][value="1"]')).toBeChecked();
    await until(() => !running(id) && get(id).state === 'approval', 'free-form answer');
    expect(get(id).lastAnswer).toBe(text);
    expect(get(other.id).state).toBe('waiting');
    expect(opened()).toHaveLength(1);
  });
});
