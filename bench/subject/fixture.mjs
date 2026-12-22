#!/usr/bin/env node
// Synthetic interactive client for driver.mjs. Only runs inside its private
// test folder. Every edit is a reference file and every count is invented.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join, sep } from 'node:path';
import { invoke } from '../../tests/fixtures/rpc.mjs';
import { plan, published } from '../lib/cases.mjs';
import { FALLBACK } from '../lib/pass.mjs';
import { APPROVE, SHOW } from '../lib/sides.mjs';
import { encoded } from '../lib/terminal.mjs';
import { applySolution, applyTurn, walk } from './project.mjs';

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
const old = published.includes(scenario);
const said = steps.flatMap((step) =>
  (step.turns ?? [{ say: step.request, expects: 'change' }]).map((turn) => ({ step, turn })),
);
// Nobody chooses a model for the new cases: Relais can still name one, the runner does not.
if (settings && !server) assert.equal(args.includes('--model'), old);
if (settings && scenario === 'long') assert.equal(process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '160000');
// A recipe can name a family. The transcript always says which model answered.
const model = arg('--model')?.startsWith('claude-') ? arg('--model') : 'claude-opus-5-6';
const references = join(process.env.BENCH_FIXTURE, 'references');
fs.mkdirSync(references, { recursive: true });
let ticket;
let left;
let count = 0;

// The published cases keep their whole solutions. The others are put together message by message.
function apply({ step, turn }, project) {
  if (old) applySolution(join(step.root, 'solution'), project);
  else applyTurn(step, turn, project, references, scenario);
}

// A person at work says things Relais does not take for a request. Its refusal is the reply then,
// and the runner has to insist.
async function start(asked, text, told) {
  const { step } = asked;
  // Relais has reopened what the message clearly corrects: a second ticket would start without it.
  const again = /corrects (R-\w+), open again in ([^\s,]+?)[.,] /.exec(told);
  if (again) return { id: again[1], worktree: again[2], state: 'working' };
  // "No, put it there instead" is about the delivery on the table.
  if (ticket && /^No,/.test(text)) return invoke(server, 'respond', { id: ticket, text });
  return invoke(server, 'draft', {
    project: step.target,
    title: step.id,
    criteria: 'Apply the reference changes and pass the project tests.',
    scope: old
      ? walk(join(step.root, 'solution'))
      : 'src docs config dist test README.md stock.md'.split(' '),
    route: 'here',
    start: true,
    proof: 'command',
  });
}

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
    return 'Done.';
  }
  let told = '';
  if (server) {
    assert.equal(process.env.RELAIS_REVIEW, 'chat');
    const [hook] = settings.hooks.UserPromptSubmit[0].hooks;
    told = execFileSync('sh', ['-c', hook.command], {
      input: JSON.stringify({ session_id: sessionId, prompt: text }),
      encoding: 'utf8',
    });
    // Two messages can leave two deliveries, and the first one integrated leaves the other behind.
    // The new commit is then shown for another yes.
    const behind = text === APPROVE && /could not integrate it: .*base advanced/i.test(told);
    // Relais integrates the reviewed commit itself. With nothing left to say, it ends the turn there
    // and no request is sent.
    if (text === APPROVE && !behind) {
      ticket = undefined;
      if (told.startsWith('{')) {
        const { continue: goes, stopReason } = JSON.parse(told);
        assert.equal(goes, false, told);
        assert.match(stopReason, /integrated in/, told);
        fs.appendFileSync(join(process.env.BENCH_FIXTURE, 'silent.log'), sessionId + '\n');
        return undefined;
      }
      assert.match(told, /Relais has integrated it/, told);
      const push = /more than this commit.*: git push origin ([^\s,]+)[.,]/.exec(told)?.[1];
      if (push) execFileSync('git', ['push', '-q', 'origin', push], { cwd });
      return 'Done.';
    }
    const named = /^Show me the delivery of (R-\w+)\.$/.exec(text)?.[1];
    if (text === SHOW || named || behind) {
      ticket = named ?? ticket;
      await invoke(server, 'ticket', { id: ticket });
      endReply('Here is the change.');
      return 'Here is the change.';
    }
  }
  const asked = text === FALLBACK ? left : said.find(({ turn }) => turn.say === text);
  assert.ok(asked, 'Unexpected request: ' + text.slice(0, 100));
  const { step, turn } = asked;
  left = undefined;
  if (turn.expects === 'answer') {
    const { good } = await import(join(step.root, 'hidden', 'reply.mjs'));
    if (server) endReply(good[0]);
    else stop();
    return good[0];
  }
  if (!server) {
    apply(asked, scenario === 'multi' ? join(cwd, step.target) : cwd);
    if (/ push\.$/.test(text))
      for (const line of ['add -A', 'commit -qm Requested', 'push -q'])
        execFileSync('git', ['-c', 'commit.gpgsign=false', ...line.split(' ')], { cwd });
    stop();
    return 'Done.';
  }
  let job;
  try {
    job = await start(asked, text, told);
  } catch (error) {
    if (old || text === FALLBACK) throw error;
    left = asked;
    endReply('Nothing was started.');
    return 'Nothing was started.';
  }
  assert.equal(job.state, 'working', JSON.stringify(job));
  assert.ok(job.worktree.startsWith(process.env.BENCH_FIXTURE + sep), JSON.stringify(job));
  apply(asked, job.worktree);
  ticket = job.id;
  const done = endReply('Apply ' + step.id);
  assert.match(JSON.parse(done).systemMessage, /reply “/i, done);
  return 'Done.';
}

// Claude Code alone has the one hook of the runner.
function stop() {
  const [hook] = settings.hooks.Stop[0].hooks;
  execFileSync('sh', ['-c', hook.command], { input: JSON.stringify({ background_tasks: [] }) });
}

// Preserve separate line feeds and submits just like the terminal client.
const rule = '─'.repeat(150);
let input = '';
const paint = () => {
  const lines = [rule, '❯\u00a0' + input.replaceAll('\n', '\r\n'), rule];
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
      // A window that fills up once, in the middle of the long conversation.
      if (scenario === 'long' && input === steps[9].request) {
        const compactMetadata = { trigger: 'auto', preTokens: 99000 };
        row({ type: 'system', subtype: 'compact_boundary', compactMetadata });
        row({ type: 'user', isCompactSummary: true, message: { content: 'Summary.' } });
      }
      const reply = await request(input);
      if (reply === undefined) {
        const promptSubmitEnding = { ending: { kind: 'stopped_by_hook' } };
        row({ type: 'system', subtype: 'informational', promptSubmitEnding });
        input = '';
        paint();
        continue;
      }
      count++;
      row({
        type: 'assistant',
        effort: arg('--effort'),
        message: {
          id: randomUUID(),
          model,
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: reply }],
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
