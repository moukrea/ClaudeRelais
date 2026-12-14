import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
const tmp = mkdtempSync(join(tmpdir(), 'relais-probe-'));
let server;
try {
  const cwd = join(tmp, 'synthetic');
  mkdirSync(cwd);
  execFileSync('git', ['init', '-q', '--initial-branch=main'], { cwd });
  writeFileSync(join(cwd, 'answer.txt'), '42\n');
  const conf = join(tmp, 'config');
  mkdirSync(conf);
  const requested = [];
  let used = 0;
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (!req.url.startsWith('/v1/messages') || req.url.startsWith('/v1/messages/count')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"input_tokens":10}');
      return;
    }
    const data = JSON.parse(body);
    const tools = data.tools?.map((t) => t.name) ?? [];
    const tool = tools.find((t) => t.endsWith('__proof_probe'));
    requested.push(tools);
    const id = 'msg_' + randomUUID().replaceAll('-', ''),
      call = tool && !used++;
    const start = {
      type: 'message',
      id,
      model: data.model,
      role: 'assistant',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 1 },
    };
    const result = call
      ? { type: 'tool_use', id: 'toolu_123456789', name: tool, input: {} }
      : { type: 'text', text: '{"summary":"probe"}' };
    const delta = call
      ? { type: 'input_json_delta', partial_json: '{}' }
      : { type: 'text_delta', text: result.text };
    const end = { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null };
    if (!data.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ...start, content: [result], ...end }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_' + randomUUID() });
    const event = (type, v) =>
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...v }) + '\n\n');
    event('message_start', { message: start });
    event('content_block_start', {
      index: 0,
      content_block: call ? result : { type: 'text', text: '' },
    });
    event('content_block_delta', { index: 0, delta });
    event('content_block_stop', { index: 0 });
    event('message_delta', { delta: end, usage: { input_tokens: 100, output_tokens: 13 } });
    event('message_stop', {});
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (const k of Object.keys(process.env))
    if (!['PATH', 'LANG', 'TMPDIR', 'USER', 'SHELL', 'RELAIS_CLAUDE'].includes(k)) delete process.env[k];
  Object.assign(process.env, {
    CLAUDE_CONFIG_DIR: conf,
    HOME: tmp,
    RELAIS_HOME: join(tmp, 'state'),
    ANTHROPIC_API_KEY: 'synthetic-local-only',
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    ENABLE_TOOL_SEARCH: 'false',
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
  });
  const { defaults, write } = await import('../dist/local/config.js');
  const { runModel } = await import('../dist/local/model.js');
  const { tool } = await import('../dist/local/mcp.js');
  for (const dedicated of [false, true]) {
    write(join(process.env.RELAIS_HOME, 'machine.json'), { dedicated });
    requested.length = 0;
    used = 0;
    let count = 0;
    const run = {
      r: defaults,
      session: randomUUID(),
      role: 'worker',
      name: 'probe',
      prompt: 'Probe',
      cwd,
      tools: [
        tool('proof_probe', 'Test MCP', {}, [], async () => {
          count++;
          return 'OK';
        }),
      ],
      budget: 1,
      maxTurns: 4,
      signal: AbortSignal.timeout(60000),
    };
    const res = await runModel(run);
    console.log({ dedicated, requested, count, res });
    assert.equal(res.error, undefined);
    assert.equal(count, 1);
    assert(!requested.flat().includes('Bash'));
    assert(requested.flat().includes('Edit'));
    const after = await runModel({ ...run, resume: true, prompt: 'Second turn' });
    assert.equal(after.session, run.session);
    assert.equal(after.error, undefined);
  }
  console.log('CLI, MCP et reprise du binaire Claude Code validés en boucle locale');
} finally {
  server?.closeAllConnections();
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
}
