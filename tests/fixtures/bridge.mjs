// Drive the Rust test target over a pipe. Each call opens only a synthetic
// profile. Long-running hosts stop automatically at EOF, including on failure.
import { after } from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createConnection } from 'node:net';
import { randomUUID } from 'node:crypto';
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
    rmSync(home, { recursive: true, force: true });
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

// Use the same JSON-RPC endpoint as Claude Code. Every request gets a fresh
// connection so elicitation cannot accidentally accept another tool's reply.
export async function invoke(config, name, input, review) {
  const socket = createConnection(config.args.at(-1));
  socket.setTimeout(45000, () => socket.destroy(Error('Timed out waiting for ' + name)));
  await once(socket, 'connect');
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  const send = (message) => socket.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  const read = async () => JSON.parse((await lines.next()).value);
  try {
    if (review) {
      send({ id: 1, method: 'initialize', params: { capabilities: { elicitation: { form: {} } } } });
      await read();
    }
    const id = randomUUID();
    send({ id, method: 'tools/call', params: { name, arguments: input || {} } });
    for (;;) {
      const packet = await read();
      if (packet.method === 'elicitation/create') {
        const {
          message,
          requestedSchema: {
            required: [field],
          },
        } = packet.params;
        const decision = await review(message, packet.params.requestedSchema.properties[field]);
        send({
          id: packet.id,
          result: { action: 'accept', content: { [field]: decision === 'approved' } },
        });
        continue;
      }
      if (packet.id !== id || packet.error)
        throw Error(packet.error?.message || 'Unexpected JSON-RPC reply');
      const text = packet.result.content[0].text;
      if (packet.result.isError) throw Error(text);
      if (!['{', '['].includes(text[0])) return text;
      return JSON.parse(text);
    }
  } finally {
    socket.destroy();
  }
}
