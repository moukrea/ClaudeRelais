import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Terminal, cleanEnv, literal } from '../lib/terminal.mjs';

const tmux = spawnSync('tmux', ['-V']).status === 0;

test(
  'A part of a message that ends in a semicolon reaches the session whole',
  { skip: !tmux },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'bench-terminal-test-'));
    const term = new Terminal({ name: 'typed', cwd: dir, env: cleanEnv(), sockets: dir });
    t.after(() => {
      term.stop();
      rmSync(dir, { recursive: true, force: true });
    });
    term.start('cat');
    for (const part of ['already renewed twice;', ' then\\;', ' done'])
      term.tmux('send-keys', '-t', '=typed:', '-l', '--', literal(part));
    await delay(300);
    assert.match(term.screen(), /already renewed twice; then\\; done/);
  },
);
