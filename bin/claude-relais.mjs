#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { existsSync } from 'node:fs';
process.umask(0o077);
const entry = new URL('../dist/app/cli.js', import.meta.url);
if (!existsSync(entry)) {
  console.error('Claude Relais doit être compilé. Depuis son dépôt, lancez npm ci.');
  process.exitCode = 1;
} else {
  try {
    await (await import(entry)).main(process.argv.slice(2));
  } catch (e) {
    console.error('Relais · ' + (process.env.RELAIS_DEBUG ? e.stack : e.message));
    process.exitCode = 1;
  }
}
