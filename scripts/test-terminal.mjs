import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { terminal } from '../tests/fixtures/pty.mjs';
import { readFileSync, readdirSync, symlinkSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import xterm from '@xterm/headless';
// Exercise the installed Claude Code terminal client with a local synthetic
// provider. No credentials, real project content or personal settings are used.
const fromSpace = process.argv.includes('--workspace');
// Optional, explicitly requested by a developer running inside Jaunt. Use
// the actual terminal identity. No Jaunt credentials are copied or invented.
const jaunt = process.argv.includes('--jaunt');
const jauntEnv = Object.fromEntries(
  ['jaunt_SESSION_ID', 'JAUNT_SESSION_ID', 'jaunt_STATE', 'JAUNT_STATE']
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
);
if (jaunt)
  assert.ok(
    fromSpace && (jauntEnv.jaunt_SESSION_ID || jauntEnv.JAUNT_SESSION_ID) && jauntEnv.jaunt_STATE,
    'Run with --workspace in Jaunt',
  );
const firstRun = process.argv.includes('--first-run');
const idleCheck = fromSpace && !firstRun;
const setupMessage = fromSpace
  ? 'Link Studio and configure the shop and api projects. Show the proposed settings.'
  : 'Configure ce dépôt comme projet shop. Montre les réglages proposés.';
const confirmMessage = fromSpace ? 'Confirm this folder' : 'Je confirme ce dossier';
const taskMessage = fromSpace
  ? 'In the shop project fix price.cjs to keep zero and return null for missing prices. Run existing checks.'
  : 'Corrige price.cjs pour garder un prix nul et renvoyer null si absent. Verifie avec les tests existants.';
const defer = process.argv.includes('--defer');
// The conversation edits the worktree itself. Its reply ends, and Relais does
// the rest from the Stop hook, without another request to the model.
const here = process.argv.includes('--here');
assert.ok(!here || (!fromSpace && !firstRun));
// The person answers while the checks still run, before they saw the change.
const early = process.argv.includes('--early');
assert.ok(!early || (here && !defer));
// The words of a full review: Relais integrates as the message arrives.
const reviewed = process.argv.includes('--reviewed');
assert.ok(!reviewed || (here && defer));
const watch = process.argv.find((arg) => arg.startsWith('--watch='))?.slice(8);
if (watch !== undefined) {
  assert.ok(['1h', '5m', 'off'].includes(watch) && !firstRun && !defer && !jaunt);
  assert.ok(!fromSpace || watch !== '1h', 'Use --watch=5m or --watch=off for the workspace question');
}
let refreshes = 0;
const check =
  (early ? 'sleep 6 && ' : '') +
  "node -e \"require('node:assert/strict').equal(require('./price.cjs')(0),0)\"";
const tmp = mkdtempSync(join(tmpdir(), 'relais-tty-'));
const cwd = join(tmp, 'Studio', 'shop');
import { Client } from '../tests/fixtures/http.mjs';
const space = join(tmp, 'Studio');
const bin = join(tmp, 'bin');
const state = join(tmp, 'state');
const conf = join(tmp, 'config');
const hooks = [];
// Claude Code redraws only the cells that changed. Stripping ANSI escapes
// from the byte stream can drop unchanged letters inside a displayed diff.
const tty = new xterm.Terminal({ rows: 48, cols: 130, allowProposedApi: true, scrollback: 100 });
function screen() {
  const active = tty.buffer.active;
  return Array.from(
    { length: tty.rows },
    (_, i) => active.getLine(active.baseY + i)?.translateToString(true) ?? '',
  ).join('\n');
}
let called = 0;
let seenTerminal;
const provider = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  if (!req.url.startsWith('/v1/messages') || req.url.startsWith('/v1/messages/count')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"input_tokens":10}');
    return;
  }
  const input = JSON.parse(body);
  const names = (input.tools ?? []).map((t) => t.name);
  const history = JSON.stringify(input.messages);
  const chat = names.some((name) => name.endsWith('__draft'));
  const results = input.messages.flatMap((m) => m.content).filter((x) => x.type === 'tool_result');
  const owner = chat ? 'lead' : history.includes('RELAIS_INTERACTIVE_PRICE') ? 'patch' : 'ancillary';
  if (owner === 'patch') {
    const records = join(state, 'profiles/local/terminals');
    const row = readdirSync(records).find((k) => k.includes('-patch-'));
    if (row) seenTerminal = JSON.parse(readFileSync(join(records, row), 'utf8'));
  }
  const actions = names.filter((name) => name.startsWith('mcp__relais__'));
  if (chat) hooks.push(actions);
  let name,
    payload,
    read,
    reply =
      owner === 'patch'
        ? JSON.stringify({
            summary: 'Keep zero',
            changes: [{ path: 'price.cjs', before: 'value || null', after: 'value ?? null' }],
            assumptions: [],
          })
        : 'ready';
  if (chat && watch && fromSpace) {
    if (!history.includes('Present it once with ticket')) reply = 'FOLLOWING_READY';
    else if (!results.length) {
      name = actions.find((a) => a.endsWith('__ticket'));
      payload = { id: history.match(/R-[0-9A-F]{10}/)?.[0] };
    } else {
      const shown = JSON.stringify(results.at(-1).content);
      if (['Which format?', 'CSV', 'JSON'].every((s) => shown.includes(s))) reply = 'DECISION_READY';
    }
  } else if (chat && here) {
    const task = results.length && JSON.stringify(results[0].content);
    // The read that leaves with the draft comes back with it.
    const told = history.match(/(\S+) is its worktree/)?.[1];
    if (reviewed && results.length)
      assert.match(JSON.stringify(results.splice(1, 1)[0].content), /value \|\| null/);
    if (!results.length && history.includes('price.cjs')) {
      // With one file named, Relais already sends it with the message.
      assert.equal(!!told, reviewed);
      if (told) read = { command: `cat '${told}/price.cjs'`, description: 'Read the price' };
      name = actions.find((n) => n.endsWith('__draft'));
      payload = {
        ...{ project: 'shop', scope: ['price.cjs'], title: 'RELAIS_HERE_PRICE' },
        ...{ criteria: 'Keep zero and handle undefined', proof: 'command', route: 'here', start: true },
      };
    } else if (results.length === 1) {
      const worktree = task.match(/\\"worktree\\":\\"([^"\\]+)/)[1];
      name = 'Bash';
      payload = {
        command: `echo 'module.exports = value => value ?? null' > '${worktree}/price.cjs'`,
        description: 'Keep zero',
      };
    } else if (early && history.includes('approves nothing')) reply = 'EARLY_LEAD';
    else if (reviewed && history.includes('Relais has integrated it')) reply = 'INTEGRATED_LEAD';
    else if (results.length === 2 && history.includes('Oui')) {
      name = actions.find((n) => n.endsWith('__respond'));
      payload = { id: task.match(/R-[0-9A-F]{10}/)[0] };
    } else if (results.length === 2) reply = 'HERE_SUMMARY';
    else if (results.length === 3) reply = 'INTEGRATED_LEAD';
  } else if (chat) {
    const turn = history.includes('Oui') || history.includes('I approve');
    const tasks = results.slice(firstRun ? 2 : 0);
    const result = tasks.find((r) => JSON.stringify(r.content).includes('RELAIS_INTERACTIVE_PRICE'));
    const match = JSON.stringify(tasks).match(/R-[0-9A-F]{10}/);
    if (firstRun && !results.length && history.includes(setupMessage)) {
      name = actions.find((n) => n.endsWith('__link'));
      payload = {
        action: 'preview',
        space: 'Studio',
        projects: fromSpace
          ? [
              { folder: 'shop', check, budget: 0.5 },
              { folder: 'api', check: 'node --test', budget: 0.5 },
            ]
          : [{ project: 'shop', check, budget: 0.5 }],
      };
    } else if (
      firstRun &&
      results.length === 1 &&
      history.includes(confirmMessage) &&
      history.includes('CONFIG_CHECK')
    ) {
      name = actions.find((n) => n.endsWith('__link'));
      payload = { action: 'confirm' };
    } else if (firstRun && results.length === 1) reply = 'CONFIG_CHECK';
    else if (firstRun && results.length === 2 && !history.includes(taskMessage)) reply = 'SETUP_READY';
    else if (turn && match && !history.includes('INTEGRATED_LEAD') && tasks.length === 1) {
      name = actions.find((n) => n.endsWith('__respond'));
      payload = { id: match[0] };
    } else if (!turn && !tasks.length && history.includes('price.cjs')) {
      name = actions.find((n) => n.endsWith('__draft'));
      payload = {
        project: 'shop',
        scope: ['price.cjs'],
        title: 'RELAIS_INTERACTIVE_PRICE',
        criteria: 'Keep zero and handle undefined',
        proof: 'command',
        ...(!fromSpace && history.includes('clean source') && history.includes('value || null')
          ? { before: 'value || null', after: 'value ?? null' }
          : {}),
        route: 'express',
        start: true,
      };
    } else if (
      (turn && tasks.length >= 2) ||
      result?.content.some((part) => part.type === 'text' && /"state":\s*"delivered"/.test(part.text))
    )
      reply = 'INTEGRATED_LEAD';
    else if (watch && result && history.includes('single word Waiting')) {
      refreshes++;
      reply = 'Waiting';
    } else if (result) reply = 'REVIEW_READY';
  }
  if (++called > 24) {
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
  const use = (tool, input) => ({
    type: 'tool_use',
    id: 'toolu_' + randomUUID().replaceAll('-', ''),
    name: tool,
    input,
  });
  const blocks = name ? [use(name, payload)] : [{ type: 'text', text: reply }];
  if (read) blocks.push(use('Bash', read));
  if (!input.stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        ...start,
        content: blocks,
        ...end,
      }),
    );
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_' + randomUUID() });
  const event = (type, v) =>
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...v }) + '\n\n');
  event('message_start', { message: start });
  for (const [index, block] of blocks.entries()) {
    const text = block.type === 'text';
    event('content_block_start', {
      index,
      content_block: text ? { type: 'text', text: '' } : { ...block, input: {} },
    });
    event('content_block_delta', {
      index,
      delta: text
        ? { type: 'text_delta', text: block.text }
        : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
    });
    event('content_block_stop', { index });
  }
  event('message_delta', { delta: end, usage: { input_tokens: 100, output_tokens: 13 } });
  event('message_stop', {});
  res.end();
});
let child,
  buffer = '',
  clean = '',
  proposed = false,
  confirmed = false,
  presented = false,
  integrated = false,
  sent = false,
  answered = false;
const send = async (word) => {
  child.stdin.write(word);
  await delay(240);
  child.stdin.write('\r');
};
try {
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  mkdirSync(join(cwd, 'src'), { recursive: true });
  mkdirSync(conf);
  mkdirSync(bin);
  const native = resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais');
  symlinkSync(native, join(bin, 'claude-relais'));
  const env = {
    PATH: bin + ':' + process.env.PATH,
    HOME: tmp,
    TERM: 'xterm-256color',
    LANG: fromSpace ? 'en_US.UTF-8' : 'fr_FR.UTF-8',
    USER: process.env.USER,
    SHELL: '/bin/bash',
    CLAUDE_CONFIG_DIR: conf,
    ANTHROPIC_API_KEY: 'synthetic-local-only',
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + provider.address().port,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_AUTOUPDATER: '1',
    ENABLE_TOOL_SEARCH: 'false',
    ...(watch
      ? {
          RELAIS_REVIEW: 'chat',
          RELAIS_TEST_WARM_MS: fromSpace ? '9000' : '4000',
          CLAUDE_CODE_PROMPT_CACHE_TTL: watch === '5m' ? '5m' : '1h',
          DISABLE_PROMPT_CACHING: watch === 'off' ? '1' : '0',
          RELAIS_DESK: '0',
        }
      : { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' }),
    RELAIS_NOTIFY: 'terminal',
    RELAIS_TERMINAL: jaunt ? 'jaunt' : 'tmux',
    ...(jaunt ? jauntEnv : {}),
    TMUX_TMPDIR: tmp,
    RELAIS_HOME: state,
  };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '--initial-branch=main', '-q');
  writeFileSync(join(cwd, 'price.cjs'), 'module.exports = value => value || null\n');
  git('add', '.');
  git('-c', 'user.name=Studio', '-c', 'user.email=demo@localhost', 'commit', '-qm', 'Initial');
  writeFileSync(
    join(conf, '.claude.json'),
    JSON.stringify({
      hasCompletedOnboarding: true,
      theme: 'dark',
      customApiKeyResponses: { approved: ['synthetic-local-only'], rejected: [] },
      // The lead also receives the fixture's worktree directory via --add-dir.
      projects: {
        [cwd]: { hasTrustDialogAccepted: true },
        [space]: { hasTrustDialogAccepted: true },
        [join(state, 'profiles', 'local', 'trees')]: { hasTrustDialogAccepted: true },
      },
    }),
  );
  writeFileSync(
    join(conf, 'settings.json'),
    JSON.stringify({
      skipDangerousModePermissionPrompt: true,
      // A hook of the person, like those of other tools, still sees each reply.
      ...(here
        ? { hooks: { Stop: [{ hooks: [{ type: 'command', command: `cat >> '${tmp}/stops'` }] }] } }
        : {}),
      ...(idleCheck
        ? { statusLine: { type: 'command', command: "printf 'STUDIO_STATUS\\n'", refreshInterval: 1 } }
        : {}),
    }),
  );
  mkdirSync(state);
  writeFileSync(join(state, 'machine.json'), JSON.stringify({ dedicated: true }));
  const cli = (...args) =>
    JSON.parse(
      execFileSync(native, [...args, '--json'], {
        cwd,
        env,
        encoding: 'utf8',
      }),
    );
  if (!firstRun) {
    cli('init', space, '--space', 'Studio');
    cli('init', '--check', check, '--budget', '0.5');
  }
  if (fromSpace) {
    const api = join(space, 'api');
    mkdirSync(api);
    execFileSync('git', ['init', '-q', '--initial-branch=main'], { cwd: api, env });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Studio',
        '-c',
        'user.email=demo@localhost',
        'commit',
        '-qm',
        'Initial',
        '--allow-empty',
      ],
      { cwd: api, env },
    );
    if (!firstRun) cli('init', api, '--check', 'true');
  }
  const command = 'stty cols 130 rows 48; exec claude-relais';
  child = terminal(
    command,
    {
      cwd: fromSpace ? space : join(cwd, 'src'),
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
    process.argv.includes('--python'),
  );

  child.stderr.on('data', (d) => console.log('stderr ' + String(d).slice(0, 100)));
  child.stdout.on('data', (d) => {
    tty.write(d);
    buffer += d.toString();
    clean = buffer
      .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*?(?:\x07|\x1b\\)|[()][a-zA-Z0-9])/g, '')
      .replace(/[\x00-\x08\x0e-\x1f]/g, '')
      .replace(/ {2,}/g, ' ');
    if (d.includes('\x1b[6n')) child.stdin.write('\x1b[1;1R');
  });

  await runConversation({ cli, env, native, git });
} finally {
  if (child?.exitCode === null) {
    const exited = once(child, 'exit');
    child.stdin.write('\x03');
    await delay(500);
    child.stdin.write('\x03');
    await delay(850);
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([exited, delay(2500)]);
  }
  provider.closeAllConnections();
  provider.close();
  tty.dispose();
  // The last session may still be writing its usage.
  await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

async function runConversation({ cli, env, native, git }) {
  const topics = join(state, 'profiles/local/topics');
  const records = (suffix) =>
    readdirSync(topics, { recursive: true })
      .filter((name) => name.endsWith(suffix))
      .flatMap((name) => {
        const raw = readFileSync(join(topics, name), 'utf8').trim();
        return suffix.endsWith('.jsonl')
          ? raw
              .split('\n')
              .filter(Boolean)
              .map((s) => JSON.parse(s))
          : [JSON.parse(raw)];
      });
  const until = async (fn, diagnostic, polls = 75) => {
    for (let n = 0; n < polls && child.exitCode === null; n++) {
      if (fn()) return;
      await delay(200);
    }
    assert.fail(diagnostic + ' · ' + clean.slice(-450));
  };
  if (idleCheck) {
    // A separate client posts a decision in the second project. Without a
    // user message only the status line and the terminal alert can change.
    await until(() => screen().includes('STUDIO_STATUS'), 'The original status line must still run');
    if (watch) {
      await delay(3800);
      await send('Tell me when a decision is needed.');
      await until(() => clean.includes('FOLLOWING_READY'), 'First response');
      await delay(1200);
      assert.equal(hooks.length, 1);
    }
    const leads = hooks.length;
    const board = spawn(native, ['dashboard', '--port', '0'], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let id;
    try {
      const data = String((await once(board.stdout, 'data'))[0]);
      const url = data.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      assert.ok(url);
      const profile = JSON.parse(readFileSync(join(state, 'profiles/local/profile.json'), 'utf8'));
      const client = new Client(profile, url);
      const ticket = await client.create({
        project: 'api',
        title: 'API_EXPORT',
        topic: watch ? records('scope.json')[0].topic : 'Formats',
        criteria: 'One format',
        scope: ['src'],
        origin: 'test',
        proof: 'command',
        start: true,
      });
      const claim = await client.change(ticket, 'claim', { session: randomUUID() });
      await client.change(claim, 'ask', {
        text: 'Which format?',
        choices: ['CSV', 'JSON'],
        recommendation: 'CSV',
        audience: 'holder',
      });
      id = ticket.id;
    } finally {
      if (board.exitCode === null) {
        board.kill();
        await once(board, 'exit');
      }
    }
    if (watch) {
      if (watch !== 'off')
        await until(() => clean.includes('DECISION_READY'), 'Show the pending choices');
      await delay(13000);
      assert.equal(hooks.length, leads + (watch === 'off' ? 0 : 2));
      assert.equal(cli('show', id).ticket.state, 'waiting');
      const messages = records('messages.jsonl');
      assert.equal(messages.length, 1);
      const decisions = records('.decision.json');
      if (watch === 'off') assert.equal(decisions.length, 0);
      else {
        assert.equal(decisions.length, 1);
        assert.equal(decisions[0].id, id);
        assert.equal(decisions[0].kind, 'question');
        assert.equal(decisions[0].turn, messages[0].nonce);
      }
      console.log('Pending question', watch, 'presentations', decisions.length, 'still waiting');
      return;
    }
    await until(
      () => buffer.includes('\x1b]9;Claude Relais · Question · ' + id),
      'No out-of-turn terminal alert',
    );
    await until(
      () =>
        screen()
          .replace(/\s+/g, '')
          .includes('Inbox1·Question·' + id),
      'The idle account counter did not refresh',
    );
    assert.equal(hooks.length, leads, 'A decision must not wake the lead');
    assert.equal(buffer.split('\x1b]9;Claude Relais · Question · ' + id).length, 2);
    await until(() => {
      const current = screen().replace(/\s+/g, '');
      return current.includes('Whichformat?') && current.includes('1.CSV') && current.includes('2.JSON');
    }, 'Missing the full question and its choices in the idle terminal');
    assert.equal(hooks.length, leads, 'The terminal preview must not wake the lead');
    console.log('Idle workspace · one alert, full question and choices, no lead prompt');
  }
  for (let i = 0; i < 220 && child.exitCode === null; i++) {
    await delay(240);
    if (firstRun && !proposed && i > 13 && clean.includes('Claude Code')) {
      proposed = true;
      await send(setupMessage);
    } else if (firstRun && !confirmed && clean.includes('CONFIG_CHECK')) {
      confirmed = true;
      assert.equal(cli('projects').length, 0);
      await delay(400);
      await send(confirmMessage);
    } else if (
      !sent &&
      i > 13 &&
      clean.includes('Claude Code') &&
      (!firstRun || clean.includes('SETUP_READY'))
    ) {
      if (firstRun) {
        assert.deepEqual(
          cli('projects')
            .map((p) => p.id)
            .sort(),
          fromSpace ? ['api', 'shop'] : ['shop'],
        );
        await delay(400);
      }
      sent = true;
      await send(taskMessage + (reviewed ? ' Compare avec orders.cjs.' : ''));
    } else if (early && sent && !answered && clean.includes('HERE_SUMMARY')) {
      answered = true;
      await delay(1000);
      await send('Oui');
    } else if (early && clean.includes('EARLY_LEAD')) {
      await delay(1500);
      assert.equal(cli('status', '--all').tickets[0].state, 'approval');
      assert.equal(git('branch', '--list', 'relais/shop/integration'), '');
      assert.ok(!clean.includes('Intégrer le commit'), 'No form after they wrote');
      console.log('Interactive claude-relais · a yes sent during the checks approves nothing');
      return;
    } else if (!fromSpace && sent && !presented && screen().includes('Intégrer le commit')) {
      presented = true;
      const visible = screen().replace(/\s+/g, '');
      assert.ok(visible.includes('price.cjs:1·✓Contrôlesréussis→relais/shop/integration'));
      assert.ok(visible.includes('-module.exports=value=>value||null'));
      assert.ok(visible.includes('+module.exports=value=>value??null'), visible.slice(-600));
      assert.equal(cli('status', '--all').tickets[0].state, 'approval');
      if (!defer) {
        answered = true;
        child.stdin.write(' ');
        await delay(240);
      }
      child.stdin.write('\x1b[B');
      await delay(280);
      child.stdin.write('\r');
    } else if (
      sent &&
      !answered &&
      (here ? screen().replace(/\s+/g, '').includes('Réponds«oui»') : clean.includes('REVIEW_READY'))
    ) {
      if (defer || watch) assert.equal(cli('status', '--all').tickets[0].state, 'approval');
      if (watch) {
        const original = records('.decision.json');
        assert.equal(original.length, 1);
        if (watch === '1h') await until(() => refreshes === 4, 'Four refreshes', 300);
        await delay(10000);
        assert.equal(refreshes, watch === '1h' ? 4 : 0);
        assert.equal(hooks.length, refreshes + 2);
        assert.deepEqual(records('.decision.json'), original);
        assert.equal(records('messages.jsonl').length, 1);
        assert.equal(cli('status', '--all').tickets[0].state, 'approval');
      }
      answered = true;
      // A yes sent before anyone could read the change approves nothing.
      await delay(here ? 2000 : 370);
      await send(fromSpace ? 'I approve' : reviewed ? 'J’ai relu et je valide' : 'Oui');
    }
    if (clean.includes('INTEGRATED_LEAD')) break;
    if (here && screen().replace(/\s+/g, '').includes('intégrédansrelais/shop/integration')) {
      // Nothing may wake the model after that.
      await delay(4000);
      integrated = true;
      break;
    }
  }
  assert.ok(
    clean.includes(
      firstRun
        ? fromSpace
          ? 'Unlinked folder'
          : 'Dossier non lié'
        : fromSpace
          ? 'Workspace Studio'
          : 'Projet shop',
    ),
    'Unexpected scope',
  );
  assert.ok(
    sent && answered && (integrated || clean.includes('INTEGRATED_LEAD')),
    'An interactive conversation must finish the task',
  );
  const results = cli('status', '--all', '--project', 'shop');
  assert.equal(results.total, 1);
  assert.equal(results.tickets[0].state, 'delivered', JSON.stringify(results.tickets[0].point));
  if (watch) {
    await delay(10000);
    assert.equal(hooks.length, 4 + (watch === '1h' ? 4 : 0));
    assert.equal(records('messages.jsonl').length, 2);
    console.log('Approved in chat', watch, 'refreshes', refreshes, 'none after approval');
  } else if (here) {
    assert.ok(presented, 'Expected the form as the reply ends');
    assert.equal(integrated, !defer);
    // Draft, edit and summary, as many as without Relais plus the draft.
    assert.equal(hooks.length, reviewed ? 4 : defer ? 5 : 3);
    assert.match(readFileSync(join(tmp, 'stops'), 'utf8'), /HERE_SUMMARY/);
  } else if (!fromSpace) {
    assert.ok(presented, 'Expected compact review in the interactive client');
    assert.equal(hooks.length, (firstRun ? 4 : 0) + (defer ? 4 : 2));
  } else assert.ok(hooks.length >= 3);
  assert.equal(git('show', 'main:price.cjs'), 'module.exports = value => value || null');
  assert.equal(
    git('show', 'relais/shop/integration:price.cjs'),
    'module.exports = value => value ?? null',
  );
  if (fromSpace) {
    assert.equal(results.tickets[0].calls.patch, 1);
    assert.equal(seenTerminal?.backend, jaunt ? 'jaunt' : 'tmux');
    if (jaunt)
      assert.ok(
        seenTerminal.jaunt && seenTerminal.jaunt !== (env.jaunt_SESSION_ID || env.JAUNT_SESSION_ID),
      );
  } else {
    assert.equal(results.tickets[0].evidence.inline ?? false, !here);
    assert.equal(results.tickets[0].usage.requests, 0);
  }
  assert.equal(results.tickets[0].calls?.worker ?? 0, 0);
  assert.equal(git('status', '--porcelain'), '');
  if (watch) return;
  console.log(
    'Interactive claude-relais · ' +
      (firstRun
        ? fromSpace
          ? 'first setup and workspace'
          : 'first setup and compact review'
        : fromSpace
          ? 'workspace'
          : defer
            ? (here ? 'own worktree, ' : '') + 'defer and approve in chat'
            : here
              ? 'own worktree, approved as the reply ends'
              : 'subfolder and compact review') +
      (jaunt ? ' · Jaunt' : '') +
      ' · chat, ticket, checks and approval without CLI arguments, loopback only',
  );
}
