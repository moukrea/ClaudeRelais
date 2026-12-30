// Drive the Rust test target over a pipe. Each call opens only a synthetic
// profile. Long-running hosts stop automatically at EOF, including on failure.
import { after } from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { bin } from './native.mjs';

export const driver =
  process.env.RELAIS_TEST_DRIVER ||
  execFileSync('cargo', ['test', '--locked', '--no-run', '--message-format=json'], {
    encoding: 'utf8',
    maxBuffer: 10e6,
  })
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
    .find((o) => o.executable && o.profile?.test && o.target.name === 'claude-relais').executable;
const args = ['--ignored', '--nocapture', '--exact', 'tests::bridge::fixture'];
const prefix = 'RELAIS_TEST ';
function decode(line) {
  if (!line) throw Error('Missing fixture reply');
  const data = JSON.parse(line.slice(line.indexOf(prefix) + prefix.length));
  if (data?.fixtureError) throw Object.assign(Error(data.fixtureError), { status: data.status });
  return data;
}
export function suite(name, cleanup = after) {
  const home = mkdtempSync(join(tmpdir(), 'relais-' + name + '-'));
  writeFileSync(join(home, 'tmp-test'), '');
  const programs = join(home, '.bin');
  mkdirSync(programs);
  for (const name of ['open', 'xdg-open'])
    writeFileSync(
      join(programs, name),
      '#!/bin/sh\n[ -n "$RELAIS_TEST_OPEN" ] || exit 1\nprintf "%s\\n" "$1" >> "$RELAIS_TEST_OPEN"\n',
      { mode: 0o700 },
    );
  const env = {
    PATH: programs + ':' + process.env.PATH,
    RELAIS_TEST_CLI: bin,
    RELAIS_TEST_ROOT: home,
    RELAIS_HOME: join(home, 'state'),
    RELAIS_PROFILE: 'local',
    RELAIS_DEVICE: 'PC',
    RELAIS_DESK: '0',
    RELAIS_NOTIFY: 'off',
    RELAIS_TERMINAL: 'tmux',
    TMUX_TMPDIR: home,
    RELAIS_QUESTIONS: 'off',
    RELAIS_CLAUDE: resolve('tests/fixtures/fake-claude.mjs'),
    CLAUDE_CONFIG_DIR: join(home, 'config'),
  };
  const hosts = new Set();
  cleanup(async () => {
    await Promise.all([...hosts].map((stop) => stop()));
    // A job in the background may still write there as it ends.
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const call = (op, input = {}, cwd = home, extra = {}) => {
    const text = execFileSync(driver, args, {
      cwd,
      env: { ...process.env, ...env, ...extra },
      input: JSON.stringify({ op, ...input }) + '\n',
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 4e6,
    });
    return decode(text.split('\n').find((l) => l.includes(prefix)));
  };
  async function serve(op, input = {}, cwd = home, extra = {}) {
    const child = spawn(driver, args, {
      cwd,
      env: { ...process.env, ...env, ...extra },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const lines = createInterface({ input: child.stdout });
    const done = once(child, 'close');
    const close = async () => {
      if (hosts.delete(close)) {
        child.stdin.end();
        await done;
      }
    };
    hosts.add(close);
    child.stdin.write(JSON.stringify({ op, ...input }) + '\n');
    for await (const line of lines) {
      if (line.includes(prefix)) {
        const value = decode(line);
        return { value, close, child, done };
      }
    }
    throw Error('Fixture closed unexpectedly');
  }
  return { home, env, call, serve };
}

export { invoke } from './rpc.mjs';
