import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const browserName = process.env.RELAIS_UI_BROWSER || 'chromium';
const systemChromium = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find(existsSync);
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  workers: 1,
  reporter: 'line',
  timeout: 22000,
  use: {
    browserName,
    launchOptions: {
      executablePath: browserName === 'chromium' ? process.env.CHROME_BIN || systemChromium : undefined,
    },
  },
});
