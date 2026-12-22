#!/usr/bin/env node
// Synthetic interactive client for driver.mjs. Only runs inside its private
// test folder. Every edit is a reference file and every count is invented.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join, sep } from 'node:path';
import { invoke } from '../../tests/fixtures/rpc.mjs';
import { plan } from '../lib/cases.mjs';
import { APPROVE, SHOW } from '../lib/sides.mjs';
import { encoded } from '../lib/terminal.mjs';
import { applySolution, walk } from './project.mjs';

const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('Benchmark fixture');
  process.exit();
}
if (args.includes('--help') || process.env.RELAIS_TTY)
  await import('../../tests/fixtures/fake-claude.mjs');
const cwd = process.cwd();
assert.ok(cwd.startsWith(process.env.BENCH_FIXTURE + sep));
const arg = (key) => (args.includes(key) ? args[args.indexOf(key) + 1] : undefined);
const sessionId = arg('--session-id') ?? arg('--resume') ?? randomUUID();
const dir = join(process.env.CLAUDE_CONFIG_DIR, 'projects', encoded(cwd));
fs.mkdirSync(dir, { recursive: true });
const file = join(dir, sessionId + '.jsonl');
const row = (data) =>
  fs.appendFileSync(file, JSON.stringify({ sessionId, timestamp: new Date(), ...data }) + '\n');
const config = (key) => args.includes(key) && JSON.parse(fs.readFileSync(arg(key), 'utf8'));
const server = config('--mcp-config')?.mcpServers?.relais;
const settings = config('--settings');
const scenario = process.env.BENCH_SCENARIO;
const steps = plan(scenario).flatMap(([, list]) => list);
const model = arg('--model');
let ticket;
let count = 0;

// Claude Code runs the hooks of the conversation as each reply ends.
function endReply(text) {
  const end = settings.hooks.Stop.flatMap((group) => group.hooks).find((h) => !h.asyncRewake);
  const said = { session_id: sessionId, last_assistant_message: text };
  return execFileSync('sh', ['-c', end.command], {
    input: JSON.stringify({ ...said, stop_hook_active: false, background_tasks: [] }),
    encoding: 'utf8',
  });
}

async function request(text) {
  if (!settings) {
    assert.match(text, /^Review the anonymous submission under project\//);
    assert.ok(fs.existsSync('project/docs/rules.md'));
    fs.writeFileSync('answer.md', 'YES\nReference document.\n');
    return;
  }
  if (server) {
    assert.equal(process.env.RELAIS_REVIEW, 'chat');
    const [hook] = settings.hooks.UserPromptSubmit[0].hooks;
    const told = execFileSync('sh', ['-c', hook.command], {
      input: JSON.stringify({ session_id: sessionId, prompt: text }),
      encoding: 'utf8',
    });
    // Relais integrates the reviewed commit itself. The reply only confirms it.
    if (text === APPROVE) return assert.match(told, /Relais has integrated it/, told);
    if (text === SHOW) {
      await invoke(server, 'ticket', { id: ticket });
      return void endReply('Here is the change.');
    }
  }
  const step = steps.find((s) => s.request === text);
  assert.ok(step, 'Unexpected request: ' + text.slice(0, 100));
  const solution = join(step.root, 'solution');
  if (!server) {
    applySolution(solution, scenario === 'multi' ? join(cwd, step.target) : cwd);
    const stop = settings.hooks.Stop[0].hooks[0];
    execFileSync('sh', ['-c', stop.command], { input: JSON.stringify({ background_tasks: [] }) });
    return;
  }
  const job = await invoke(server, 'draft', {
    project: step.target,
    title: step.id,
    criteria: 'Apply the reference changes and pass the project tests.',
    scope: walk(solution),
    route: 'here',
    start: true,
    proof: 'command',
  });
  assert.equal(job.state, 'working', JSON.stringify(job));
  assert.ok(job.worktree.startsWith(process.env.BENCH_FIXTURE + sep));
  applySolution(solution, job.worktree);
  ticket = job.id;
  const done = endReply('Apply ' + step.id);
  assert.match(JSON.parse(done).systemMessage, /reply “/i, done);
}

// Preserve separate line feeds and submits just like the terminal client.
const rule = '─'.repeat(150);
let input = '';
const paint = () => {
  const lines = [rule, '❯ ' + input.replaceAll('\n', '\r\n'), rule];
  // The reader can keep a selected completion below the finished command.
  if ((!settings || server) && input === '/exit')
    lines.push('  ❯ /exit       Exit the CLI', '    /context    Show what fills the context');
  process.stdout.write('\x1b[2J\x1b[H' + lines.join('\r\n') + '\r\n');
};
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
paint();
try {
  for await (const chunk of process.stdin) {
    for (const key of chunk) {
      if (key !== '\r') {
        input += key;
        continue;
      }
      if (input === '/exit') {
        row({ type: 'cost-state', totalCostUSD: count * 0.004 + 0.001 });
        if (server) {
          process.stdout.write('Resume this session with:\r\n  claude --resume fixture\r\n');
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        process.exit();
      }
      row({ type: 'user', message: { content: input } });
      await request(input);
      count++;
      row({
        type: 'assistant',
        message: {
          id: randomUUID(),
          model,
          stop_reason: 'end_turn',
          content: 'Done.',
          usage: { input_tokens: 1000 },
        },
      });
      input = '';
    }
    paint();
  }
} catch (error) {
  fs.appendFileSync(join(process.env.BENCH_FIXTURE, 'error.log'), error.stack + '\n');
  process.exitCode = 1;
}
