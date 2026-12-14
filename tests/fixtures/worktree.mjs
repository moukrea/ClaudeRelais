import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Git registers the worktree before it finishes checking out the files.
// Wait for the synthetic implementer's actual edit, not just registration.
export async function waitForEdit(git, id) {
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    const tree = git('worktree', 'list', '--porcelain')
      .split('\n')
      .find((l) => l.startsWith('worktree ') && l.endsWith(id));
    if (tree) {
      try {
        if (readFileSync(join(tree.slice(9), 'answer.cjs'), 'utf8') === 'module.exports = 41\n') return;
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    await delay(50);
  }
  throw new Error('The partial edit never appeared for ' + id);
}
