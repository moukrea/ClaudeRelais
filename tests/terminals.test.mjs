import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:net';
import { execFile, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { bin, claude, fixture, until } from './fixtures/native.mjs';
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

// Jaunt as a program of this account meets it: the command that enrols it, and a
// control socket that opens tabs, each in a private PTY. `says` gives its refusals.
async function jaunt(t, says = {}) {
  const f = fixture(t);
  const [state, tools, typed] = ['jaunt', 'tools', 'typed.jsonl'].map((name) => join(f.tmp, name));
  // The agent stays at work for as long as this file is there.
  const gate = join(f.tmp, 'gate.worker');
  for (const folder of [state, tools]) mkdirSync(folder, { mode: 0o700 });
  writeFileSync(
    join(tools, 'jaunt'),
    `#!/usr/bin/env node
const { appendFileSync, writeFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(typed)}, JSON.stringify(args) + '\\n');
if (args[1] === 'enroll') writeFileSync(args[args.indexOf('--out') + 1], 'its-key\\n', { mode: 0o600 });
`,
    { mode: 0o700 },
  );
  const env = {
    ...f.env,
    PATH: tools + ':' + f.env.PATH,
    JAUNT_STATE: state,
    FAKE_CLAUDE_GATE: join(f.tmp, 'gate'),
  };
  for (const key of ['RELAIS_TERMINAL', 'JAUNT_SESSION_ID', 'jaunt_SESSION_ID', 'jaunt_STATE'])
    delete env[key];
  const own = (name) => join(f.dir, 'jaunt', name);
  const [asked, tabs] = [[], new Map()];
  const answers = {
    'agents.tabs.state': () => ({ result: { right: 'granted', ...says.state } }),
    'agents.tabs.open': ({ argument, cwd, name }) => {
      if (says.open) return { ok: false, code: says.open };
      const session = 'tab-' + tabs.size;
      // The very program that its person has read and allowed.
      const { program, argument: word } = JSON.parse(readFileSync(own('manifest.json'), 'utf8')).tabs;
      const child = says.stuck
        ? { exitCode: 0 }
        : terminal('exec "$TEST_PROGRAM" "$TEST_WORD" "$TEST_ARGUMENT"', {
            cwd,
            env: {
              PATH: env.PATH,
              HOME: f.tmp,
              TEST_PROGRAM: program,
              TEST_WORD: word,
              TEST_ARGUMENT: argument,
              JAUNT_SESSION_ID: session,
            },
            stdio: ['pipe', 'ignore', 'ignore'],
          });
      tabs.set(session, { name, child });
      return { result: { session, name } };
    },
    'agents.tabs.close': ({ session }) => {
      if (!says.stuck) tabs.get(session).child.kill();
      return { result: { closed: true } };
    },
  };
  const server = createServer((socket) => {
    socket.on('error', () => {});
    const send = (data) => socket.write(JSON.stringify(data) + '\n');
    createInterface({ input: socket }).on('line', (line) => {
      const { method, params, id } = JSON.parse(line);
      asked.push({ method, ...params });
      if (says.silent) return;
      if (method !== 'service.connect') {
        send({ type: 'ping' });
        return send({ type: 'reply', id, ok: true, ...answers[method](params) });
      }
      const code = says.connect || (params.token !== 'its-key' && 'key');
      send(code ? { ok: false, error: 'Refused', code } : { type: 'welcome', rights: {} });
    });
  });
  server.listen(join(state, 'control.sock'));
  await once(server, 'listening');
  t.after(() => {
    server.close();
    for (const { child } of tabs.values()) if (child.exitCode === null) child.kill();
  });
  const run = async (args, vars = {}) => {
    const options = { cwd: f.cwd, env: { ...env, ...vars }, timeout: 45000 };
    const { stdout } = await promisify(execFile)(bin, [...args, '--json'], options);
    return JSON.parse(stdout);
  };
  const records = () => {
    const folder = join(f.dir, 'profiles', 'local', 'terminals');
    const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')) : [];
    return files.map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')));
  };
  const made = (method) => asked.filter((request) => request.method === method);
  const words = () =>
    readFileSync(typed, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  return Object.assign(f, { asked, gate, made, own, records, runs: run, server, tabs, words });
}
const OPEN = 'agents.tabs.open';

test('An agent that no conversation opens has a Jaunt tab of its own once its person allows it', async (t) => {
  const f = await jaunt(t);
  const { id } = f.draft();
  // Nothing is asked of Jaunt before.
  assert.equal(await f.runs(['service', 'tabs']), 'Each agent opens in a Jaunt tab of its own.');
  assert.deepEqual(f.made(OPEN), []);
  const [manifest, launcher, key] = ['manifest.json', 'claude-relais-tab', 'key'].map(f.own);
  assert.deepEqual(f.words(), [
    ['agents', 'enroll', 'claude-relais', '--manifest', manifest, '--out', key],
  ]);
  const { title, rights, tabs } = JSON.parse(readFileSync(manifest, 'utf8'));
  assert.deepEqual([title, rights], ['Claude Relais', ['tabs']]);
  assert.deepEqual(tabs, { program: launcher, argument: 'agent' });
  assert.equal(statSync(launcher).mode & 0o777, 0o700);
  const text = readFileSync(launcher, 'utf8');
  // Jaunt would ask again about a launcher that changes.
  await f.runs(['service', 'tabs']);
  assert.equal(readFileSync(launcher, 'utf8'), text);

  writeFileSync(f.gate, '');
  const ended = f.runs(['go', id]);
  await until(() => f.records()[0]?.tab, 'an agent in its tab');
  const [record] = f.records();
  rmSync(f.gate);
  assert.equal((await ended).state, 'delivered');
  assert.equal(f.made(OPEN).length, 1);
  const [{ name, argument, op, cwd }] = f.made(OPEN);
  assert.match(name, /^Relais · Expected result · \S/);
  assert.deepEqual([record.backend, record.tab, record.jaunt], ['jaunt', name, 'tab-0']);
  assert.ok(argument.endsWith('/' + op), argument);
  assert.ok(existsSync(cwd), cwd);
  // It goes by itself when the work ends.
  const [{ child }] = f.tabs.values();
  await until(() => child.exitCode !== null, 'the end of that tab');
  assert.deepEqual(f.made('agents.tabs.close'), []);
  assert.deepEqual(f.records(), []);
});

for (const stops of [true, false])
  test(
    stops
      ? 'An agent whose tab goes with Jaunt itself goes on in tmux'
      : 'One whose person ends its tab waits for them',
    { timeout: 60000 },
    async (t) => {
      const f = await jaunt(t);
      const { id } = f.draft();
      await f.runs(['service', 'tabs']);
      writeFileSync(f.gate, '');
      const ended = f.runs(['go', id]).catch((e) => e);
      const works = () => existsSync(f.gate + '.open') && f.records()[0]?.tab;
      await until(works, 'an agent at work in its tab');
      if (stops) f.server.close();
      [...f.tabs.values()][0].child.kill();
      if (stops) await until(() => f.records()[0]?.backend === 'tmux', 'that agent in tmux');
      else await ended;
      rmSync(f.gate);
      await ended;
      assert.equal(f.cli('show', id).ticket.state, stops ? 'delivered' : 'paused');
      assert.equal(f.cli('runs', id).length, stops ? 2 : 1);
      assert.equal(f.made(OPEN).length, 1);
    },
  );

for (const [what, says, vars] of [
  ['its person has not answered yet', { open: 'pending' }],
  ['it has too many tabs', { open: 'limit' }],
  ['it no longer knows this program', { connect: 'key' }],
  ['it lets no program in', { connect: 'off' }],
  ['it does not run', { absent: true }],
  ['it never answers', { silent: true }],
  ['nothing comes out of the tab it gave', { stuck: true }, { RELAIS_TEST_TAB_MS: '1500' }],
  ['the agent is started from one of its shells', {}, { JAUNT_SESSION_ID: 'its-person' }],
  ['tmux is asked for', {}, { RELAIS_TERMINAL: 'tmux' }],
])
  test(`An agent opens in tmux when ${what}`, { timeout: 60000 }, async (t) => {
    const now = {};
    const f = await jaunt(t, now);
    const { id } = f.draft();
    await f.runs(['service', 'tabs']);
    f.asked.length = 0;
    Object.assign(now, says);
    if (says.absent) f.server.close();
    assert.equal((await f.runs(['go', id], vars)).state, 'delivered');
    assert.equal(f.made(OPEN).length, says.open || says.stuck ? 1 : 0);
    // One that it gave is not left open.
    const closed = f.made('agents.tabs.close').map(({ session }) => session);
    assert.deepEqual(closed, says.stuck ? ['tab-0'] : []);
    if (!says.stuck) assert.equal(f.tabs.size, 0);
    if (vars?.JAUNT_SESSION_ID || vars?.RELAIS_TERMINAL) assert.deepEqual(f.asked, []);
  });

test(
  'Whoever asks for these tabs knows where they stand, and takes them back',
  { timeout: 60000 },
  async (t) => {
    const says = { state: { right: 'ask' }, open: 'pending' };
    const f = await jaunt(t, says);
    const { id } = f.draft();
    // The question reaches their devices while they have them at hand.
    assert.match(await f.runs(['service', 'tabs']), /^Jaunt asks on your devices .* trust it always\./);
    const [{ name, argument }, ...others] = f.made(OPEN);
    assert.deepEqual([name, argument, others], ['Relais', 'check', []]);
    for (const [state, words] of [
      [{ right: 'granted' }, /^Each agent opens in a Jaunt tab of its own\.$/],
      [{ right: 'refused', why: 'blocked' }, /^Jaunt refuses the tabs of Claude Relais/],
      [{ right: 'refused', why: 'shell' }, /^Each agent asks Jaunt for a tab of its own\./],
      [{ right: 'granted', problem: 'Missing' }, /^Jaunt cannot run the launcher/],
    ]) {
      says.state = state;
      const { hints } = await f.runs(['service', 'status']);
      assert.ok(
        hints.some((hint) => words.test(hint)),
        JSON.stringify({ state, hints }),
      );
    }
    assert.equal(await f.runs(['service', 'tabs', 'off']), 'The agents open in tmux again.');
    assert.deepEqual(f.words().at(-1), ['agents', 'revoke', 'local:claude-relais']);
    assert.deepEqual(readdirSync(join(f.dir, 'jaunt')), []);
    // Jaunt is asked nothing more.
    f.asked.length = 0;
    assert.equal((await f.runs(['go', id])).state, 'delivered');
    const { hints } = await f.runs(['service', 'status']);
    assert.ok(!hints.some((hint) => hint.includes('Jaunt')), JSON.stringify(hints));
    assert.deepEqual(f.asked, []);
  },
);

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
      env: {
        ...env,
        RELAIS_LANG: 'en',
        RELAIS_PORTAL: channel,
        RELAIS_TERMINAL: 'auto',
        RELAIS_TEST_RETRY_MS: '400',
      },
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

// A tmux that refuses some of the terminals it is asked for, by their rank. It
// may be told to wait for a file first.
const refuse = ({ tmp, env }, which, why, gate = '/') => {
  const [programs, log] = ['bin', 'asked'].map((name) => join(tmp, name));
  const real = execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim();
  mkdirSync(programs);
  writeFileSync(
    join(programs, 'tmux'),
    `#!/bin/sh
case " $* " in *" new-session "*)
  echo asked >> '${log}'
  case "$(wc -l < '${log}' | tr -d ' ')" in ${which})
    while [ ! -e '${gate}' ]; do sleep 0.05; done
    echo '${why}' >&2
    exit 1;;
  esac;;
esac
exec '${real}' "$@"
`,
    { mode: 0o700 },
  );
  Object.assign(env, { PATH: programs + ':' + env.PATH, RELAIS_TEST_RETRY_MS: '400' });
  return () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0);
};
const again = (out) => out.stderr.match(/refused · .+ · tried again at /g) ?? [];
const over = (f, id) => {
  const job = join(f.dir, 'profiles', 'local', 'jobs', id, 'running.json');
  return until(() => !existsSync(job), 'the end of the job');
};
// The tmux server leaves with its last session: a ticket started at the
// moment another one ends reaches it on its way out.
test('A start that reaches the tmux server on its way out gets a new one at once', (t) => {
  const f = fixture(t);
  const asked = refuse(f, '1', 'server exited unexpectedly');
  const out = f.run('go', f.draft().id);
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual([asked(), again(out)], [2, []]);
});
// The second agent of a ticket reads the change, once its checks have passed.
const reviewed = (t) => {
  const f = fixture(t, 'normal', false);
  f.cli('admin', 'update-project', 'demo', '--approval', 'checks');
  f.cli('init', '--project', 'demo', '--sensitive', '*.cjs');
  const count = (id, action) => f.cli('show', id).events.filter((e) => e.action === action).length;
  const roles = (id) => f.cli('runs', id).map((r) => r.role);
  return Object.assign(f, { count, roles });
};
test('An agent that tmux refuses a terminal asks again for it, and nothing is done twice', (t) => {
  const f = reviewed(t);
  refuse(f, '2', 'create window failed: no space');
  const { id } = f.draft();
  const out = f.run('go', id);
  assert.equal(out.status, 0, out.stderr);
  const why = 'refused · Could not start tmux. create window failed: no space · tried again at ';
  assert.deepEqual(again(out), [why]);
  assert.equal(f.cli('show', id).ticket.state, 'delivered');
  assert.deepEqual([f.count(id, 'submit'), f.count(id, 'incident')], [1, 0]);
  assert.deepEqual(f.roles(id), ['worker', 'review']);
});
test('An agent that never gets its terminal is left to a person, who resumes it where it was', (t) => {
  const f = reviewed(t);
  const asked = refuse(f, '2|3|4|5', 'create window failed: no space');
  const { id } = f.draft();
  const out = f.run('go', id);
  assert.equal(out.status, 1);
  assert.match(out.stderr, /Could not start tmux\. create window failed: no space/);
  assert.deepEqual([asked(), again(out).length], [5, 3]);
  const { state, point } = f.cli('show', id).ticket;
  assert.deepEqual([state, point.kind, point.step], ['paused', 'machine', 'review']);
  assert.ok(f.run('show', id).stdout.includes('claude-relais go ' + id));
  assert.equal(f.cli('go', id).state, 'delivered');
  assert.equal(f.count(id, 'submit'), 1);
  assert.deepEqual(f.roles(id), ['worker', 'review']);
});
test('A general pause also holds an agent that waits for its terminal', async (t) => {
  const f = reviewed(t);
  const gate = join(f.tmp, 'paused');
  const asked = refuse(f, '2', 'create window failed: no space', gate);
  const { id } = f.draft('--start', '--background');
  await until(() => asked() === 2, 'its terminal', 40000);
  f.cli('admin', 'pause');
  writeFileSync(gate, '');
  await over(f, id);
  const { state, point } = f.cli('show', id).ticket;
  assert.equal(state, 'paused');
  assert.match(point.text, /Launches are paused/);
  assert.equal(asked(), 2);
  f.cli('admin', 'pause', '--off');
  assert.equal(f.cli('go', id).state, 'delivered');
  assert.deepEqual(f.roles(id), ['worker', 'review']);
});
// The first agent breaks something else, which its suite names until all is calm.
const broken = (t) => {
  const f = fixture(t, 'breaks');
  const calm = join(f.tmp, 'calm');
  const suite = `const { existsSync, readFileSync } = require('fs');
const broken = existsSync('broken.txt') && readFileSync('broken.txt', 'utf8') === 'yes\\n';
if (!broken || existsSync(${JSON.stringify(calm)})) process.exit();
console.log('\\u2716 nothing else breaks (1ms)');
process.exit(1);
`;
  writeFileSync(join(f.cwd, 'suite.cjs'), suite);
  f.git('add', '.');
  f.git('-c', 'user.name=Dev', '-c', 'user.email=dev@localhost', 'commit', '-qm', 'A suite');
  // No sandbox, which would hide that file from the suite.
  const open = ['--trusted', '--accept'];
  f.cli('init', '--project', 'demo', '--regression', 'node suite.cjs', ...open);
  const roles = (id) => f.cli('runs', id).map((r) => r.role);
  return Object.assign(f, { calm, roles });
};
test('What the checks have refused is kept for an agent that could not open', (t) => {
  const f = broken(t);
  const asked = refuse(f, '2|3|4|5', 'create window failed: no space');
  const { id } = f.cli('ticket', 'Answer', '--criteria', 'Return 42');
  assert.equal(f.run('go', id).status, 1);
  assert.equal(asked(), 5);
  assert.equal(f.cli('go', id).state, 'delivered');
  // Told what fails, the second session repairs it: no third one is paid.
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
});
test('A note added while an agent waits for its terminal is never left unread', async (t) => {
  const f = broken(t);
  const gate = join(f.tmp, 'noted');
  const asked = refuse(f, '2|3|4|5', 'create window failed: no space', gate);
  const start = ['--start', '--background'];
  const { id } = f.cli('ticket', 'Answer', '--criteria', 'Return 42', ...start);
  await until(() => asked() === 2, 'its terminal', 40000);
  f.cli('note', id, 'Also say why');
  writeFileSync(gate, '');
  await over(f, id);
  assert.equal(f.cli('show', id).ticket.state, 'paused');
  // Its checks would pass by now: the work does not go out without an answer.
  writeFileSync(f.calm, '');
  assert.match(f.run('recheck', id).stderr, /Recheck requires/);
  assert.equal(f.cli('go', id).state, 'delivered');
  assert.deepEqual(f.roles(id), ['worker', 'worker']);
});
test('An agent that waits for its terminal stops as soon as it is asked to', async (t) => {
  const f = fixture(t);
  const asked = refuse(f, '*', 'create window failed: no space');
  // It would ask again after a quarter of that.
  f.env.RELAIS_TEST_RETRY_MS = '160000';
  const { id } = f.draft('--start', '--background');
  await until(asked, 'the refusal', 40000);
  f.cli('stop', id);
  const point = () => f.cli('show', id).ticket.point;
  await until(
    () => point()?.kind === 'pause',
    () => 'the pause · ' + JSON.stringify(point()),
  );
  assert.equal(asked(), 1);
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
