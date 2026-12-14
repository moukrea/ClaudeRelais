import { cpSync, copyFileSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
for (const path of ['dist', 'build/web']) rmSync(path, { recursive: true, force: true });
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc'], { stdio: 'inherit' });
mkdirSync('build/web', { recursive: true });
cpSync('public', 'build/web', { recursive: true });
copyFileSync('dist/core/types.js', 'build/web/types.js');
cpSync('dist/web', 'build/web', { recursive: true });
mkdirSync('build/web/fonts', { recursive: true });
for (const [family, name] of [
  ['inter', 'Inter'],
  ['jetbrains-mono', 'Mono'],
]) {
  copyFileSync(
    'node_modules/@fontsource-variable/' + family + '/files/' + family + '-latin-wght-normal.woff2',
    'build/web/fonts/' + name + '.woff2',
  );
}
writeFileSync(
  'build/web/app.js',
  readFileSync('build/web/app.js', 'utf8').replace('../core/types.js', './types.js'),
);
