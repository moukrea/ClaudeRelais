import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Peer } from '../core/types.js';
import { ensure, slug } from '../core/foundation.js';
import { dir, projectPath, root } from './config.js';
import { at, git, repo, secretFile } from './git.js';
import { ui } from './i18n.js';

export function available(peer: Peer) {
  const path = projectPath(slug(peer.project));
  ensure(
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(peer.sha) &&
      repo(path) === path &&
      at(path, peer.sha) === peer.sha,
    409,
    ui('Missing local dependency commit'),
  );
  return path;
}

// Export plain blobs, without checking out a branch or running checkout
// filters. No Git metadata, symlinks, submodules, ignored files or local edits.
// Batches bound memory use even for large repositories.
function exportTree(peer: Peer, folder: string) {
  const cwd = available(peer);
  const items = git(cwd, ['--no-replace-objects', 'ls-tree', '-rzl', peer.sha], false, 32 * 1024 * 1024)
    .split('\0')
    .flatMap((entry) => {
      const match = /^100(644|755) blob ([a-f0-9]{40,64})\s+(\d+)\t(.+)$/.exec(entry);
      if (!match) return [];
      const [, mode, hash, size, path] = match;
      if (!path || secretFile(path)) return [];
      ensure(
        !/[\ufffd\x00-\x1f]/.test(path) &&
          !path.split('/').some((s) => !s || ['..', '.', '.git'].includes(s.toLowerCase())),
        409,
        ui('Unsupported dependency path'),
      );
      return [{ path, mode, hash, size: Number(size) }];
    });
  ensure(
    items.length &&
      items.length <= 120000 &&
      items.reduce((sum, f) => sum + f.size, 0) <= 512 * 1024 * 1024,
    409,
    ui('Dependency snapshot missing or too large'),
  );
  let offset = 0;
  while (offset < items.length) {
    const from = offset;
    let bytes = 0;
    while (offset < items.length && offset - from < 1024 && bytes < 8 * 1024 * 1024)
      bytes += items[offset++]!.size;
    const batch = items.slice(from, offset);
    ensure(bytes <= 72 * 1024 * 1024, 409, ui('Dependency blob too large'));
    const output = spawnSync('git', ['--no-replace-objects', 'cat-file', '--batch'], {
      cwd,
      env: {
        PATH: process.env.PATH,
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
        GIT_NO_LAZY_FETCH: '1',
      },
      input: batch.map((f) => f.hash + '\n').join(''),
      timeout: 60000,
      maxBuffer: bytes + 256 * 1024,
    });
    ensure(output.status === 0 && output.stdout, 409, ui('Cannot read dependency snapshot'));
    let cursor = 0;
    for (const file of batch) {
      const line = output.stdout.indexOf(10, cursor);
      ensure(
        line > cursor &&
          output.stdout.toString('utf8', cursor, line) === file.hash + ' blob ' + file.size &&
          output.stdout[line + file.size + 1] === 10,
        409,
        ui('Invalid dependency snapshot'),
      );
      const path = join(folder, file.path);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, output.stdout.subarray(line + 1, line + 1 + file.size), {
        flag: 'wx',
        mode: file.mode === '755' ? 0o500 : 0o400,
      });
      cursor = line + 2 + file.size;
    }
  }
}

// Require the regression to consume an environment variable, not just
// mention its name. The configured test still defines the actual assertion.
export const hasJointCheck = (command: string) =>
  /(?:\$\{?|(?:process\.env|os\.environ|ENV|env)(?:\.|\[['"])|(?:getenv|env::var|System\.getenv)\(['"])RELAIS_PROJECTS\b/.test(
    command,
  );
export async function snapshots<T>(peers: Peer[], check: (path: string) => Promise<T>) {
  const folder = mkdtempSync(join(dir(join(root(), 'verify')), 'joint-'));
  try {
    for (const peer of peers) exportTree(peer, join(folder, slug(peer.project)));
    return await check(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
