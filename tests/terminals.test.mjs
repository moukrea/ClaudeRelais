import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:net';
import { execFile, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { bin, claude, fixture } from './fixtures/native.mjs';
import { terminal } from './fixtures/pty.mjs';

// What a conversation starts Claude Code with, in a real terminal.
async function opened(t, cwd, env, options = '') {
  const child = terminal(`exec "$TEST_RELAIS" --fresh ${options}`, {
    cwd,
    env: { ...env, TEST_RELAIS: bin },
  });
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  let output = '';
  child.stdout.on('data', (data) => (output += data));
  const [code] = await once(child, 'close');
  assert.equal(code, 0, output);
  const line = output.split(/\r?\n/).find((s) => s.startsWith('{"args"'));
  assert.ok(line, output);
  return JSON.parse(line);
}

test('A conversation only keeps the cache it actually has', { timeout: 30000 }, async (t) => {
  const { cwd, env, cli, run } = fixture(t);
  for (const key of [
    'CLAUDE_CODE_PROMPT_CACHE_TTL',
    'FORCE_PROMPT_CACHING_5M',
    'DISABLE_PROMPT_CACHING',
    'RELAIS_TEST_WARM_MS',
  ])
    delete env[key];
  const launch = (overrides = {}, direct = false) =>
    opened(t, cwd, { ...env, ...overrides }, direct ? '--direct' : '');
  const stop = async (...args) => (await launch(...args)).stop;
  assert.equal(JSON.parse(run('--fresh').stdout).stop, undefined);
  assert.equal(await stop({}, true), undefined);
  // Finishing a ticket at the end of a reply does not depend on the cache.
  assert.equal((await launch({}, true)).end, undefined);
  assert.match(
    (await launch({ DISABLE_PROMPT_CACHING: '1' })).end.command,
    / __turn-end '.+rpc\.sock'$/,
  );
  const hour = await stop();
  assert.equal(hour.asyncRewake, true);
  assert.equal(hour.timeout, 12780);
  assert.match(hour.command, / __attend 3180 keep$/);
  const short = await stop({ CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' });
  assert.match(short.command, / __attend 225$/);
  assert.equal(short.timeout, 960);
  assert.deepEqual(await stop({ FORCE_PROMPT_CACHING_5M: '1' }), short);
  assert.equal(await stop({ DISABLE_PROMPT_CACHING: '1' }), undefined);
  cli('tune', '--ttl', '5m');
  assert.deepEqual(await stop(), short);
  assert.deepEqual(await stop({ CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' }), hour);
});

test('A conversation starts with the hooks that open a ticket, and is told so', async (t) => {
  const { cwd, env, cli } = fixture(t);
  const { before, context } = await opened(t, cwd, env);
  const trees = join(env.RELAIS_HOME, 'profiles', 'local', 'trees');
  const rules = before.slice(1).map(({ matcher, hooks: [hook] }) => {
    assert.match(hook.command, / __hook (?:open|astray) '.+rpc\.sock'/, hook.command);
    assert.ok(hook.timeout >= 60);
    return [matcher, hook.if];
  });
  assert.deepEqual(rules, [
    ['Bash', `Bash(*${trees}/.*)`],
    ['Read', `Read(/${trees}/.*/**)`],
    ['Edit|MultiEdit|Write|NotebookEdit', undefined],
  ]);
  const words = /begins with the cd that Relais names under their message/;
  const told = context.split('\nBound projects')[0];
  assert.match(told, words);
  assert.ok(told.length <= 2200, `context ${told.length}`);
  // No line names a place there, or only `draft` can say what is missing.
  assert.doesNotMatch((await opened(t, cwd, env, '--full')).context, words);
  cli('tune', '--commit-subject', '{external} {title}');
  assert.doesNotMatch((await opened(t, cwd, env)).context, words);
});

// Jaunt classifies a foreground process group by its leader. An interactive
// child in the wrapper's group looks like a plain shell even with hooks live.
test(
  'Jaunt gives Claude the foreground and gets its terminal back after an exit or failed exec',
  {
    skip: process.platform !== 'linux',
    timeout: 25000,
  },
  async (t) => {
    const { tmp, cwd, env } = fixture(t);
    const probe = join(tmp, 'foreground.cjs');
    writeFileSync(
      probe,
      `#!/usr/bin/env node
const stat = require('node:fs').readFileSync('/proc/self/stat','utf8').split(') ')[1].split(' ');
const owns = +stat[2] === process.pid;
const foreground = +stat[5] === +stat[2];
console.log('PROBE', process.env.RELAIS_CHILD || 'shell', owns, foreground);
if (process.env.RELAIS_CHILD && process.env.SIGNAL) {
  process.on('SIGINT', () => { console.log('INTERRUPTED'); process.exit(23) });
  setTimeout(() => process.kill(-process.pid, 'SIGINT'), 40);
  setTimeout(() => process.exit(31), 1500);
}
`,
      { mode: 0o700 },
    );
    // This private PTY has no Jaunt bridge or plugin and never opens a tab.
    const child = terminal(
      `
    SIGNAL=interrupt "$TEST_RELAIS"
    echo "INTERRUPT EXIT $?"
    "$RELAIS_CLAUDE"
    RELAIS_CLAUDE=/nonexistent/relais-missing-cli "$TEST_RELAIS"
    echo "MISSING EXIT $?"
    "$RELAIS_CLAUDE"
    unset JAUNT_SESSION_ID
    "$TEST_RELAIS"
  `,
      {
        cwd,
        env: {
          PATH: env.PATH,
          HOME: tmp,
          RELAIS_HOME: env.RELAIS_HOME,
          RELAIS_CLAUDE: probe,
          RELAIS_NOTIFY: 'off',
          JAUNT_SESSION_ID: 'offline-pty',
          TEST_RELAIS: bin,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    t.after(() => {
      if (child.exitCode === null) child.kill();
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    const [code] = await once(child, 'close');
    assert.equal(code, 0, output);
    assert.match(output, /PROBE lead true true\s+INTERRUPTED\s+INTERRUPT EXIT 23/, output);
    assert.match(output, /MISSING EXIT 1/, output);
    assert.equal(output.match(/PROBE shell false true/g)?.length, 2, output);
    assert.match(output, /PROBE lead false true/, output);
  },
);

// Run the actual supervisor and worker pipeline behind a local, private PTY.
// The simulated portal has no access to Jaunt. Use distinct marker strings
// for the lead and the tab and never record any credential values.
for (const plugin of [true, false]) {
  test(
    'A delegated Jaunt tab ' +
      (plugin ? 'loads only its own rich-view plugin' : 'ignores an unrelated plugin directory'),
    { skip: process.platform !== 'linux', timeout: 30000 },
    async (t) => {
      const { tmp, cwd, env, draft } = fixture(t);
      const channel = join(tmp, 'portal.sock');
      const mod = join(tmp, 'agent plugin');
      const witness = join(tmp, 'witness.json');
      const probe = join(tmp, 'observe.mjs');
      writeFileSync(
        probe,
        `#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
if(process.env.RELAIS_TTY){
  const stat=readFileSync('/proc/self/stat','utf8').split(') ')[1].split(' ');
  const {JAUNT_SESSION_ID:id,CLAUDE_CODE_PLUGIN_DIRS:dirs, JAUNT_MOD_SOCKET:socket, JAUNT_MOD_TOKEN:token}=process.env;
  writeFileSync(${JSON.stringify(witness)},JSON.stringify({
    foreground:process.pid===+stat[2] && process.pid===+stat[5],
    ownTab:id==='fixture-agent',
    plugin:dirs===${JSON.stringify(mod)},
    ownConnection:socket==='agent-socket'&&token==='agent-marker',
    absent:!dirs&&!socket&&!token
  }));
}
await import(${JSON.stringify(pathToFileURL(claude).href)});
`,
        { mode: 0o700 },
      );
      const clients = [];
      const gate = createServer((socket) => {
        socket.on('error', () => {});
        createInterface({ input: socket }).once('line', (line) => {
          const request = JSON.parse(line);
          const child = terminal('exec "$TEST_RELAIS" __terminal "$TEST_FOLDER"', {
            cwd: request.cwd,
            env: {
              PATH: env.PATH,
              HOME: tmp,
              TEST_RELAIS: bin,
              TEST_FOLDER: request.folder,
              JAUNT_SESSION_ID: 'fixture-agent',
              JAUNT_MOD_DIR: mod,
              CLAUDE_CODE_PLUGIN_DIRS: plugin ? '/unrelated:' + mod : '/unrelated',
              JAUNT_MOD_SOCKET: 'agent-socket',
              JAUNT_MOD_TOKEN: 'agent-marker',
            },
            stdio: ['pipe', 'ignore', 'ignore'],
          });
          clients.push(child);
          socket.end('{"ok":true}\n');
        });
      });
      gate.listen(channel);
      await once(gate, 'listening');
      t.after(() => {
        gate.close();
        for (const child of clients) if (child.exitCode === null) child.kill();
      });
      const { id } = draft();
      const { stdout } = await promisify(execFile)(bin, ['go', id, '--json'], {
        cwd,
        timeout: 22000,
        env: {
          ...env,
          RELAIS_CLAUDE: probe,
          RELAIS_PORTAL: channel,
          RELAIS_TERMINAL: 'jaunt',
          JAUNT_SESSION_ID: 'fixture-lead',
          CLAUDE_CODE_PLUGIN_DIRS: '/lead',
          JAUNT_MOD_SOCKET: 'lead-socket',
          JAUNT_MOD_TOKEN: 'lead-marker',
        },
      });
      assert.equal(clients.length, 1);
      assert.deepEqual(JSON.parse(readFileSync(witness, 'utf8')), {
        foreground: true,
        ownTab: true,
        plugin,
        ownConnection: plugin,
        absent: !plugin,
      });
      assert.equal(JSON.parse(stdout).state, 'delivered');
    },
  );
}

test('A refusal at the Jaunt boundary cannot start an agent, retry silently or spend a request', async (t) => {
  const { cwd, env, tmp, draft, cli, git } = fixture(t);
  const channel = join(tmp, 'test.sock');
  const attempts = [];
  const denied = 'Jaunt refused to open a tab.';
  // Reply at the local controller boundary. No host runtime or real tab is used.
  const gate = createServer((socket) => {
    socket.on('error', () => {});
    createInterface({ input: socket }).once('line', (line) => {
      attempts.push(JSON.parse(line));
      socket.end(JSON.stringify({ ok: false, error: denied }) + '\n');
    });
  });
  gate.listen(channel);
  await once(gate, 'listening');
  t.after(() => gate.close());
  const { id } = draft();
  await assert.rejects(
    promisify(execFile)(bin, ['go', id, '--json'], {
      cwd,
      env: { ...env, RELAIS_LANG: 'en', RELAIS_PORTAL: channel, RELAIS_TERMINAL: 'auto' },
      timeout: 20000,
    }),
    (e) => e.stderr?.includes(denied),
  );
  assert.equal(attempts.length, 1);
  const [message] = attempts;
  assert.deepEqual(Object.keys(message).sort(), ['cwd', 'folder', 'name']);
  assert.ok(message.name.includes(id));
  assert.ok(!JSON.stringify(message).includes('Return 42'));
  assert.ok(!JSON.stringify(message).includes('Expected result'));
  const stopped = cli('show', id).ticket;
  assert.equal(stopped.usage.requests, 0);
  assert.notEqual(stopped.calls?.partial, true);
  assert.deepEqual(cli('runs', id), []);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('branch', '--list', 'relais/demo/integration'), '');
  const done = cli('go', id);
  assert.equal(done.state, 'delivered');
  assert.equal(done.usage.requests, 1);
  assert.equal(attempts.length, 1);
});

// The tmux server leaves with its last session: a ticket started at the
// moment another one ends reaches it on its way out.
for (const [message, starts, code] of [
  ['server exited unexpectedly', 2, 0],
  ['create window failed: no space', 1, 1],
])
  test('A start that tmux refuses · ' + message, (t) => {
    const { tmp, env, run } = fixture(t);
    const programs = join(tmp, 'bin'),
      log = join(tmp, 'starts');
    mkdirSync(programs);
    const real = execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim();
    writeFileSync(
      join(programs, 'tmux'),
      `#!/bin/sh
case " $* " in *" new-session "*)
  echo start >> '${log}'
  [ "$(wc -l < '${log}')" -gt 1 ] || { echo '${message}' >&2; exit 1; };;
esac
exec '${real}' "$@"
`,
      { mode: 0o700 },
    );
    env.PATH = programs + ':' + env.PATH;
    const out = run('ticket', 'Answer', '--criteria', 'Return 42', '--scope', 'answer.cjs', '--start');
    assert.equal(out.status, code, out.stderr);
    if (code) assert.ok(out.stderr.includes('Could not start tmux. ' + message), out.stderr);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, starts);
  });
test('A tmux that cannot run is found out before the ticket is taken', (t) => {
  const f = fixture(t);
  const programs = join(f.tmp, 'bin');
  mkdirSync(programs);
  writeFileSync(join(programs, 'tmux'), '#!/bin/sh\nexit 127\n', { mode: 0o700 });
  f.env.PATH = programs + ':' + f.env.PATH;
  const { id } = f.draft();
  const out = f.run('go', id);
  assert.equal(out.status, 1);
  assert.match(out.stderr, /Install tmux/);
  const { state, attempts } = f.cli('show', id).ticket;
  assert.deepEqual([state, attempts ?? 0], ['open', 0]);
});
for (const [name, asked, seconds] of [
  ['tmux', '-V', 7],
  ['tmux', 'new-session', 9],
  ['claude', '--help', 13],
])
  test(name + ' is waited for on a busy machine, not taken for missing · ' + asked, (t) => {
    const { tmp, env, cli } = fixture(t);
    const programs = join(tmp, 'bin');
    mkdirSync(programs);
    const find = () => execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim();
    const real = name === 'tmux' ? find() : env.RELAIS_CLAUDE;
    writeFileSync(
      join(programs, name),
      `#!/bin/sh\ncase " $* " in *" ${asked} "*) sleep ${seconds};; esac\nexec '${real}' "$@"\n`,
      { mode: 0o700 },
    );
    env.PATH = programs + ':' + env.PATH;
    if (name === 'claude') env.RELAIS_CLAUDE = join(programs, name);
    const ticket = cli(
      'ticket',
      'Answer',
      '--criteria',
      'Return 42',
      '--scope',
      'answer.cjs',
      '--start',
    );
    assert.equal(ticket.state, 'delivered');
  });
