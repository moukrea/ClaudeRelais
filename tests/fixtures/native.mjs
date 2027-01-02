import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
export const bin = resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais'),
  claude = resolve('tests/fixtures/fake-claude.mjs');
export const fixture = (test, mode = 'normal', auto = true) => {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-cli-'));
  // A background launch may still be writing its last file. The retries of
  // Node.js do not look for new ones.
  test.after(async () => {
    for (let left = 20; ; left--)
      try {
        return rmSync(tmp, { recursive: true, force: true });
      } catch (e) {
        if (!left) throw e;
        await delay(100);
      }
  });
  const cwd = join(tmp, 'synthetic'),
    dir = join(tmp, 'State folder');
  mkdirSync(cwd);
  const env = {
    ...process.env,
    RELAIS_HOME: dir,
    RELAIS_DESK: '0',
    RELAIS_QUESTIONS: 'off',
    RELAIS_NOTIFY: 'off',
    RELAIS_TERMINAL: 'tmux',
    TMUX_TMPDIR: tmp,
    RELAIS_PROFILE: 'local',
    RELAIS_CLAUDE: claude,
    RELAIS_DEVICE: 'Office',
    CLAUDE_CONFIG_DIR: join(tmp, 'config'),
    // How busy the machine that runs the tests is holds nothing back.
    RELAIS_TEST_PRESSURE: join(tmp, 'pressure'),
  };
  // A test that goes to another folder writes it there.
  const here = { cwd };
  const git = (...args) => execFileSync('git', args, { cwd: here.cwd, encoding: 'utf8' }).trim();
  const run = (...args) =>
    spawnSync(bin, args, { cwd: here.cwd, env, encoding: 'utf8', timeout: 30000 });
  const cli = (...args) => {
    const out = run(...args, '--json');
    assert.equal(out.status, 0, out.stderr + ' · ' + args);
    return JSON.parse(out.stdout);
  };
  git('init', '-b', 'main', '-q');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 40\n');
  writeFileSync(join(cwd, 'mode.txt'), mode);
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-q', '-m', 'Initial');
  const local = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']).status === 0;
  cli(
    'init',
    '--project',
    'demo',
    '--check',
    "node -e \"require('assert').equal(require('./answer.cjs'),42)\"",
    '--regression',
    'node --check answer.cjs',
    '--sensitive',
    'secrets',
    ...(local ? [] : ['--trusted', '--accept']),
    ...(auto ? ['--auto-land'] : []),
  );
  const draft = (...args) =>
    cli('ticket', 'Expected result', '--criteria', 'Return 42', '--scope', 'answer.cjs', ...args);
  return Object.assign(here, { tmp, dir, git, run, cli, draft, env });
};

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { createInterface } from 'node:readline';
import { existsSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';

/** `label` may be a function, which then tells how things stand at the end. */
export async function until(check, label, timeout = 20000) {
  const limit = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await pause(50);
  } while (Date.now() < limit);
  assert.fail('Timed out waiting for ' + (typeof label === 'function' ? label() : label));
}
export function desk(t, mode = 'ask') {
  const fixtureState = fixture(t, mode, false);
  const { tmp, cwd, dir, env, cli, draft } = fixtureState;
  const root = join(dir, 'profiles', 'local'),
    record = join(dir, 'opened'),
    programs = join(tmp, 'bin');
  mkdirSync(programs);
  for (const name of ['open', 'xdg-open'])
    writeFileSync(join(programs, name), '#!/bin/sh\nprintf "%s\\n" "$1" >> "$RELAIS_HOME/opened"\n', {
      mode: 0o700,
    });
  Object.assign(env, {
    PATH: programs + ':' + env.PATH,
    RELAIS_NOTIFY: 'off',
    RELAIS_QUESTIONS: 'window',
    RELAIS_DESK: '1',
    RELAIS_MANAGED: '1',
  });
  const config = join(root, 'profile.json');
  const { device } = JSON.parse(readFileSync(config, 'utf8'));
  const suffix = createHash('sha256')
    .update(root + '\n' + device)
    .digest('hex')
    .slice(0, 22);
  const local = join(root, suffix + '.sock');
  const path = Buffer.byteLength(local) < 104 ? local : join('/tmp/claude-relais-' + suffix, 'channel');
  const clients = [],
    procs = [];
  const attach = async (projects = ['demo'], options = {}) => {
    const child = spawn(bin, ['__desk'], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });
    procs.push(child);
    assert.equal(String((await once(child.stdout, 'data'))[0]).trim(), 'ready');
    const socket = createConnection(path);
    clients.push(socket);
    const messages = [];
    const lines = createInterface({ input: socket });
    lines.on('line', (data) => messages.push(JSON.parse(data)));
    socket.write(
      JSON.stringify({ projects, delegate: true, mode: 'window', notify: false, ...options }) + '\n',
    );
    return {
      socket,
      messages,
      get line() {
        return messages.at(-1)?.value || '';
      },
      close: () => socket.end(),
    };
  };
  const running = (id) => existsSync(join(root, 'jobs', id, 'running.json'));
  const opened = () =>
    existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').filter(Boolean) : [];
  const get = (id) => cli('show', id).ticket;
  const launch = (...args) => draft('--start', '--background', ...args);
  t.after(async () => {
    clients.forEach((socket) => socket.destroy());
    for (const child of procs) if (child.exitCode === null && !child.signalCode) child.kill();
    await Promise.all(
      procs.map((child) =>
        child.exitCode !== null || child.signalCode ? undefined : once(child, 'exit'),
      ),
    );
  });
  return { ...fixtureState, root, config, path, attach, running, opened, get, launch };
}
// Open the actual per-device event stream without a desktop or a model.
// The transport is also used to assert the absence of reads while idle.
export async function connectDesk(t, cwd, env, profile, projects, options = {}) {
  const root = join(env.RELAIS_HOME, 'profiles', env.RELAIS_PROFILE);
  const suffix = createHash('sha256')
    .update(root + '\n' + profile.device)
    .digest('hex')
    .slice(0, 22);
  const file = join(root, suffix + '.sock');
  const path = Buffer.byteLength(file) < 104 ? file : join('/tmp/claude-relais-' + suffix, 'channel');
  const child = spawn(bin, ['__desk'], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const done = once(child, 'exit');
  let socket;
  t.after(async () => {
    socket?.destroy();
    if (child.exitCode === null && !child.signalCode) child.kill();
    await done;
  });
  assert.equal(String((await Promise.race([once(child.stdout, 'data'), done]))[0]).trim(), 'ready');
  socket = createConnection(path);
  const messages = [];
  const lines = createInterface({ input: socket });
  lines.on('line', (data) => messages.push(JSON.parse(data)));
  socket.write(
    JSON.stringify({ projects, delegate: true, mode: 'terminal', notify: true, ...options }) + '\n',
  );
  await until(() => messages.length, 'a first status line');
  return {
    socket,
    messages,
    child,
    done,
    get line() {
      return messages.filter((m) => m.type === 'line').at(-1)?.value || '';
    },
    get events() {
      return messages.filter((m) => m.type === 'alert').map((m) => [m.title, m.body]);
    },
    close: () => socket.end(),
  };
}
