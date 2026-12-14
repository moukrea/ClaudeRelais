import {
  cpSync,
  copyFileSync,
  mkdirSync,
  rmSync,
  readFileSync,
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
  copyFileSync(join(dist, 'core/types.js'), join(web, 'types.js'));
  cpSync(join(dist, 'web'), web, { recursive: true });
  mkdirSync(join(web, 'fonts'), { recursive: true });
  for (const [family, name] of [
    ['inter', 'Inter'],
    ['jetbrains-mono', 'Mono'],
  ]) {
    copyFileSync(
      'node_modules/@fontsource-variable/' + family + '/files/' + family + '-latin-wght-normal.woff2',
      join(web, 'fonts', name + '.woff2'),
    );
  }
  writeFileSync(
    join(web, 'app.js'),
    readFileSync(join(web, 'app.js'), 'utf8').replace('../core/types.js', './types.js'),
  );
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
