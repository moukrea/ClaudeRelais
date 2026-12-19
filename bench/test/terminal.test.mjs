import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Terminal, cleanEnv, literal, waiting } from '../lib/terminal.mjs';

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

const rule = '─'.repeat(60);

test('A reply that asks a question is not taken for a dialog', () => {
  const screen = [
    '● Commit a1681b7 is now on the integration branch. Do you want me',
    '  to start a small fix for them?',
    '✻ Worked for 5s',
    `${rule} General ─`,
    '❯ ',
    rule,
    '  ⏵⏵ bypass permissions on',
  ].join('\n');
  assert.equal(waiting(screen), 'prompt');
});

test('A trust dialog is left to a person, though it marks its choice like a prompt', () => {
  const screen = [
    rule,
    ' Trust this folder?',
    ' /home/someone/project',
    ' Files here can run code without asking. Learn more',
    ' ❯ No, exit',
    '   Yes, I trust this folder',
    ' enter to confirm · esc to cancel',
  ].join('\n');
  assert.equal(waiting(screen), 'dialog');
  assert.equal(waiting('Starting…'), undefined);
});
