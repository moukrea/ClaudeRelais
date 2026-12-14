import { ui } from './i18n.js';
import { createServer, connect } from 'node:net';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { mkdtempSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ensure, obj, str } from '../core/foundation.js';
import { installDir } from './store.js';
export type Args = Record<string, unknown>;
export type Ask = (message: string, approve: string) => Promise<'approved' | 'later' | 'unavailable'>;
export type Tool = {
  name: string;
  description: string;
  inputSchema: Args;
  run: (args: Args, ask?: Ask) => Promise<unknown>;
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
export async function dispatch(tools: Tool[], message: Args, ask?: Ask) {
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
        const data = await t.run(obj(params.arguments ?? {}), ask);
        return { ...answer, result: result(typeof data === 'string' ? data : JSON.stringify(data)) };
      } catch (e) {
        return { ...answer, result: result((e as Error).message, true) };
      }
    }
    default:
      return { ...answer, error: { code: -32601, message: ui('Unknown MCP method') } };
  }
}
// A response must come back on this exact connection while its original
// tools/call is outstanding. Do not put responses behind that call in the queue.
function forms(socket: import('node:net').Socket) {
  let allowed = false;
  let waiting: { id: string; request: unknown; finish: (v?: Args) => void } | undefined;
  socket.on('close', () => waiting?.finish());
  function receive(message: Args) {
    if (message.method === 'initialize') {
      const caps = (message.params as Args | undefined)?.capabilities as Args | undefined;
      const elicit = caps?.elicitation;
      allowed =
        !!elicit &&
        typeof elicit === 'object' &&
        !Array.isArray(elicit) &&
        ('form' in elicit || !Object.keys(elicit).length);
    }
    if (
      message.method === 'notifications/cancelled' &&
      waiting &&
      (message.params as Args | undefined)?.requestId === waiting.request
    )
      waiting.finish();
    if (!('method' in message)) {
      if (waiting && message.jsonrpc === '2.0' && message.id === waiting.id) waiting.finish(message);
      return true;
    }
    return false;
  }
  function forRequest(request: unknown): Ask | undefined {
    if (!allowed || request == null) return;
    return (message, approve) =>
      new Promise((resolve) => {
        if (waiting || socket.destroyed) return resolve('unavailable');
        const id = 'review-' + randomUUID();
        const field = 'integrate_' + id.slice(-12);
        const timer = setTimeout(() => {
          if (waiting?.id === id) waiting.finish();
        }, 120000);
        waiting = {
          id,
          request,
          finish(reply) {
            clearTimeout(timer);
            waiting = undefined;
            const result = reply?.result as Args | undefined;
            if (!result || reply?.error) return resolve('unavailable');
            const choice = (result.content as Args | undefined)?.[field];
            resolve(result.action === 'accept' && choice === true ? 'approved' : 'later');
          },
        };
        const params = {
          message,
          mode: 'form',
          requestedSchema: {
            type: 'object',
            properties: { [field]: { title: approve, type: 'boolean', default: false } },
            required: [field],
          },
        };
        socket.write(
          JSON.stringify({ jsonrpc: '2.0', id, method: 'elicitation/create', params }) + '\n',
        );
      });
  }
  return { receive, forRequest };
}
// Only the parent knows credentials and the current project. The short-lived stdio
// process is a byte relay. A dedicated socket per session only exposes its tools.
export async function mcp(tools: Tool[], interactive = false) {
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
    const form = interactive ? forms(socket) : undefined;
    input.on('line', (line) => {
      let message: Args;
      try {
        if (line.length > 120000) throw new Error(ui('RPC too large'));
        message = obj(JSON.parse(line));
        if (form?.receive(message)) return;
      } catch {
        socket.destroy();
        return;
      }
      pending = pending
        .then(async () => {
          if (socket.destroyed) return;
          const response = await dispatch(tools, message, form?.forRequest(message.id));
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
