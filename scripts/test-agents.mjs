// End-to-end terminal contract. Only the test target accepts the fixture
// path. All Claude Code requests use a private loopback endpoint and a fresh
// HOME. The tmux server is separate from all real Relais sessions.
import { once } from 'node:events';
import { strict as assert } from 'node:assert';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  existsSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const stub = process.argv.includes('--fixture');
const bin = resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais');
const driver =
  process.env.RELAIS_TEST_DRIVER ||
  execFileSync('cargo', ['test', '--locked', '--no-run', '--message-format=json'], {
    encoding: 'utf8',
    maxBuffer: 10e6,
  })
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
    .find((o) => o.executable && o.profile?.test && o.target.name === 'claude-relais').executable;
assert.ok(existsSync(bin));
const tmp = mkdtempSync(join(tmpdir(), 'relais-agents-'));
const cwd = join(tmp, 'repo'),
  conf = join(tmp, 'config'),
  state = join(tmp, 'state');
const privateTask = 'PRIVATE_TASK_' + randomUUID();
// A dossier too long for a hook lives outside the worktree and is read by
// the session itself.
const dossierMark = 'DOSSIER_' + randomUUID();
const dossier = join(state, 'dossier.txt');
const refusal = 'Relais delivers this ticket';
let calls = [],
  scenario = '',
  blockUntilTyping;
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  if (!req.url.startsWith('/v1/messages') || req.url.startsWith('/v1/messages/count')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"input_tokens":10}');
    return;
  }
  const input = JSON.parse(body);
  const history = JSON.stringify(input.messages);
  let name,
    payload,
    reply = JSON.stringify({ summary: 'OK', plan: 'Ready' });
  const tools = (input.tools ?? []).map((t) => t.name);
  const count = history.split(privateTask).length - 1;
  const told = (text) => history.includes(text);
  const item = {
    tools,
    count,
    manual: history.includes('HUMAN_FOLLOW_UP'),
    results: history.includes('tool_result'),
    notice: history.includes('task-notification'),
    woken: history.split('in the background still runs').length - 1,
    at: Date.now(),
    refused: history.includes(refusal),
    dossier: history.includes(dossierMark),
  };
  if (count > 0 || item.manual) {
    calls.push(item);
    if (scenario === 'mcp' && calls.length === 1 && !tools.includes('mcp__relais__test')) {
      name = 'Read';
      payload = { file_path: join(cwd, 'answer.cjs') };
    }
    if (scenario === 'human' && calls.length === 1) {
      await blockUntilTyping;
    }
    if (scenario === 'standard' && !item.results && tools.includes('Write')) {
      name = 'Write';
      payload = { file_path: join(cwd, 'answer.cjs'), content: 'module.exports = 42\n' };
    } else if (['tools', 'turns'].includes(scenario) && !item.results && tools.includes('Read')) {
      name = 'Read';
      payload = { file_path: join(cwd, 'answer.cjs') };
    } else if (scenario === 'guard' && !item.results && tools.includes('Bash')) {
      name = 'Bash';
      payload = { command: 'git push origin main' };
    } else if (scenario.startsWith('dossier') && !item.results && tools.includes('Read')) {
      name = 'Read';
      payload = { file_path: dossier };
    } else if (scenario === 'mcp' && !item.results && tools.includes('mcp__relais__test')) {
      name = 'mcp__relais__test';
      payload = {};
    } else if (scenario === 'notice') {
      // A command ends in the background while the session still works: its
      // notice is slipped into the turn, which has a single end.
      const step = calls.length;
      if (step < 3) name = 'Bash';
      payload =
        step === 1
          ? { command: 'sleep 1', description: 'Short wait', run_in_background: true }
          : { command: 'sleep 4', description: 'Longer work' };
    } else if (['shell', 'plain'].includes(scenario)) {
      // The turn ends on a word while the command it waits for still runs.
      if (calls.length === 1) {
        name = 'Bash';
        payload = { command: 'sleep 7', description: 'Long tests', run_in_background: true };
      } else if (!told('task-notification'))
        reply = 'The tests are running. I will report when they end.';
      // Nothing in its form tells this closing message from the word above.
      else if (scenario === 'plain') reply = 'Sorted by name. The tests pass.';
    } else if (scenario === 'long') {
      // Nothing asks for the background: the command outlasts the cache.
      if (calls.length === 1) {
        name = 'Bash';
        payload = { command: 'sleep 9', description: 'Whole suite', timeout: 600000 };
      } else if (told('<status>completed')) reply = 'Sorted by name. The tests pass.';
      else reply = told('in the background still runs') ? 'Waiting.' : 'The tests are running.';
    } else if (scenario === 'check') {
      // The same with the check of the launcher, moved to the background.
      if (calls.length === 1) {
        name = 'mcp__relais__test';
        payload = {};
      } else if (!told('task-notification')) reply = 'I am waiting for the check.';
    } else if (scenario === 'verdict' && !told('one request left')) {
      name = 'Read';
      payload = { file_path: join(cwd, 'answer.cjs') };
    }
  }
  await delay(310);
  if (calls.length > 12) {
    res.writeHead(400);
    res.end('{"error":{"message":"too many test requests"}}');
    return;
  }
  const id = 'msg_' + randomUUID().replaceAll('-', '');
  const start = {
    type: 'message',
    id,
    model: input.model,
    role: 'assistant',
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 1 },
  };
  const end = { stop_reason: name ? 'tool_use' : 'end_turn', stop_sequence: null };
  const block = name
    ? { type: 'tool_use', id: 'toolu_' + randomUUID().replaceAll('-', ''), name, input: {} }
    : { type: 'text', text: '' };
  const delta = name
    ? { type: 'input_json_delta', partial_json: JSON.stringify(payload) }
    : { type: 'text_delta', text: reply };
  if (!input.stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        ...start,
        content: [name ? { ...block, input: payload } : { type: 'text', text: reply }],
        ...end,
      }),
    );
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_' + randomUUID() });
  const event = (type, v) =>
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...v }) + '\n\n');
  event('message_start', { message: start });
  event('content_block_start', { index: 0, content_block: block });
  event('content_block_delta', { index: 0, delta });
  event('content_block_stop', { index: 0 });
  event('message_delta', { delta: end, usage: { input_tokens: 100, output_tokens: 13 } });
  event('message_stop', {});
  res.end();
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
for (const folder of [cwd, conf, state]) mkdirSync(folder, { mode: 0o700 });
writeFileSync(join(tmp, 'tmp-test'), '');
writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 40\n');
writeFileSync(dossier, 'Quoted ticket · ' + dossierMark + '\n');
writeFileSync(
  join(conf, '.claude.json'),
  JSON.stringify({
    hasCompletedOnboarding: true,
    theme: 'dark',
    customApiKeyResponses: { approved: ['synthetic-local-only'], rejected: [] },
    projects: { [cwd]: { hasTrustDialogAccepted: true } },
  }),
);
const env = {
  PATH: process.env.PATH,
  HOME: tmp,
  TERM: 'xterm-256color',
  LANG: 'en_US.UTF-8',
  USER: process.env.USER,
  SHELL: '/bin/sh',
  TMPDIR: tmpdir(),
  TMUX_TMPDIR: tmp,
  RELAIS_TEST_ROOT: tmp,
  RELAIS_TEST_CLI: bin,
  RELAIS_LANG: 'en',
  RELAIS_PROFILE: 'local',
  RELAIS_HOME: state,
  RELAIS_TERMINAL: 'tmux',
  RELAIS_NOTIFY: 'off',
  ...(stub ? { RELAIS_CLAUDE: resolve('tests/fixtures/fake-claude.mjs') } : {}),
  CLAUDE_CONFIG_DIR: conf,
  ANTHROPIC_API_KEY: 'synthetic-local-only',
  ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + provider.address().port,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_TELEMETRY: '1',
  DISABLE_AUTOUPDATER: '1',
  ENABLE_TOOL_SEARCH: 'false',
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
  CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'false',
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
};
if (!stub && process.argv.includes('--debug')) {
  env.RELAIS_CLAUDE = join(tmp, 'claude-debug');
  mkdirSync(join(conf, 'debug'), { recursive: true });
  writeFileSync(
    env.RELAIS_CLAUDE,
    '#!/bin/sh\nexec claude --debug-file "$CLAUDE_CONFIG_DIR/debug/test.txt" "$@"\n',
    { mode: 0o700 },
  );
}
// A status line that never answers: the cost comes from the total Claude Code
// writes when it closes.
const silent = join(tmp, 'claude-silent');
writeFileSync(
  silent,
  `#!/bin/sh
for a do
  shift
  case $a in *'"statusLine"'*) a=$(printf %s "$a" | sed 's/"statusLine"/"unusedStatusLine"/') ;; esac
  set -- "$@" "$a"
done
exec claude "$@"
`,
  { mode: 0o700 },
);
const tm = (...args) =>
  execFileSync('tmux', ['-L', 'claude-relais', ...args], {
    env,
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 3000,
  });
const terms = join(state, 'profiles', 'local', 'terminals');
const receipt = join(tmp, 'receipt.json');
function terminal() {
  if (!existsSync(terms)) return;
  const file = readdirSync(terms).find((f) => f.endsWith('.json'));
  try {
    return JSON.parse(readFileSync(join(terms, file), 'utf8'));
  } catch {
    return;
  }
}
const target = () => '=' + terminal().key + ':';
const screen = () => tm('capture-pane', '-p', '-t', target());
async function until(test, ms = 12000) {
  const deadline = Date.now() + ms;
  do {
    if (test()) return;
    await delay(60);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + test);
}
// One scenario alone: --only notice
const only = process.argv.includes('--only') && process.argv[process.argv.indexOf('--only') + 1];
async function run(name, opts = {}) {
  if (only && name !== only) return;
  scenario = name;
  calls = [];
  const dedicated = !name.endsWith('standard');
  writeFileSync(join(state, 'machine.json'), JSON.stringify({ dedicated, label: 'Synthetic' }));
  writeFileSync(join(cwd, 'mode.txt'), name);
  writeFileSync(
    join(tmp, 'request.json'),
    JSON.stringify({ role: 'worker', prompt: privateTask, ...opts, vars: undefined }),
  );
  rmSync(receipt, { force: true });
  let unblock;
  blockUntilTyping = new Promise((done) => {
    unblock = done;
  });
  const { vars } = opts;
  const started = Date.now();
  const child = spawn(driver, ['--ignored', '--exact', 'tests::sessions::interactive', '--nocapture'], {
    env: { ...env, ...vars },
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (output += d));
  const closed = once(child, 'close');
  try {
    if (name === 'standard') {
      await until(() => terminal()?.permission === 'Write');
      await until(() => screen().includes('overwrite answer.cjs'));
      assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'module.exports = 40\n');
      assert.ok(screen().includes('1. Yes'));
      assert.ok(!tm('list-panes', '-t', target(), '-F', '#{pane_start_command}').includes(privateTask));
      // Explicitly answer the native prompt in this isolated test only.
      await delay(320);
      tm('send-keys', '-t', target(), 'Enter');
    }
    if (name === 'human') {
      await until(() => calls.length > 0);
      tm('send-keys', '-t', target(), '-l', 'HUMAN_FOLLOW_UP');
      await delay(320);
      tm('send-keys', '-t', target(), 'Enter');
      await delay(200);
      unblock();
    }
    await until(() => child.exitCode !== null || child.signalCode !== null, opts.limit ?? 20000);
    const [status] = await closed;
    assert.equal(status, 0, output);
    const data = JSON.parse(readFileSync(receipt, 'utf8'));
    console.log(
      name,
      JSON.stringify({
        requests: data.usage.requests,
        cost: data.usage.usd,
        error: data.error,
        partial: data.partial,
        seconds: Math.round((Date.now() - started) / 1000),
      }),
    );
    if (name === 'cost-missing') {
      assert.ok(!data.error, data.error);
      assert.equal(data.partial, true);
    } else if (['over-budget', 'turns'].includes(name)) {
      assert.ok(data.error);
      if (name === 'turns') {
        assert.match(data.error, /request limit/i);
        assert.equal(calls.length, 1);
        assert.equal(data.usage.requests, 1);
      }
      if (name === 'over-budget') assert.match(data.error, /budget/i);
    } else {
      assert.ok(!data.error, data.error || 'Successful completion expected');
      assert.ok(!data.partial);
      assert.ok(data.usage.usd > 0);
      assert.ok(data.usage.requests > 0);
      assert.equal(terminal(), undefined);
      if (!stub) assert.ok(calls.length > 0);
      if (name === 'standard')
        assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'module.exports = 42\n');
      if (name === 'mcp') assert.ok(calls[0].tools.includes('mcp__relais__test'));
      // An open agent has the shell. Only delivery gestures are refused, and
      // the model is told why.
      if (name === 'guard') {
        assert.ok(calls[0].tools.includes('Bash') && calls[0].tools.includes('Skill'));
        assert.ok(calls.some((x) => x.refused));
      }
      if (name.startsWith('dossier')) assert.ok(calls.some((x) => x.dossier));
      if (name === 'dossier-sealed')
        assert.deepEqual(calls[0].tools.filter((x) => !x.startsWith('mcp__')).sort(), [
          'Edit',
          'Glob',
          'Grep',
          'Read',
          'Write',
        ]);
      if (name === 'tools' || name === 'mcp') {
        assert.ok(calls.some((x) => x.results));
        assert.equal(data.usage.requests, 2);
      }
      // The notice of a background task reaches the session, and the answer is
      // the one written after it.
      // The command leaves the turn before the cache expires, then one short
      // turn at a time keeps it, and the result comes as soon as there is one.
      if (name === 'long') {
        const at = calls.map((c) => c.at - calls[0].at);
        assert.ok(at[1] > 2000 && at[1] < 6000, String(at));
        assert.deepEqual(
          calls.map((c) => c.woken),
          [0, 0, 1, 2, 2],
        );
        assert.match(data.response, /^Sorted by name/);
        assert.equal(data.waits, 2);
      }
      if (['notice', 'shell', 'check', 'plain'].includes(name)) {
        assert.ok(calls.at(-1).notice);
        assert.match(
          data.response,
          name === 'plain' ? /^Sorted by name\. The tests pass\.$/ : /"summary":"OK"/,
        );
        assert.equal(data.usage.requests, calls.length);
      }
      // The tool asked for in the last request but one is refused, and the
      // session answers with the request it has left.
      if (name === 'verdict') {
        assert.equal(data.usage.requests, opts.turns);
        assert.match(data.response, /"summary":"OK"/);
      }
      if (name === 'human') {
        assert.ok(calls.some((x) => x.manual));
        assert.ok(
          calls.every((x) => x.count === 1),
          'Do not repeat the ticket in a human follow-up',
        );
        assert.equal(data.usage.requests, 2);
      }
    }
    return data;
  } catch (e) {
    console.error(output, calls);
    if (existsSync(join(conf, 'debug')))
      for (const f of readdirSync(join(conf, 'debug'), { recursive: false }).filter(
        (s) => s !== 'latest' && s.endsWith('.txt'),
      )) {
        console.error(
          readFileSync(join(conf, 'debug', f), 'utf8')
            .split('\n')
            .filter((l) => /mcp|tool(s| )|prompt/i.test(l) && l.length < 420)
            .slice(-48)
            .join('\n'),
        );
      }
    try {
      console.error(screen().slice(-1600));
    } catch {}
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      await closed;
    }
    throw e;
  } finally {
    unblock();
  }
}
try {
  if (stub) {
    const first = await run('normal');
    const next = await run('normal', { session: first.session });
    assert.equal(first.usage.usd, next.usage.usd);
    for (const role of ['patch', 'plan', 'review', 'consult']) await run('normal', { role });
    await run('cost-missing');
    await run('over-budget');
  } else {
    if (!process.argv.includes('--mcp') && !only) {
      const first = await run('tools');
      const next = await run('resume', { session: first.session });
      assert.equal(next.usage.requests, 1);
      assert.ok(Math.abs(next.usage.usd - first.usage.usd / 2) < 1e-8);
    }
    await run('mcp', { mcp: true });
    await run('guard');
    const unseen = { RELAIS_CLAUDE: silent };
    const closed = await run('cost-closed', { vars: unseen });
    if (closed) {
      // The total of a resumed session includes the runs before it.
      const next = await run('cost-closed', { vars: unseen, session: closed.session });
      assert.ok(next.usage.usd < closed.usage.usd * 1.5);
    }
    const handover = privateTask + ' The ticket is in the file ' + dossier + '. Read it whole.';
    await run('dossier', { prompt: handover });
    // Relais gives this file: no one is asked whether it may be read.
    await run('dossier-standard', { prompt: handover, context: dossier });
    await run('dossier-sealed', { prompt: handover, agents: 'sealed', context: dossier });
    await run('human');
    await run('turns', { turns: 1 });
    await run('verdict', { role: 'review', turns: 4 });
    const background = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '' };
    await run('notice', { vars: background, limit: 45000 });
    await run('shell', { vars: background, limit: 45000 });
    await run('plain', { plain: true, vars: background, limit: 45000 });
    await run('long', {
      plain: true,
      vars: { ...background, RELAIS_TEST_WARM_MS: '2500' },
      limit: 45000,
    });
    await run('check', {
      mcp: true,
      slow: 6000,
      vars: { ...background, RELAIS_TEST_WARM_MS: '2500' },
      limit: 45000,
    });
    await run('standard');
  }
} finally {
  spawnSync('tmux', ['-L', 'claude-relais', 'kill-server'], { env, cwd });
  provider.closeAllConnections();
  provider.close();
  rmSync(tmp, { recursive: true, force: true });
}
