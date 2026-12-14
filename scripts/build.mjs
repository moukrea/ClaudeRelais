import {
  cpSync,
  copyFileSync,
  mkdirSync,
  rmSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdtempSync,
  renameSync,
  existsSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const stage = mkdtempSync('.relais-build-');
const dist = join(stage, 'dist'),
  web = join(stage, 'web');
try {
  // The installed CLI may still be in use. Keep the last complete build until
  // both TypeScript and the dashboard assets have been prepared successfully.
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--outDir', dist], {
    stdio: 'inherit',
  });
  cpSync('public', web, { recursive: true });
  for (const file of ['icon.svg', 'logo.svg', 'squircle.svg', 'icon-256.png'])
    copyFileSync(join('assets', file), join(web, file));
  copyFileSync(join(dist, 'core/types.js'), join(web, 'types.js'));
  cpSync(join(dist, 'web'), web, { recursive: true });
  mkdirSync(join(web, 'fonts'), { recursive: true });
  for (const family of ['sans', 'mono']) {
    const name = 'ibm-plex-' + family;
    for (const weight of family === 'sans' ? [400, 500, 600, 700] : [400, 500])
      copyFileSync(
        join('node_modules/@fontsource', name, 'files', `${name}-latin-${weight}-normal.woff2`),
        join(web, 'fonts', `${family}-${weight}.woff2`),
      );
  }
  for (const file of readdirSync(web).filter((name) => name.endsWith('.js'))) {
    const path = join(web, file);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('../core/types.js', './types.js'));
  }
  mkdirSync('build', { recursive: true });
  const moved = [];
  try {
    for (const [source, target] of [
      [web, 'build/web'],
      [dist, 'dist'],
    ]) {
      const old = join(stage, target + '-previous');
      if (existsSync(target)) {
        mkdirSync(join(stage, 'build'), { recursive: true });
        renameSync(target, old);
        moved.push([old, target]);
      }
      renameSync(source, target);
      moved.push([target, source]);
    }
  } catch (error) {
    for (const [source, target] of moved.reverse()) renameSync(source, target);
    throw error;
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
