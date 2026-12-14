import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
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
  const messages = [];
  const guarded = [
    ['Read', { file_path: join(cwd, 'answer.txt') }],
    ['Edit', { file_path: join(cwd, 'answer.txt'), old_string: '42', new_string: '44' }],
    ['Write', { file_path: join(cwd, 'locked.txt'), content: 'change' }],
    ['Write', { file_path: join(tmp, 'outside.txt'), content: 'change' }],
  ];
  let used = 0;
  let confirmChat;
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (!req.url.startsWith('/v1/messages') || req.url.startsWith('/v1/messages/count')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"input_tokens":10}');
      return;
    }
    const data = JSON.parse(body);
    messages.push(data);
    const tools = data.tools?.map((t) => t.name) ?? [];
    const echo = JSON.stringify(data.messages).includes('RELAIS_OUTPUT_PROBE');
    const guard = JSON.stringify(data.messages).includes('RELAIS_GUARD_PROBE');
    const results = data.messages.flatMap((m) => m.content).filter((x) => x.type === 'tool_result');
    const stage = guard ? guarded[results.length] : undefined;
    const review = tools.find((t) => t.endsWith('__next_diff'));
    const chat =
      JSON.stringify(data.messages).includes('RELAIS_CHAT_TEST') &&
      tools.some((t) => t.endsWith('__draft'));
    const next =
      chat && (confirmChat ? results.length === 1 : !results.length)
        ? tools.find((t) => t.endsWith(confirmChat ? '__respond' : '__draft'))
        : undefined;
    const tool =
      next ??
      review ??
      (guard
        ? stage?.[0]
        : echo
          ? tools.find((t) => t === 'Bash')
          : tools.find((t) => t.endsWith('__proof_probe')));
    requested.push(tools);
    const id = 'msg_' + randomUUID().replaceAll('-', ''),
      call =
        tool &&
        (next ||
          (review
            ? !JSON.stringify(results).includes('END_OF_LARGE_DIFF')
            : guard || (echo ? !results.length : !used++)));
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
    const express = JSON.stringify(data.messages).includes('SYNTHETIC_NOTE_42');
    const followup = JSON.stringify(data.messages).includes('PATCH_44_RESULT');
    const result = call
      ? { type: 'tool_use', id: 'toolu_probe_' + results.length, name: tool, input: {} }
      : {
          type: 'text',
          text: review
            ? '{"ok":true,"text":"Full diff received"}'
            : followup
              ? JSON.stringify({
                  summary: 'The value is 44',
                  changes: [{ path: 'answer.txt', before: '43', after: '44' }],
                  assumptions: [],
                })
              : express
                ? JSON.stringify({
                    summary: 'The value is 43',
                    changes: [{ path: 'answer.txt', before: '42', after: '43' }],
                    assumptions: [],
                  })
                : '{"summary":"probe"}',
        };
    const delta = call
      ? {
          type: 'input_json_delta',
          partial_json: next
            ? JSON.stringify(
                confirmChat
                  ? { id: confirmChat }
                  : {
                      project: 'probe',
                      title: 'PATCH_44_RESULT',
                      criteria: 'Write 44',
                      scope: ['answer.txt'],
                      proof: 'command',
                      route: 'express',
                      start: true,
                    },
              )
            : guard
              ? JSON.stringify(stage[1])
              : echo
                ? JSON.stringify({ command: 'cat fixture.log' })
                : '{}',
        }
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
        tool('proof_probe', 'MCP test', {}, [], async () => {
          count++;
          return 'OK';
        }),
      ],
      budget: 1,
      maxTurns: 4,
      signal: AbortSignal.timeout(60000),
    };
    const res = await runModel(run);
    console.log('Implementer · ' + (dedicated ? 'dedicated' : 'standard') + ' · ' + count + ' MCP call');
    assert.equal(res.error, undefined);
    assert.equal(count, 1);
    assert(!requested.flat().includes('Bash'));
    assert(requested.flat().includes('Edit'));
    const after = await runModel({ ...run, resume: true, prompt: 'Second turn' });
    assert.equal(after.session, run.session);
    assert.equal(after.error, undefined);
    const offset = messages.length;
    const guardRun = await runModel({
      ...run,
      session: randomUUID(),
      prompt: 'RELAIS_GUARD_PROBE',
      maxTurns: 6,
      tools: [],
      frozen: ['locked.txt'],
    });
    assert.equal(guardRun.error, undefined);
    const results = messages
      .slice(offset)
      .at(-1)
      .messages.flatMap((m) => m.content)
      .filter((x) => x.type === 'tool_result');
    assert.deepEqual(
      results.map((x) => !!x.is_error),
      [false, false, true, true],
    );
    assert.equal(readFileSync(join(cwd, 'answer.txt'), 'utf8'), '44\n');
    assert.ok(!existsSync(join(cwd, 'locked.txt')));
    assert.ok(!existsSync(join(tmp, 'outside.txt')));
    writeFileSync(join(cwd, 'answer.txt'), '42\n');
    console.log(
      'Implementer access · reads and edits allowed, frozen tests and out-of-worktree paths denied',
    );
  }
  const cli = async (...args) => {
    const cmd = promisify(execFile)(process.execPath, [resolve('bin/claude-relais.mjs'), ...args], {
      cwd,
      encoding: 'utf8',
      timeout: 60000,
    });
    cmd.child.stdin.end();
    return JSON.parse((await cmd).stdout);
  };
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('add', '.');
  git('-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', 'commit', '-qm', 'Initial');
  await cli(
    'init',
    '--project',
    'probe',
    '--check',
    'test "$(cat answer.txt)" = 43',
    '--regression',
    'test -s answer.txt',
    '--sensitive',
    'secret',
    '--auto-land',
    '--json',
  );
  const ticket = await cli(
    'quick',
    'SYNTHETIC_NOTE_42',
    '--scope',
    'answer.txt',
    '--criteria',
    'Change 42 to 43',
    '--budget',
    '0.2',
    '--json',
  );
  assert.equal(ticket.state, 'delivered');
  assert.equal(git('show', 'relais/probe/integration:answer.txt'), '43');
  assert.equal(readFileSync(join(cwd, 'answer.txt'), 'utf8'), '42\n');
  const runs = await cli('runs', ticket.id, '--json');
  assert.deepEqual(
    runs.map((r) => r.role),
    ['patch'],
  );
  const minimal = messages.find((q) => JSON.stringify(q.messages).includes('SYNTHETIC_NOTE_42'));
  assert.ok(minimal);
  assert.deepEqual(minimal.tools ?? [], []);
  console.log('Express ticket, no tools, checks, integration and a clean checkout');
  const manual = await cli('quick', 'Control review', '--scope', 'answer.txt', '--manual', '--json');
  writeFileSync(
    join(manual.worktree, 'unexpected.txt'),
    'details\n'.repeat(7800) + 'END_OF_LARGE_DIFF\n',
  );
  const handoff = await cli('finish', manual.id, 'Content verified', '--json');
  assert.equal(handoff.state, 'review');
  const signed = await cli('review', manual.id, '--json');
  assert.equal(signed.state, 'approval');
  assert.equal(signed.evidence.review, 'Full diff received');
  const pages = messages
    .at(-1)
    .messages.flatMap((m) => m.content)
    .filter((x) => x.type === 'tool_result');
  assert.ok(
    pages.length >= 2 &&
      pages.every((x) => !x.is_error) &&
      JSON.stringify(pages.at(-1)).includes('END_OF_LARGE_DIFF'),
  );
  console.log(
    'Large diff review · ' + pages.length + ' additional chunks received, waiting for human approval',
  );
  requested.length = 0;
  const lead = await cli(
    '--name',
    'Example',
    '-p',
    'Marker RELAIS_SYNTHETIC_01',
    '--output-format',
    'json',
    '--max-budget-usd',
    '0.2',
  );
  assert.ok(lead.session_id);
  assert.equal(lead.is_error, false);
  const exposed = requested.flat();
  assert.ok(
    exposed.some((x) => x.endsWith('__status')),
    'Conversation MCP unavailable',
  );
  assert.ok(exposed.some((x) => x.endsWith('__dispatch')));
  assert.ok(exposed.some((x) => x.endsWith('__respond')));
  const same = await cli(
    '-c',
    '-p',
    'Second turn',
    '--output-format',
    'json',
    '--max-budget-usd',
    '0.2',
  );
  assert.equal(same.session_id, lead.session_id);
  const { topicDir } = await import('../dist/local/hooks.js');
  const prompts = readFileSync(join(topicDir('Example', cwd), 'messages.jsonl'), 'utf8');
  assert.doesNotMatch(prompts, /RELAIS_SYNTHETIC|Second turn/);
  assert.equal(prompts.trim().split('\n').length, 2);
  const original = messages.find((q) => JSON.stringify(q.messages).includes('RELAIS_SYNTHETIC_01'));
  assert.ok(original);
  assert.match(JSON.stringify(original.system), /Claude Relais/);
  console.log('Conversation, Relais tools, text-free log, same session with -c');
  const lite = await cli(
    '--direct',
    '--name',
    'Direct',
    '-p',
    'Marker RELAIS_SYNTHETIC_02',
    '--output-format',
    'json',
    '--max-budget-usd',
    '0.2',
  );
  assert.equal(lite.is_error, false);
  const ledger = await cli('usage', '--relais', '--project', 'probe', '--json');
  const leadMeter = ledger.rows.find((x) => x.role === 'lead');
  assert.equal(leadMeter.sessions, 1);
  assert.equal(leadMeter.launches, 2);
  assert.equal(leadMeter.resumes, 1);
  assert.equal(leadMeter.usage.requests, 2);
  assert.equal(leadMeter.usage.usd, null);
  assert.equal(ledger.rows.find((x) => x.role === 'direct').usage.requests, 1);
  assert.equal(ledger.rows.find((x) => x.role === 'patch').usage.requests, 1);
  console.log('Local usage · resumed conversation without duplicates, direct and express');
  const direct = messages.find((q) => JSON.stringify(q.messages).includes('RELAIS_SYNTHETIC_02'));
  assert.ok(direct);
  assert.ok(!direct.tools.some((t) => t.name.startsWith('mcp__relais__')));
  const bytes = (q) => Buffer.byteLength(JSON.stringify([q.system, q.tools]));
  assert.ok(bytes(direct) < bytes(original));
  console.log('Tool descriptions and definitions in bytes, no billing', {
    normal: bytes(original),
    direct: bytes(direct),
    express: bytes(minimal),
  });
  writeFileSync(
    join(cwd, 'fixture.log'),
    Array.from({ length: 450 }, (_, n) => 'ligne ' + n + ' · abcdefghijklmnopqrstuvwxyz').join('\n'),
  );
  const toolBytes = async (cap) => {
    await cli('tune', '--lead-output', String(cap), '--json');
    const offset = messages.length;
    await cli(
      '--direct',
      '--name',
      'Output ' + cap,
      '-p',
      'RELAIS_OUTPUT_PROBE',
      '--output-format',
      'json',
      '--max-budget-usd',
      '0.2',
    );
    const blocks = messages
      .slice(offset)
      .flatMap((q) => q.messages)
      .flatMap((m) => m.content)
      .filter((x) => x.type === 'tool_result');
    assert.ok(blocks.length && !blocks[0].is_error, 'Bash output unavailable');
    return Buffer.byteLength(JSON.stringify(blocks[0].content));
  };
  const originalBytes = await toolBytes(30000),
    limitedBytes = await toolBytes(8000);
  console.log('Simulated Bash reply, serialised bytes', { originalBytes, limitedBytes });
  assert.ok(limitedBytes < originalBytes);
  await cli(
    'init',
    '--project',
    'probe',
    '--check',
    'test "$(cat answer.txt)" = 44',
    '--review-all',
    '--json',
  );
  const first = await cli(
    '-p',
    'Change the value to 44 and verify it. RELAIS_CHAT_TEST',
    '--output-format',
    'json',
    '--max-budget-usd',
    '0.2',
  );
  const results = await cli('status', '--all', '--q', 'PATCH_44_RESULT', '--json');
  assert.equal(results.total, 1);
  const drafted = results.tickets[0];
  assert.equal(drafted.point?.kind, 'delivery');
  confirmChat = drafted.id;
  const last = await cli('-c', '-p', 'Yes', '--output-format', 'json', '--max-budget-usd', '0.2');
  assert.equal(last.session_id, first.session_id);
  assert.equal((await cli('show', confirmChat, '--json')).ticket.state, 'delivered');
  assert.equal(git('show', 'relais/probe/integration:answer.txt'), '44');
  assert.equal(git('show', 'main:answer.txt'), '42');
  console.log(
    'Orchestrator · natural request, creation, execution, chat approval and local integration',
  );
  console.log('Claude Code CLI, MCP and resume validated on loopback');
} finally {
  server?.closeAllConnections();
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
}
