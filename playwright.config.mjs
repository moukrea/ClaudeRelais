import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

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
    browserName: 'chromium',
    launchOptions: {
      executablePath: process.env.CHROME_BIN || systemChromium,
    },
  },
});
