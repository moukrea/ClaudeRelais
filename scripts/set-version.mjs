// Write one version in every file that carries it. The release workflow runs
// this on its checkout before packaging: the repository keeps a development
// version, and the published one comes from the commits (next-version.sh).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Usage: node scripts/set-version.mjs X.Y.Z');
function edit(file, pattern, expected) {
  const before = readFileSync(file, 'utf8');
  let count = 0;
  // The pattern captures what stands before the version and what follows it.
  const after = before.replace(pattern, (_, head, tail) => (count++, head + version + tail));
  if (count !== expected)
    throw Error(`Expected ${expected} version field(s) in ${file}, found ${count}`);
  writeFileSync(file, after);
}
edit('Cargo.toml', /(\[workspace\.package\]\nversion = ")[^"]*(")/, 1);
edit('Cargo.lock', /(\nname = "claude-relais(?:-app)?"\nversion = ")[^"]*(")/g, 2);
edit('install.sh', /(\nversion=)[^\n]*(\n)/, 1);
for (const file of ['package.json', 'package-lock.json']) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  data.version = version;
  if (data.packages?.['']) data.packages[''].version = version;
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}
console.log('Claude Relais ' + version);
