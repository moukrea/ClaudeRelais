import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { bin } from './native.mjs';
import { suite, invoke } from './bridge.mjs';
import { front } from './rpc.mjs';
import { Client } from './http.mjs';

const { home, env, call, serve } = suite('chat');
Object.assign(process.env, env);
const { value } = await serve('board');
const client = new Client(value.profile, value.url);
const root = () => join(env.RELAIS_HOME, 'profiles', 'local');
const keyFor = (s) => createHash('sha256').update(s).digest('hex').slice(0, 20);
function topicDir(topic, cwd) {
  const folder = join(root(), 'topics', keyFor(cwd + '\n' + topic));
  mkdirSync(folder, { recursive: true });
  return folder;
}
const promptFile = (folder, id) => join(folder, keyFor(id) + '.prompt.json');
const saveScope = (folder, topic, projects, device, space) =>
  call('save', { folder, topic, projects, device, space });
const turnIntent = (text) => call('intent', { text });
const resolveScope = async (c, cwd) => call('scope', { profile: c.profile }, cwd);
const pinnedProfile = (cwd) => call('pin', {}, cwd) ?? undefined;
function leadTools(c, projects, topic, folder, delegate, session, _launch, scope, views) {
  const cwd = scope?.root || home;
  const atEnd = !!views?.atEnd;
  const data = {
    ...{ profile: c.profile, topic, folder, delegate, session, atEnd },
    scope: { ...scope, projects },
  };
  let host;
  const open = () =>
    (host ??= serve('chat', data, cwd, {
      RELAIS_TEST_OPEN: views?.path || '',
      RELAIS_NOTIFY: views?.notify || 'off',
      DISPLAY: views?.display || '',
      WAYLAND_DISPLAY: '',
    }));
  const available = call('tools', data, cwd);
  const tools = available.map(({ name, description }) => ({
    name,
    description,
    run: async (input, review) => {
      const { value } = await open();
      const result = await invoke(value, name, input, review);
      if (name === 'link' && input.action === 'confirm' && scope)
        Object.assign(scope, await resolveScope(c, cwd));
      return result;
    },
  }));
  return Object.assign(tools, { open });
}
const cmd = (cwd, ...args) => spawnSync(bin, args, { cwd, encoding: 'utf8', timeout: 15000 });
function run(cwd, ...args) {
  const child = cmd(cwd, ...args);
  assert.equal(child.status, 0, child.stderr + ' ' + args);
  return JSON.parse(child.stdout);
}
const cli = (cwd, ...args) => run(cwd, ...args, '--json');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const sandbox = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', '/bin/true']).status === 0;
function repo(cwd, mode = 'normal') {
  mkdirSync(join(cwd, 'src'), { recursive: true });
  git(cwd, 'init', '--initial-branch=main', '-q');
  writeFileSync(join(cwd, 'answer.cjs'), 'module.exports = 40\n');
  writeFileSync(join(cwd, 'mode.txt'), mode);
  git(cwd, 'add', '.');
  git(
    cwd,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=studio@example.invalid',
    'commit',
    '-qm',
    'Initial',
  );
}
const checks = [
  '--check',
  "node -e \"require('node:assert').equal(require('./answer.cjs'),42)\"",
  '--regression',
  'node --check answer.cjs',
  '--sensitive',
  'secret',
  ...(sandbox ? [] : ['--trusted', '--accept']),
];
function conversation(projects, cwd, delegate = true, scope, views) {
  const launched = randomUUID(),
    topic = 'Tests',
    folder = topicDir(topic, cwd);
  let session = launched;
  const tools = leadTools(
    client,
    projects,
    topic,
    folder,
    delegate,
    session,
    undefined,
    scope || { root: cwd },
    views,
  );
  const api = Object.fromEntries(tools.map((t) => [t.name, t.run]));
  const hook = (kind, input, preview = '', from = cwd, rpc = []) =>
    execFileSync(bin, ['__hook', kind, ...rpc], {
      cwd,
      input: JSON.stringify({ session_id: session, ...input }),
      env: {
        ...process.env,
        RELAIS_TOPIC: topic,
        RELAIS_CWD: cwd,
        RELAIS_JOURNAL: '0',
        RELAIS_PREVIEW: preview,
        RELAIS_TICKET_HINTS: delegate ? '1' : '0',
        RELAIS_FROM: from,
      },
    });
  // The decision shown last was shown that many minutes earlier.
  const age = (minutes) => {
    const file = join(folder, keyFor(session) + '.decision.json');
    const shown = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...shown, at: shown.at - minutes * 60000 }));
  };
  const say = (prompt, preview, from) => hook('prompt', { prompt }, preview, from);
  // The same message in a session whose hook reaches the conversation.
  const send = async (prompt, more = {}) => {
    const { value } = await tools.open();
    return String(hook('prompt', { prompt, ...more }, '', cwd, [value.args.at(-1)]));
  };
  // What the conversation finds again once it has been compacted.
  const compact = () => String(hook('compact', { source: 'compact' }));
  // /clear, /resume or /branch opens another session in the same window. A copy
  // sent to the background starts one too, and the window keeps its own.
  const move = (source, background = false) => {
    const seat = [join(folder, launched + '.session')];
    const reason = source === 'clear' ? 'clear' : 'resume';
    if (!background) hook('session', { hook_event_name: 'SessionEnd', reason }, '', cwd, seat);
    const session_id = randomUUID();
    hook('session', { session_id, hook_event_name: 'SessionStart', source }, '', cwd, seat);
    if (!background) session = session_id;
    return session_id;
  };
  // The conversation schedules a prompt for itself.
  const plan = (prompt) => hook('scheduled', { tool_name: 'CronCreate', tool_input: { prompt } });
  // Claude is about to edit a file. What it is told instead, if anything.
  const touch = (file, by = {}) => {
    const input = { tool_name: 'Edit', tool_input: { file_path: file }, ...by };
    const said = String(hook('astray', input));
    if (!said) return undefined;
    const { permissionDecision, permissionDecisionReason } = JSON.parse(said).hookSpecificOutput;
    assert.equal(permissionDecision, 'deny');
    return permissionDecisionReason;
  };
  // Claude is about to run a command or to use a file. The first call that names
  // the worktree of a message opens its ticket.
  const reach = async (input, tool = 'Bash', { rpc, ...by } = {}) => {
    const { value } = await tools.open();
    const kind = ['Bash', 'Read'].includes(tool) ? 'open' : 'astray';
    const tool_input = tool === 'Bash' ? { command: input } : { file_path: input };
    const call = { tool_name: tool, tool_input, ...by };
    const said = String(hook(kind, call, '', cwd, [rpc ?? value.args.at(-1)]));
    return said ? JSON.parse(said).hookSpecificOutput : undefined;
  };
  // Claude Code has finished its reply. What its Stop hook prints, if anything.
  const end = async (said, { review, tasks = [], active = false, meanwhile } = {}) => {
    const { value } = await tools.open();
    const close = review && (await front(value, review));
    try {
      const child = spawn(bin, ['__turn-end', value.args.at(-1)], {
        cwd,
        stdio: ['pipe', 'pipe', 'inherit'],
      });
      child.stdin.end(
        JSON.stringify({
          session_id: session,
          hook_event_name: 'Stop',
          stop_hook_active: active,
          last_assistant_message: said,
          background_tasks: tasks,
        }),
      );
      let out = '';
      child.stdout.on('data', (part) => (out += part));
      const closed = new Promise((resolve) => child.on('close', resolve));
      await meanwhile?.(child);
      await closed;
      return out ? JSON.parse(out) : undefined;
    } finally {
      close?.();
    }
  };
  return { api, say, send, plan, compact, move, age, touch, reach, end, folder, session };
}
// How a message that asks for work says where it begins.
const opening = /begin with: cd (\S+) # <commit title>/;
const draft = (project) => ({
  project,
  title: 'Fix the answer',
  criteria: 'Return 42',
  scope: ['answer.cjs'],
  proof: 'command',
  route: 'express',
  start: true,
});

export {
  bin,
  home,
  client,
  checks,
  sandbox,
  run,
  cli,
  cmd,
  git,
  conversation,
  draft,
  opening,
  repo,
  topicDir,
  turnIntent,
  resolveScope,
  leadTools,
  pinnedProfile,
  call,
  serve,
  keyFor,
  promptFile,
  saveScope,
  root,
  Client,
};
