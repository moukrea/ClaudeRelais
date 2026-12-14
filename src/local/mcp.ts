import { ui } from './i18n.js';
import { createServer, connect } from 'node:net';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtempSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ensure, obj, str } from '../core/foundation.js';
import { installDir } from './store.js';
export type Args = Record<string, unknown>;
export type Tool = {
  name: string;
  description: string;
  inputSchema: Args;
  run: (args: Args) => Promise<unknown>;
};
export function tool(
  name: string,
  description: string,
  fields: Args,
  required: string[],
  run: Tool['run'],
): Tool {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties: fields, required, additionalProperties: false },
    run,
  };
}
export const textField = { type: 'string' };
export const strings = { type: 'array', items: textField };
function result(text: string, isError = false) {
  return { content: [{ type: 'text', text: text.slice(0, 6000) }], isError };
}
export async function dispatch(tools: Tool[], message: Args) {
  const { id, method } = message;
  if (id === undefined) return;
  const answer = { id, jsonrpc: '2.0' };
  const params = (message.params ?? {}) as Args;
  switch (method) {
    case 'initialize':
      return {
        ...answer,
        result: {
          protocolVersion: params.protocolVersion ?? '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'claude-relais', version: '0.1.0' },
        },
      };
    case 'ping':
      return { ...answer, result: {} };
    case 'tools/list':
      return {
        ...answer,
        result: {
          tools: tools.map(({ name, inputSchema, description }) => ({ name, inputSchema, description })),
        },
      };
    case 'tools/call': {
      try {
        const t = tools.find((x) => x.name === params.name);
        ensure(t, 403, ui('Tool outside this role'));
        const data = await t.run(obj(params.arguments ?? {}));
        return { ...answer, result: result(typeof data === 'string' ? data : JSON.stringify(data)) };
      } catch (e) {
        return { ...answer, result: result((e as Error).message, true) };
      }
    }
    default:
      return { ...answer, error: { code: -32601, message: ui('Unknown MCP method') } };
  }
}
// Only the parent knows credentials and the current project. The short-lived stdio
// process is a byte relay. A dedicated socket per session only exposes its tools.
export async function mcp(tools: Tool[]) {
  const dir = mkdtempSync(join(tmpdir(), 'cr-'));
  chmodSync(dir, 0o700);
  const path = join(dir, 'rpc.sock');
  const sockets = new Set<import('node:net').Socket>();
  let pending = Promise.resolve();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
    const input = createInterface({ input: socket, crlfDelay: Infinity });
    input.on('line', (line) => {
      pending = pending
        .then(async () => {
          if (line.length > 120000) throw new Error(ui('RPC too large'));
          const response = await dispatch(tools, obj(JSON.parse(line)));
          if (response) socket.write(JSON.stringify(response) + '\n');
        })
        .catch(() => {
          socket.destroy();
        });
    });
  });
  try {
    server.listen(path);
    await once(server, 'listening');
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const config = {
    type: 'stdio',
    command: process.execPath,
    args: [join(installDir, 'bin/claude-relais.mjs'), '__mcp', path],
  };
  return {
    config,
    names: tools.map((t) => 'mcp__relais__' + t.name),
    close: async () => {
      for (const s of sockets) s.destroy();
      server.close();
      await pending;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export async function pipeMcp(path: string) {
  const socket = connect(str(path, 1024));
  await once(socket, 'connect');
  process.stdin.pipe(socket).pipe(process.stdout);
  socket.on('close', () => {
    process.stdin.unpipe();
    process.stdin.pause();
  });
  try {
    await once(socket, 'close');
  } catch {
    process.exitCode = 1;
  }
}
