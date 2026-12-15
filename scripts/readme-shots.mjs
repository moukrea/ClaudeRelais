/** Rebuild the product mark and take every README shot from a fresh local demo.
 * No external URL, personal profile, deploy credentials or model are needed. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import config from '../playwright.config.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const edge = 60;
const viewport = { width: 1080, height: 700 };
const themes = ['light', 'dark'];
const tmp = mkdtempSync(join(tmpdir(), 'relais-shots-'));
const data = (path, type) => 'data:' + type + ';base64,' + readFileSync(path).toString('base64');

async function brand(browser) {
  const part = (name, colour) =>
    readFileSync('assets/' + name + '.svg', 'utf8')
      .replace(/^<svg[^>]*>\s*|\s*<\/svg>\s*$/g, '')
      .trim()
      .replaceAll('currentColor', colour);
  writeFileSync(
    'assets/icon.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <g transform="translate(3 3) scale(.94)">
    ${part('squircle', '#e0532d')}
    ${part('logo', '#fff')}
  </g>
</svg>
`,
  );
  const mark = data('assets/icon.svg', 'image/svg+xml');
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
  await page.setContent(`<style>body{margin:0}</style><img width="256" height="256" src="${mark}">`);
  await page.screenshot({ path: 'assets/icon-256.png', omitBackground: true });
  await page.close();

  const font = data(
    'node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2',
    'font/woff2',
  );
  const banner = await browser.newPage({ viewport: { width: 620, height: 100 }, deviceScaleFactor: 2 });
  for (const theme of themes) {
    await banner.setContent(`<!doctype html><meta charset="utf-8"><style>
    @font-face {font-family:Plex;src:url(${font});font-weight:600}
    body{margin:0} header{display:inline-flex;align-items:center;gap:26px;height:98px;
      font:600 60px Plex;letter-spacing:-.03em;color:${theme === 'dark' ? '#f2f2f0' : '#141414'}}
    img{margin-left:-3px}
    </style><header><img width="104" height="104" src="${mark}"><span>Claude Relais</span></header>`);
    await banner.evaluate(() => document.fonts.ready);
    await banner
      .locator('header')
      .screenshot({ path: `assets/header-${theme}.png`, omitBackground: true });
  }
  await banner.close();
}

async function frame(browser, png, path, theme) {
  // Presentation on a transparent page. The screenshot itself is unmodified.
  const page = await browser.newPage({
    viewport: { width: viewport.width + edge * 2, height: viewport.height + edge * 2 },
    deviceScaleFactor: 2,
  });
  const dark = theme === 'dark';
  await page.setContent(`<!doctype html><style>
    body{margin:${edge}px}
    figure{margin:0;position:relative;overflow:hidden;border-radius:14px;box-shadow:0 18px 48px rgb(0 0 0/${dark ? 0.55 : 0.28})}
    figure::after{content:'';position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px ${dark ? '#ffffff17' : '#00000024'}}
    img{display:block;width:100%}
  </style><figure><img src="data:image/png;base64,${png.toString('base64')}"></figure>`);
  await page.screenshot({ path, omitBackground: true });
  await page.close();
}

async function shoot(browser, lang) {
  const demo = spawn(
    process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais',
    ['demo', '--lang', lang],
    {
      env: { PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, LANG: 'C.UTF-8' },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 60000,
    },
  );
  const exit = once(demo, 'exit');
  try {
    let output = '';
    for await (const part of demo.stdout.iterator({ destroyOnReturn: false })) {
      output += part;
      if (output.includes('Ctrl+C')) break;
    }
    const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    const code = output.match(/\b[a-f0-9]{48}\b/)?.[0];
    assert.ok(url && code, 'Failed to start a local demo');
    const page = await browser.newPage({
      viewport,
      deviceScaleFactor: 2,
      locale: lang === 'fr' ? 'fr-FR' : 'en-US',
      reducedMotion: 'reduce',
    });
    await page.goto(url + '/#code=' + code);
    await expect(page.locator('button.row')).toHaveCount(7);
    await expect(page.locator('.identity')).toHaveText('camille');
    assert.equal(page.url(), url + '/');
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight),
        'Dashboard does not fit the frame',
      );
      const path = `assets/screenshot-${theme}${lang === 'fr' ? '-fr' : ''}.png`;
      await frame(browser, await page.screenshot(), path, theme);
    }
    {
      const suffix = lang === 'fr' ? '-fr' : '';
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: 'docs/screenshots/mobile' + suffix + '.png' });
      await page.setViewportSize({ width: 1080, height: 770 });
      await page.locator('[data-action=projects]').click();
      await page.locator('#space-trigger').click();
      await page
        .getByRole('listbox')
        .getByRole('option', { name: lang === 'fr' ? 'Atelier' : 'Studio' })
        .click();
      await expect(page.locator('.project')).toHaveCount(3);
      await page.mouse.move(0, 0);
      await page.setViewportSize({ width: 1080, height: 530 });
      await page.screenshot({ path: 'docs/screenshots/projects' + suffix + '.png', fullPage: true });
      await page.setViewportSize({ width: 1080, height: 900 });
      await page.locator('[data-action=metrics]').click();
      await expect(page.locator('.expressStats')).toBeVisible();
      await page.mouse.move(0, 0);
      await page.screenshot({ path: 'docs/screenshots/usage' + suffix + '.png', fullPage: true });
    }
    await page.close();
  } finally {
    demo.kill('SIGTERM');
    await exit;
  }
}
let browser;
try {
  browser = await chromium.launch(config.use.launchOptions);
  await brand(browser);
  await import('./build.mjs');
  for (const lang of ['en', 'fr']) await shoot(browser, lang);
  console.log('Brand assets and read-only dashboard screenshots updated from disposable demo data.');
} finally {
  await browser?.close();
  rmSync(tmp, { force: true, recursive: true });
}
