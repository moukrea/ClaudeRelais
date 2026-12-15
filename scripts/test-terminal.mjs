import { createServer } from 'node:http';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import {
  readFileSync,
  readdirSync,
  symlinkSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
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
const check = "node -e \"require('node:assert/strict').equal(require('./price.cjs')(0),0)\"";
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
    reply =
      owner === 'patch'
        ? JSON.stringify({
            summary: 'Keep zero',
            changes: [{ path: 'price.cjs', before: 'value || null', after: 'value ?? null' }],
            assumptions: [],
          })
        : 'ready';
  if (chat) {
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
      (result && JSON.stringify(result.content).includes('approved this exact diff'))
    )
      reply = 'INTEGRATED_LEAD';
    else if (result) reply = 'REVIEW_READY';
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
let child,
  buffer = '',
  clean = '',
  proposed = false,
  confirmed = false,
  presented = false,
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
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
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
      projects: { [cwd]: { hasTrustDialogAccepted: true }, [space]: { hasTrustDialogAccepted: true } },
    }),
  );
  writeFileSync(
    join(conf, 'settings.json'),
    JSON.stringify({
      skipDangerousModePermissionPrompt: true,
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
  const script =
    !process.argv.includes('--python') && spawnSync('script', ['--version'], { env }).status === 0;
  const program = script ? 'script' : 'python3';
  const ttyArgs = script
    ? ['-qefc', command, '/dev/null']
    : [
        '-I',
        '-c',
        'import os,pty,sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(["/bin/bash","-c",sys.argv[1]])))',
        command,
      ];
  assert.ok(
    script || spawnSync('python3', ['--version'], { env }).status === 0,
    'Install script (util-linux) or Python 3 to run the interactive test.',
  );
  child = spawn(program, ttyArgs, {
    cwd: fromSpace ? space : join(cwd, 'src'),
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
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

  if (idleCheck) {
    // Nothing is typed. An independent API client commits a decision in
    // the second project while the actual Claude Code terminal is idle.
    const until = async (fn, diagnostic) => {
      for (let n = 0; n < 75 && child.exitCode === null; n++) {
        if (fn()) return;
        await delay(200);
      }
      assert.fail(diagnostic + ' · ' + clean.slice(-450));
    };
    await until(() => screen().includes('STUDIO_STATUS'), 'The original status line must still run');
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
        topic: 'Formats',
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
      await send(taskMessage);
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
    } else if (sent && !answered && clean.includes('REVIEW_READY')) {
      if (defer) assert.equal(cli('status', '--all').tickets[0].state, 'approval');
      answered = true;
      await delay(370);
      await send(fromSpace ? 'I approve' : 'Oui');
    }
    if (clean.includes('INTEGRATED_LEAD')) break;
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
    sent && answered && clean.includes('INTEGRATED_LEAD'),
    'An interactive conversation must finish the task',
  );
  const results = cli('status', '--all', '--project', 'shop');
  assert.equal(results.total, 1);
  assert.equal(results.tickets[0].state, 'delivered', JSON.stringify(results.tickets[0].point));
  if (!fromSpace) {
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
    assert.equal(results.tickets[0].evidence.inline, true);
    assert.equal(results.tickets[0].usage.requests, 0);
  }
  assert.equal(results.tickets[0].calls?.worker ?? 0, 0);
  assert.equal(git('status', '--porcelain'), '');
  console.log(
    'Interactive claude-relais · ' +
      (firstRun
        ? fromSpace
          ? 'first setup and workspace'
          : 'first setup and compact review'
        : fromSpace
          ? 'workspace'
          : defer
            ? 'defer and approve in chat'
            : 'subfolder and compact review') +
      (jaunt ? ' · Jaunt' : '') +
      ' · chat, ticket, checks and approval without CLI arguments, loopback only',
  );
} finally {
  if (child?.exitCode === null) {
    child.stdin.write('\x03');
    await delay(500);
    child.stdin.write('\x03');
    await delay(850);
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), delay(550)]);
  }
  provider.closeAllConnections();
  provider.close();
  tty.dispose();
  rmSync(tmp, { recursive: true, force: true });
}
