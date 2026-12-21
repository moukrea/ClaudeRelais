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

test('A later dialog wins over the previous prompt, even on a retry or exit', async () => {
  const term = new Terminal({ name: 'guard', cwd: '.', sockets: '.', limit: 100 });
  const prompt = [rule, '❯ ', rule].join('\n');
  const dialog = [prompt, 'Do you want to proceed?', '❯ 1. Yes', '  2. No', 'Enter to confirm'].join(
    '\n',
  );
  assert.equal(waiting(dialog), 'dialog');
  assert.equal(
    waiting([prompt, 'Trust this folder?', 'Enter to confirm · esc to cancel'].join('\n')),
    'dialog',
  );
  const writes = [];
  term.tmux = (...args) => {
    writes.push(args.at(-1));
    return { status: 0 };
  };
  term.alive = () => true;
  term.screen = () => dialog;
  for (const key of ['Enter', 'C-j', 'yes', '/exit']) assert.throws(() => term.type(key), /person/);
  await assert.rejects(term.close(), /person/);
  await assert.rejects(term.idle(), /person/);
  assert.deepEqual(writes, []);
  term.screen = () => (writes.length ? dialog : prompt);
  term.shows = async () => {};
  await assert.rejects(term.say('Do the next step.'), /person/);
  assert.deepEqual(writes, ['Do the next step.']);
});

test('A blank pane or an unknown screen receives no keys', () => {
  const term = new Terminal({ name: 'guard', cwd: '.', sockets: '.' });
  term.tmux = () => assert.fail('unexpected write');
  for (const screen of ['', 'Loading…', 'Select a language', '❯ 1. Accept']) {
    term.screen = () => screen;
    assert.throws(() => term.type('Enter'), /person/);
  }
});
