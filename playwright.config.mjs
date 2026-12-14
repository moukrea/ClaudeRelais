import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  workers: 1,
  reporter: 'line',
  timeout: 22000,
  use: {
    browserName: 'chromium',
    launchOptions: {
      executablePath:
        process.env.CHROME_BIN ||
        (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
    },
  },
});
