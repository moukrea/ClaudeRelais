import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { bin } from './fixtures/native.mjs';

test(
  'Install a verified native release, migrate the old link and keep the permission decision on update',
  { skip: process.platform !== 'linux' || process.arch !== 'x64' },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), 'relais-install-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const home = join(root, 'new account');
    const dir = join(home, '.local', 'bin'),
      entry = join(dir, 'claude-relais');
    const state = join(home, 'local data'),
      file = join(state, 'machine.json');
    const project = join(root, 'ClaudeRelais'),
      files = join(root, 'assets');
    for (const path of [dir, project, files]) mkdirSync(path, { recursive: true });
    copyFileSync('install.sh', join(project, 'install.sh'));
    const name = 'claude-relais-linux-x86_64';
    const hash = createHash('sha256').update(readFileSync(bin)).digest('hex');
    copyFileSync(bin, join(files, name));
    const notices = ['LICENSE', 'THIRD_PARTY_NOTICES.txt'];
    const checksum = () => {
      let sums = hash + '  ' + name + '\n';
      for (const notice of notices) {
        writeFileSync(join(files, notice), notice);
        sums += createHash('sha256').update(notice).digest('hex') + '  ' + notice + '\n';
      }
      writeFileSync(join(files, 'SHA256SUMS'), sums);
    };
    checksum();
    const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
    const env = { PATH: '/usr/bin:/bin', HOME: home, RELAIS_HOME: state, RELAIS_LANG: 'en' };
    const setup = (...args) => spawnSync('./install.sh', args, { cwd: project, env, encoding: 'utf8' });
    const install = (...args) => {
      const p = setup('--release-dir', files, ...args);
      assert.equal(p.status, 0, p.stderr);
      assert.match(p.stdout, /Claude Relais installed/);
      assert.equal(
        execFileSync(entry, ['--version'], { env, encoding: 'utf8' }).trim(),
        'claude-relais ' + version,
      );
    };
    writeFileSync(entry, 'other');
    assert.match(setup('--release-dir', files).stderr, /already in use/);
    assert.equal(readFileSync(entry, 'utf8'), 'other');
    rmSync(entry);
    symlinkSync(join(project, 'bin', 'claude-relais.mjs'), entry);
    install('--standard');
    assert.equal(readFileSync(entry).subarray(1, 4).toString(), 'ELF');
    assert.equal(JSON.parse(readFileSync(file)).dedicated, false);
    execFileSync(entry, ['setup', '--dedicated', '--accept'], { env, stdio: 'pipe' });
    const consent = readFileSync(file, 'utf8');
    assert.equal(JSON.parse(consent).dedicated, true);
    install();
    const before = realpathSync(entry);
    const versionDir = join(dir, '.claude-relais', hash);
    for (const notice of notices) assert.equal(readFileSync(join(versionDir, notice), 'utf8'), notice);
    writeFileSync(join(files, notices[1]), 'Edited notices');
    assert.match(setup('--release-dir', files).stderr, /Checksum mismatch/);
    assert.equal(realpathSync(entry), before);
    assert.equal(readFileSync(join(versionDir, notices[1]), 'utf8'), notices[1]);
    assert.equal(readFileSync(file, 'utf8'), consent);
    writeFileSync(join(files, 'SHA256SUMS'), '0'.repeat(64) + '  ' + name + '\n');
    assert.match(setup('--release-dir', files).stderr, /Checksum mismatch/);
    assert.equal(realpathSync(entry), before);
    assert.equal(readFileSync(file, 'utf8'), consent);
    assert.equal(setup('--uninstall').status, 0);
    assert.equal(existsSync(entry), false);
    assert.equal(existsSync(versionDir), false);
    assert.equal(readFileSync(file, 'utf8'), consent);
  },
);
