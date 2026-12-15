// Gather notices from the exact Cargo.lock resolution. Deduplicate identical
// notices, retain attribution and never include a developer's registry path.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
const target = process.argv[2];
if (target !== 'x86_64-unknown-linux-musl') throw Error('Expected the Linux release target.');
const cargo = JSON.parse(
  execFileSync(
    'cargo',
    ['metadata', '--format-version=1', '--locked', '--offline', '--filter-platform', target],
    { encoding: 'utf8', maxBuffer: 24_000_000 },
  ),
);
const sysroot = execFileSync(process.env.RUSTC || 'rustc', ['--print', 'sysroot'], {
  encoding: 'utf8',
}).trim();
const notices = new Map();
function add(label, path) {
  const text = readFileSync(path, 'utf8').trim();
  if (!text || text.includes('\0')) throw Error('Missing notice for ' + label);
  if (!notices.has(text)) notices.set(text, []);
  notices.get(text).push(label);
}
for (const name of ['sans', 'mono']) add('IBM Plex ' + name, 'docs/licenses/ibm-plex-' + name + '.txt');
add('musl libc', process.env.MUSL_COPYRIGHT || '/usr/share/doc/musl/copyright');
add('Rust standard library · upstream HTML', join(sysroot, 'share/doc/rust/COPYRIGHT-library.html'));
for (const item of cargo.packages) {
  if (cargo.workspace_members.includes(item.id)) continue;
  const root = dirname(item.manifest_path);
  const files = readdirSync(root, { withFileTypes: true })
    .filter(
      (f) =>
        f.isFile() && /^(?:licen[sc]es?|notice|copyright|unlicense|copying)(?:[.\-_]|$)/i.test(f.name),
    )
    .map((f) => f.name)
    .sort();
  if (item.name === 'aws-lc-sys') files.push('aws-lc/LICENSE');
  if (!files.length) throw Error('Check the license for ' + item.name);
  for (const name of files)
    add(`${item.name} ${item.version} · ${name} · ${item.license}`, join(root, name));
}
console.log('Claude Relais · Third-party notices for ' + target);
console.log('Includes build dependencies and alternate license options from the locked distribution.');
for (const [text, labels] of notices)
  console.log('\n' + '='.repeat(72) + '\n' + labels.join('\n') + '\n\n' + text);
