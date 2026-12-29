import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { cases, plan } from '../lib/cases.mjs';
import { Terminal, cleanEnv, literal, turn, waiting } from '../lib/terminal.mjs';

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

test('The window grows for the one message that does not fit in it', { skip: !tmux }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-terminal-test-'));
  const term = new Terminal({ name: 'tall', cwd: dir, env: cleanEnv(), sockets: dir });
  t.after(() => {
    term.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  term.start('cat');
  const rows = () =>
    Number(term.tmux('display-message', '-p', '-t', '=tall:', '#{window_height}').stdout);
  const steps = (name) => plan(name).flatMap(([, list]) => list);
  const tall = ['orchestration', 'backlog', 'heavy'];
  for (const step of cases.filter((name) => !tall.includes(name)).flatMap(steps)) term.fit(step.request);
  assert.equal(rows(), 50);
  term.fit(steps('orchestration')[0].request);
  assert.ok(rows() > 70, String(rows()));
});

test('A page that a session opens never reaches the browser of whoever runs the bench', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-terminal-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const own = join(dir, 'own');
  mkdirSync(own);
  const pages = join(dir, 'pages');
  const { PATH } = process.env;
  t.after(() => (process.env.PATH = PATH));
  process.env.PATH = `${own}:${PATH}`;
  for (const name of ['open', 'xdg-open']) {
    writeFileSync(join(own, name), `#!/bin/sh\necho "$1" >> '${pages}'\n`, { mode: 0o700 });
    assert.equal(spawnSync(name, ['https://example.invalid/'], { env: cleanEnv() }).status, 0);
  }
  assert.ok(!existsSync(pages));
});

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
  const term = new Terminal({ name: 'guard', cwd: '.', sockets: '.', limit: 100, steady: 0 });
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

test('What looks like a dialog for a moment stops nothing', async () => {
  const term = new Terminal({ name: 'busy', cwd: '.', sockets: '.', steady: 60 });
  const prompt = [rule, '❯ ', rule].join('\n');
  let screen = '❯ The end of a tall message';
  term.screen = () => screen;
  assert.equal(term.asks(), false);
  screen = prompt;
  assert.equal(term.asks(), false);
  screen = '❯ 1. Yes\nEnter to confirm';
  assert.equal(term.asks(), false);
  await delay(80);
  assert.equal(term.asks(), true);
});

test('A command that Claude Code refuses by itself needs no person', async () => {
  const term = new Terminal({ name: 'alone', cwd: '.', sockets: '.', steady: 0 });
  const ask = [rule, ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', ' esc to cancel'];
  const notice = ' ⚠ Claude Code will automatically block this request in 1:51, to avoid holding';
  let screen = [...ask.slice(0, 1), notice, ...ask.slice(1)].join('\n');
  term.screen = () => screen;
  assert.equal(waiting(screen), 'dialog');
  assert.equal(term.asks(), false);
  // Without that notice it is a person's to answer.
  screen = ask.join('\n');
  assert.equal(term.asks(), true);
});

test('A request that failed for good stops the pass instead of waiting for hours', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relais-bench-'));
  const file = join(dir, 'session.jsonl');
  const row = (type, message, more) =>
    JSON.stringify({ type, timestamp: new Date(), message, ...more }) + '\n';
  const lost = { stop_reason: 'stop_sequence', content: [{ type: 'text', text: 'API Error' }] };
  writeFileSync(
    file,
    row('user', { content: 'Do it.' }) + row('assistant', lost, { isApiErrorMessage: true }),
  );
  const term = new Terminal({ name: 'lost', cwd: '.', sockets: '.', quiet: 0, limit: 3000 });
  term.tmux = () => ({ status: 0 });
  term.screen = () => [rule, '❯ ', rule].join('\n');
  term.transcript = () => file;
  try {
    // Claude Code runs no Stop hook then: the session looks busy for ever.
    await assert.rejects(
      term.idle(() => true),
      /request failed/,
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('A blank pane or an unknown screen receives no keys', () => {
  const term = new Terminal({ name: 'guard', cwd: '.', sockets: '.' });
  term.tmux = () => assert.fail('unexpected write');
  for (const screen of ['', 'Loading…', 'Select a language', '❯ 1. Accept']) {
    term.screen = () => screen;
    assert.throws(() => term.type('Enter'), /person/);
  }
});

test('Only close can submit the exact /exit command under its own completion menu', async () => {
  const term = new Terminal({ name: 'reader', cwd: '.', sockets: '.' });
  const input = [rule, '❯\u00a0/exit', rule];
  const menu = ['  ❯ /exit       Exit the CLI', '    /context    Show what fills the context'];
  const screen = [...input, ...menu].join('\n');
  const writes = [];
  term.tmux = (...args) => {
    writes.push(args.at(-1));
    return { status: 0 };
  };
  term.alive = () => !writes.includes('Enter');
  term.screen = () => screen;
  assert.equal(waiting(screen), 'dialog');
  assert.throws(() => term.type('Enter'), /person/);
  await term.close();
  assert.deepEqual(writes, ['Enter']);
  writes.length = 0;
  term.screen = () => (writes.length ? screen : [rule, '❯', rule].join('\n'));
  await term.close();
  assert.deepEqual(writes, ['/exit', 'Enter']);
  writes.length = 0;
  term.screen = () => (writes.length ? input : [...input, rule, '❯', rule]).join('\n');
  await term.close();
  assert.deepEqual(writes, ['/exit', 'Enter']);

  for (const other of [
    [...input, '  ❯ /context    Show context'],
    [rule, '❯ /ex', rule, ...menu],
    [rule, '❯ /exit', 'Trust this folder?', ...menu],
    [...input, ...menu, '❯ 1. Yes'],
    [...input, ...menu, 'Enter to confirm · esc to cancel'],
  ]) {
    writes.length = 0;
    term.screen = () => other.join('\n');
    await assert.rejects(term.close(), /person/);
    assert.deepEqual(writes, []);
  }
});

test('A reply Claude Code suggests in the prompt is not taken for a choice', () => {
  // The client puts a no-break space after the marker of its prompt.
  for (const said of ['yes, fix both bugs', 'No, leave them', '1. the first one']) {
    const screen = [rule, '❯\u00a0' + said, rule, '  ⏵⏵ bypass permissions on'];
    assert.equal(waiting(screen.join('\n')), 'prompt');
    assert.equal(waiting([...screen, 'Enter to confirm'].join('\n')), 'dialog');
  }
});

test('An isolated choice after a rule never establishes a conversation prompt', () => {
  for (const lines of [
    [rule, '❯ 1. Yes', rule],
    [rule, '❯ Allow access?'],
    [rule, '❯ Yes, continue', rule],
  ])
    assert.equal(waiting(lines.join('\n')), 'dialog');
  assert.equal(waiting([rule, '❯ Write tests.', '  Then check them.', rule].join('\n')), 'prompt');
});

test('A resume hint can outlive the exit menu without needing another keystroke', async () => {
  const term = new Terminal({ name: 'relais', cwd: '.', sockets: '.' });
  const exit = [rule, '❯ /exit', rule, '❯ /exit     Exit the CLI'].join('\n');
  const writes = [];
  let alive = true;
  term.alive = () => alive;
  term.tmux = (...args) => {
    writes.push(args.at(-1));
    setTimeout(() => (alive = false), 40);
    return { status: 0 };
  };
  term.screen = () =>
    writes.length ? exit + '\nResume this session with:\n  claude --resume id' : exit;
  await term.close(1000);
  assert.deepEqual(writes, ['Enter']);
  assert.equal(alive, false);

  // An actual dialog that remains on screen is left for a person.
  writes.length = 0;
  term.alive = () => true;
  term.screen = () => (writes.length ? '❯ 1. Confirm\nEnter to confirm' : exit);
  await assert.rejects(term.close(50), /person has to finish/);
  assert.deepEqual(writes, ['Enter']);
});

test('Leaving stops the command that never ends, and answers no other question', async () => {
  const term = new Terminal({ name: 'relais', cwd: '.', sockets: '.' });
  const exit = [rule, '❯ /exit', rule];
  const ask = (choice) =>
    [
      ...[...exit, '  Background work is running', '  The following will stop when you exit:'],
      ...['  shell · Write the code and run the tests', ...choice],
      '  enter to confirm · esc to cancel',
    ].join('\n');
  const stop = ask(['  ❯ 1. Exit and stop tasks', '    2. Move to background and exit', '    3. Stay']);
  const writes = [];
  term.tmux = (...args) => {
    writes.push(args.at(-1));
    return { status: 0 };
  };
  term.alive = () => writes.length < 2;
  term.screen = () => (writes.length ? stop : exit.join('\n'));
  await term.close(2000);
  assert.deepEqual(writes, ['Enter', 'Enter']);
  // Asked once, whatever stays on the screen. Another choice is a person's to make.
  for (const [shown, typed] of [
    [stop, 2],
    [ask(['    1. Exit and stop tasks', '  ❯ 2. Move to background and exit']), 1],
    [ask(['  ❯ 1. Yes']), 1],
  ]) {
    writes.length = 0;
    term.alive = () => true;
    term.screen = () => (writes.length ? shown : exit.join('\n'));
    await assert.rejects(term.close(600), /person has to finish/);
    assert.equal(writes.length, typed);
  }
});

test('Tool results and compaction summaries never count as a new message from the person', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-turn-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'transcript.jsonl');
  const at = Date.UTC(2026, 1, 1);
  const rows = [
    { type: 'user', message: { content: 'Make it work.' } },
    { type: 'assistant', message: { content: [], stop_reason: 'tool_use' } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'Done' }] } },
    { type: 'user', isCompactSummary: true, message: { content: 'Summary of previous work' } },
    { type: 'user', isVisibleInTranscriptOnly: true, message: { content: 'Internal note' } },
    { type: 'assistant', message: { content: 'All done.', stop_reason: 'end_turn' } },
  ];
  writeFileSync(
    file,
    rows.map((r, i) => JSON.stringify({ ...r, timestamp: new Date(at + i) })).join('\n'),
  );
  const last = turn(file);
  assert.equal(last.typed, at);
  assert.equal(last.said, 'Make it work.');
  assert.equal(last.ended, true);
});

test('A changed message stops the run and a delayed transcript never gets a second Enter', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-typed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const recorded of ['Correct;', 'Correct', undefined]) {
    const term = new Terminal({ name: 'verify', cwd: dir, sockets: dir, steady: 0 });
    const file = join(dir, 'transcript.jsonl');
    const sent = [];
    term.alive = () => true;
    term.shows = async () => {};
    term.screen = () =>
      !recorded && sent.includes('Enter') ? '❯ 1. Accept' : [rule, '❯ ', rule].join('\n');
    term.tmux = (...args) => {
      sent.push(args.at(-1));
      if (sent.at(-1) === 'Enter' && recorded)
        writeFileSync(
          file,
          JSON.stringify({ type: 'user', timestamp: new Date(), message: { content: recorded } }),
        );
      return { status: 0 };
    };
    term.transcript = () => file;
    const run = term.say('Correct;');
    if (recorded === 'Correct;') await run;
    else await assert.rejects(run, recorded ? /differs/ : /person/);
    assert.deepEqual(sent, [literal('Correct;'), 'Enter']);
  }
});
