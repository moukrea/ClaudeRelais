#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { existsSync } from 'node:fs';
process.umask(0o077);
const entry = new URL('../dist/app/cli.js', import.meta.url);
if (!existsSync(entry)) {
  const env = process.env;
  const fr = /^fr(?:$|[-_.@])/i.test(env.RELAIS_LANG || env.LC_ALL || env.LC_MESSAGES || env.LANG || '');
  console.error(
    fr
      ? 'Claude Relais doit être compilé. Depuis son dépôt, lancez npm ci.'
      : 'Build Claude Relais by running npm ci in its repository.',
  );
  process.exitCode = 1;
} else {
  try {
    await (await import(entry)).main(process.argv.slice(2));
  } catch (e) {
    const { serviceMessage } = await import('../dist/local/i18n.js');
    console.error(
      'Relais · ' + (process.env.RELAIS_DEBUG ? e.stack : serviceMessage(e.message ?? String(e))),
    );
    process.exitCode = 1;
  }
}
