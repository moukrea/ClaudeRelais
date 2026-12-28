// The two sides of the comparison, as pass.mjs expects them.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { repositories } from './cases.mjs';
import { Incident } from './pass.mjs';
import { Terminal, cleanEnv, encoded, projects } from './terminal.mjs';
import { account, between, cold, events, requests, total } from './usage.mjs';

export const SHOW = 'Show me the delivery.';
export const APPROVE = 'I reviewed and approve.';
export const REFRESH = 'Refresh the base and run the checks again.';
// What a person types on the launch command. Nothing, for what Claude Code would choose by itself.
export const choice = ({ model, effort }) => [
  ...(model && model !== 'native' ? ['--model', model] : []),
  ...(effort && effort !== 'native' ? ['--effort', effort] : []),
];
// The person's plugins, all turned off, as Relais does unless its recipe keeps some.
function mutedPlugins() {
  const file = path.join(path.dirname(projects()), 'settings.json');
  const own = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return Object.fromEntries(Object.keys(own.enabledPlugins ?? {}).map((name) => [name, false]));
}
// Older binaries have a single 15-minute window. Leave a minute for the reply.
const freshFor = (p) => (p.localCommit === true ? 59 : 14) * 60000;
// How long nothing is written before a command still open counts as one that never ends.
const FORGOTTEN = 15 * 60000;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const contains = (cwd, sha, older) =>
  spawnSync('git', ['merge-base', '--is-ancestor', older, sha], { cwd }).status === 0;
// A build or a test may remove a file while Git reads the folder: read it again a moment later.
function addAll(cwd, env) {
  for (let left = 10; ; left--) {
    const { status, stderr } = spawnSync('git', ['add', '-A'], { cwd, env, encoding: 'utf8' });
    if (status === 0) return;
    if (!left) throw Error('git add -A in ' + cwd + ': ' + stderr);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
  }
}
// The tree of a checkout as it stands on disk, committed or not. The index is left alone.
function snapshot(cwd) {
  const index = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-index-')), 'index');
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    execFileSync('git', ['read-tree', 'HEAD'], { cwd, env });
    addAll(cwd, env);
    return execFileSync('git', ['write-tree'], { cwd, env, encoding: 'utf8' }).trim();
  } finally {
    fs.rmSync(path.dirname(index), { recursive: true, force: true });
  }
}

// A question in the last paragraph, its options included, as Relais reads it.
export function asks(said) {
  const lines = said
    .trim()
    .replace(/```[^]*?(?:```|$)|`[^`\n]*`/g, 'x')
    .split('\n');
  const option = /^\s*(?:[-*•+]|\d{1,2}[.)]|[A-Za-z][.)])\s+\S|^\s{2,}\S|^\s*$/;
  const last = Math.max(
    0,
    lines.findLastIndex((line) => !option.test(line)),
  );
  const first = lines.slice(0, last).findLastIndex((line) => !line.trim()) + 1;
  return /[?？](?:[^\w=&/.?#%+-]|$)/.test(lines.slice(first).join('\n'));
}
// The readers count against the budget but stay out of side-by-side comparisons.
export function transcriptsUnder(root, { readers = false } = {}) {
  const prefix = encoded(root);
  const dir = projects();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name === prefix || name.startsWith(`${prefix}-`))
    .filter((name) => readers || !name.startsWith(`${prefix}-reader-`))
    .map((name) => path.join(dir, name));
}

export function since(state) {
  return (
    state.begun ??
    Math.min(state.steps[0]?.from ?? Infinity, state.incidents[0]?.since ?? Infinity, Date.now())
  );
}

// Attempts interrupted before a step could be recorded and the independent
// reader also use quota. Previous sessions in a reused checkout do not.
export function expenses(root, state) {
  const start = since(state);
  const paths = transcriptsUnder(root, { readers: true });
  const billed = total(requests(paths).filter((r) => r.at >= start)).usd;
  const extra = Math.max(0, account(paths, undefined, start).unseen);
  const saved = state.steps.reduce((sum, s) => sum + s.usage.total.usd, 0);
  const floor = saved + Math.max(0, state.account?.unseen ?? 0);
  return Math.max(billed + extra, floor, state.spentUsd ?? 0);
}

// What was spent in a window, in total and by line. `role` names the line of a request; `paused` is
// what a pause of more than an hour before the window would have added. Computed, never measured.
// `models` counts the requests of each line by the model and effort that answered, `compactions` the
// summaries of each line, `woken` the requests of the turns nobody typed for, by cause, and `moves`
// the times Claude Code went on with another account.
function spent(root, from, to, role) {
  const paths = transcriptsUnder(root);
  const all = requests(paths);
  const { compactions, moves, woken } = events(paths);
  const window = between(all, from, to);
  const lead = (r) => !r.side && ['conversation', 'approval'].includes(role(r));
  const current = new Set(window.filter(lead).map((r) => r.session));
  const group = (list, key) => {
    const groups = {};
    for (const r of list) (groups[key(r)] ??= []).push(r);
    return Object.entries(groups);
  };
  const lines = group(window, role);
  const ran = (r) => `${r.model} · ${r.effort ?? '?'}`;
  return {
    total: total(window),
    lines: Object.fromEntries(lines.map(([name, list]) => [name, total(list)])),
    models: Object.fromEntries(
      lines.map(([name, list]) => [
        name,
        Object.fromEntries(group(list, ran).map(([key, some]) => [key, some.length])),
      ]),
    ),
    compactions: Object.fromEntries(
      group(between(compactions, from, to), role).map(([name, list]) => [name, list.length]),
    ),
    woken: Object.fromEntries(
      group(
        window.filter((r) => woken.has(r.id)),
        (r) => woken.get(r.id),
      ).map(([cause, list]) => [cause, { requests: list.length, usd: total(list).usd }]),
    ),
    paused: cold(
      all.filter((r) => current.has(r.session) && lead(r)),
      from,
    ),
    moves: between(moves, from, to).length,
    torn: all.torn,
  };
}

// The conversation stays at the same root. A delivery belongs to just one repository.
class Workspace {
  constructor({ root, scenario, model, effort, window, extensions }) {
    Object.assign(this, { root, scenario, model, effort, window, extensions });
    this.project = path.join(root, 'project');
    this.repos = repositories(root, scenario);
    this.target = 'toolshed';
    this.checkout = this.repos.toolshed;
    this.origin = path.join(root, 'origin.git');
    this.forgotten = new Set();
  }
  // Read by Claude Code on one side, and by Relais for its conversation on the other. Without
  // extensions its own memory goes too: kept online for some folders and in files for others, it
  // adds 13,000 or 1,000 tokens to every request, whatever the side.
  sharedEnv() {
    return {
      ...(this.window && { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(this.window) }),
      ...(this.extensions === 'none' && { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }),
    };
  }
  select({ target }) {
    if (!Object.hasOwn(this.repos, target)) throw new Incident('Unknown project: ' + target);
    this.target = target;
    this.checkout = this.repos[target];
    this.siblings = this.others();
    this.remote = this.refs();
    this.reviewed = undefined;
  }
  refs() {
    if (!fs.existsSync(this.origin)) return undefined;
    const list = git(this.origin, 'for-each-ref', '--format=%(refname:short) %(objectname)');
    return Object.fromEntries(list.split('\n').map((line) => line.split(' ')));
  }
  // What a message can change. A state seen before it was typed is not a change.
  state() {
    return [git(this.checkout, 'rev-parse', 'HEAD') + snapshot(this.checkout)];
  }
  changed() {
    this.checkOthers();
    return this.state().some((each) => !this.before.includes(each));
  }
  say(text) {
    this.before = this.state();
    return this.terminal.say(text);
  }
  // How long ago the session or one of its agents last wrote.
  silence() {
    const files = transcriptsUnder(this.root).flatMap((dir) =>
      fs
        .readdirSync(dir, { recursive: true })
        .filter((name) => name.endsWith('.jsonl'))
        .map((name) => fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.mtimeMs ?? 0),
    );
    return files.length ? Date.now() - Math.max(...files) : 0;
  }
  // What is left in the background is waited for: its end opens another turn. A command that never
  // ends, such as a `cat` that reads the keyboard, is left there, as a person would leave it.
  waits(tasks) {
    const open = tasks.filter((id) => !this.forgotten.has(id));
    if (!open.length) return false;
    if (this.silence() < FORGOTTEN) return true;
    for (const id of open) this.forgotten.add(id);
    console.log(`Left in the background, it never ends: ${open.join(', ')}`);
    return false;
  }
  outcome(text) {
    const changed = this.changed();
    // A reply that ends on a question and left the project as it was is waiting for its answer.
    return { kind: changed ? 'done' : asks(text) ? 'question' : 'idle', text, changed };
  }
  // The branches of the remote that moved during the step, and whether one of them holds all of it.
  pushed() {
    const now = this.refs();
    if (!now) return undefined;
    const moved = Object.keys(now).filter((name) => now[name] !== this.remote?.[name]);
    const whole = (name) => git(this.origin, 'rev-parse', `${name}^{tree}`) === this.accepted;
    return { moved, complete: moved.some(whole) };
  }
  // The work is already in the project. It is committed if the session left it uncommitted, so that
  // the next step starts from a clean state, as it does on the other side.
  commit() {
    if (!git(this.checkout, 'status', '--porcelain')) return;
    git(this.checkout, 'add', '-A');
    const quiet = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false'];
    git(this.checkout, ...quiet, 'commit', '-qm', 'Accepted work');
  }
  others() {
    return Object.entries(this.repos)
      .filter(([name]) => name !== this.target)
      .map(([name, dir]) => {
        if (git(dir, 'status', '--porcelain'))
          throw new Incident(`Unexpected edits in ${name} while working in ${this.target}`);
        return [
          git(dir, 'rev-parse', 'HEAD'),
          git(dir, 'branch', '--show-current'),
          git(dir, 'for-each-ref', '--format=%(refname)=%(objectname)', 'refs/heads'),
        ].join('\n');
      })
      .join('\n');
  }
  checkOthers() {
    if (this.siblings !== undefined && this.siblings !== this.others())
      throw new Incident(`Another repository changed while working in ${this.target}`);
  }
  async close(since) {
    await this.terminal.close();
    return account(transcriptsUnder(this.root), undefined, since);
  }
}

// Claude Code alone: one session for the whole case, as a person would keep it.
export class Plain extends Workspace {
  constructor({ sockets, session, ...options }) {
    super(options);
    this.session = session;
    this.stops = path.join(this.root, 'stops.jsonl');
    this.terminal = new Terminal({
      name: 'plain',
      cwd: this.project,
      env: cleanEnv(this.sharedEnv()),
      sockets,
      ...options,
    });
  }
  start() {
    // What the session says as a turn ends: the commands it left in the background.
    const settings = path.join(this.root, 'settings.json');
    const file = "'" + this.stops.replaceAll("'", "'\\''") + "'";
    const command = `cat >> ${file}; echo >> ${file}`;
    const alone = this.extensions === 'none';
    fs.writeFileSync(
      settings,
      JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] },
        ...(alone && { enabledPlugins: mutedPlugins() }),
      }),
    );
    const known = fs.existsSync(path.join(projects(), encoded(this.project), `${this.session}.jsonl`));
    this.terminal.start(
      'claude',
      ...[known ? '--resume' : '--session-id', this.session, ...choice(this)],
      ...['--dangerously-skip-permissions', '--settings', settings],
      ...(alone ? ['--strict-mcp-config'] : []),
    );
  }
  select(step) {
    super.select(step);
    this.before = this.state();
  }
  mark() {}
  say(text) {
    this.seen = this.records().length;
    return super.say(text);
  }
  records() {
    if (!fs.existsSync(this.stops)) return [];
    return fs.readFileSync(this.stops, 'utf8').split('\n').filter(Boolean);
  }
  async settle() {
    const { text } = await this.terminal.idle(() => {
      const records = this.records();
      if (records.length <= this.seen) return true;
      try {
        return this.waits((JSON.parse(records.at(-1)).background_tasks ?? []).map((task) => task.id));
      } catch {
        return true;
      }
    });
    return this.outcome(text);
  }
  async delivered(dir) {
    this.checkOthers();
    const skip = new Set(['.git', 'node_modules'].map((name) => path.join(this.checkout, name)));
    fs.cpSync(this.checkout, dir, { recursive: true, filter: (from) => !skip.has(from) });
  }
  async accept() {
    this.checkOthers();
    this.commit();
    this.accepted = git(this.checkout, 'rev-parse', 'HEAD^{tree}');
    return 0;
  }
  async usage(from, to) {
    return spent(this.root, from, to, (r) => (r.side ? 'subagent' : 'conversation'));
  }
}

const RUNNING = ['working', 'review', 'landing'];

// claude-relais: one conversation, which hands the work to agents and presents what they deliver.
export class Relais extends Workspace {
  constructor({ sockets, bin, approval, ...options }) {
    super(options);
    this.bin = bin;
    this.approval = approval;
    this.home = path.join(this.root, 'state');
    this.env = cleanEnv({
      ...this.sharedEnv(),
      RELAIS_HOME: this.home,
      RELAIS_PROFILE: 'local',
      RELAIS_LANG: 'en',
      RELAIS_TERMINAL: 'tmux',
      RELAIS_DESK: '0',
      RELAIS_NOTIFY: 'off',
      RELAIS_QUESTIONS: 'terminal',
      // This protocol measures chat approvals. A person alone may answer a form.
      RELAIS_REVIEW: 'chat',
      TMUX_TMPDIR: sockets,
    });
    this.terminal = new Terminal({
      name: 'relais',
      cwd: this.project,
      env: this.env,
      sockets,
      ...options,
    });
    this.poll = options.poll ?? 5000;
    this.limit = options.limit ?? 3 * 3600e3;
    this.patience = options.patience ?? 180e3;
    this.approvals = [];
  }
  cli(...args) {
    const out = spawnSync(this.bin, [...args, '--json'], {
      cwd: this.project,
      env: this.env,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (out.status !== 0)
      throw new Incident(`claude-relais ${args[0]}: ${out.error?.message ?? out.stderr.trim()}`);
    return JSON.parse(out.stdout);
  }
  start() {
    const resume = fs.existsSync(this.home) && this.terminal.transcript();
    if (!fs.existsSync(this.home)) {
      fs.mkdirSync(this.home, { mode: 0o700 });
      // Both sides work without permission prompts. This store is thrown away with the pass.
      const machine = { dedicated: true, label: 'Bench' };
      fs.writeFileSync(path.join(this.home, 'machine.json'), JSON.stringify(machine));
      const workspace = this.scenario === 'multi';
      const scope = workspace
        ? ['--space', 'Bench', '--discover', '--apply']
        : ['--project', 'toolshed'];
      const recipe = ['--check', 'npm test', '--regression', 'npm test'];
      const window = String(this.window);
      const tuned = [
        ...choice(this),
        ...(this.window ? ['--lead-window', window, '--worker-window', window] : []),
      ];
      if (workspace && tuned.length) this.cli('tune', ...tuned);
      this.cli('init', ...scope, ...recipe, ...tuned, '--trusted', '--accept');
    }
    this.terminal.start(this.bin, resume ? '-c' : '--fresh', ...choice(this));
  }
  all() {
    const page = this.cli('status', '--all', '--limit', '100');
    if (page.total > page.tickets.length) throw new Incident('Incomplete ticket list');
    return page.tickets;
  }
  tickets() {
    this.checkOthers();
    const tickets = this.all().filter((t) => !this.done?.has(t.id));
    const wrong = tickets.find((t) => t.project !== this.target);
    if (wrong) throw new Incident(`${wrong.id} belongs to ${wrong.project}, expected ${this.target}`);
    return tickets;
  }
  mark() {
    this.done = new Set(
      this.all()
        .filter((t) => ['delivered', 'retired'].includes(t.state))
        .map((t) => t.id),
    );
  }
  state() {
    const shas = this.tickets().map((t) => t.evidence?.sha);
    return [...super.state(), this.integration(), ...shas.filter(Boolean)];
  }
  pending() {
    return this.tickets().filter((t) => t.state === 'approval');
  }
  // The revision and commit must survive the time spent by the judge and the reader.
  proposal(ticket) {
    this.checkOthers();
    const current = this.cli('show', ticket.id).ticket;
    if (
      ticket.project !== this.target ||
      current.project !== this.target ||
      current.id !== ticket.id ||
      current.state !== 'approval' ||
      current.rev !== ticket.rev ||
      !/^[0-9a-f]{40,64}$/.test(current.evidence?.sha) ||
      current.evidence.sha !== ticket.evidence?.sha
    )
      throw new Incident(`Unexpected or changed delivery for ${ticket.id} in ${this.target}`);
    return current;
  }
  // Nothing was delivered yet when there is no such branch: the project is what the checkout holds.
  integration() {
    const ref = 'refs/heads/relais/' + this.target + '/integration';
    const args = ['rev-parse', '--verify', '--quiet', ref];
    const found = spawnSync('git', args, { cwd: this.checkout, encoding: 'utf8' });
    return found.stdout.trim() || git(this.checkout, 'rev-parse', 'HEAD');
  }
  // The delivery, with what the conversation edited or committed in the checkout itself: Relais
  // brings both together at the next work, and a person asked for both.
  whole(sha) {
    const head = git(this.checkout, 'rev-parse', 'HEAD');
    const tree = snapshot(this.checkout);
    const clean = tree === git(this.checkout, 'rev-parse', 'HEAD^{tree}');
    if (clean && contains(this.checkout, sha, head))
      return git(this.checkout, 'rev-parse', sha + '^{tree}');
    const own = clean ? head : git(this.checkout, 'commit-tree', tree, '-p', head, '-m', 'Checkout');
    const args = ['merge-tree', '--write-tree', sha, own];
    const merged = spawnSync('git', args, { cwd: this.checkout, encoding: 'utf8' });
    if (merged.status !== 0)
      throw new Incident(`The delivery and the edits of the checkout conflict in ${this.target}`);
    return merged.stdout.split('\n')[0];
  }
  // What Relais wrote down about the conversation, by the end of the file name.
  notes(suffix) {
    const topics = path.join(this.home, 'profiles', 'local', 'topics');
    if (!fs.existsSync(topics)) return [];
    return fs
      .readdirSync(topics, { recursive: true })
      .filter((name) => name.endsWith(suffix))
      .map((name) => JSON.parse(fs.readFileSync(path.join(topics, name), 'utf8')));
  }
  // The conversation is free, it left nothing in the background, and no ticket is being worked on.
  async settle() {
    let still = {};
    for (const end = Date.now() + this.limit; Date.now() < end; await delay(this.poll)) {
      const last = await this.terminal.idle();
      const text = last?.text ?? '';
      if (this.waits(this.notes('.tasks.json').flat())) continue;
      const open = this.tickets().filter((t) => !['delivered', 'retired'].includes(t.state));
      // Work stopped on request, or held after a review, is left there. Anything else is a failure.
      const stuck = open.find(
        (t) => t.state === 'paused' && ![undefined, 'pause'].includes(t.point?.kind),
      );
      if (stuck) throw new Incident(`${stuck.id} is paused: ${stuck.point.text}`);
      if (open.some((t) => t.state === 'waiting'))
        return { ...this.outcome(text), kind: 'question', open: true };
      const running = open.filter((t) => RUNNING.includes(t.state));
      // The conversation does this ticket itself, and a question at its end holds the checks.
      const held = running.every((t) => t.route === 'here' && t.state === 'working' && !t.busy);
      if (running.length && held && asks(text))
        return { ...this.outcome(text), kind: 'question', open: true };
      if (running.length && !held) continue;
      // Work in several tickets: what waits behind an approval starts once it is given.
      const queued = open.filter((t) => (t.state === 'open' ? t.started : t.resumeRequested));
      const pending = open.filter((t) => t.state === 'approval');
      if (!running.length && queued.length && pending.length) {
        this.typed = (this.typed ?? 0) + (await this.approve(pending[0], pending.length));
        continue;
      }
      if (!running.length && !queued.length) return this.outcome(text);
      // Left in the hands of a conversation that has stopped, or behind work that never started.
      const seen = JSON.stringify([last?.at, open.map((t) => [t.id, t.rev])]);
      if (seen !== still.seen) still = { seen, at: Date.now() };
      if (Date.now() - still.at >= this.patience) return this.outcome(text);
    }
    throw this.terminal.incident('the tickets never settled');
  }
  // One delivery waiting for approval is judged as it would land. Otherwise the branch is.
  async delivered(dir) {
    const waiting = this.pending();
    for (const t of waiting.length > 1 ? waiting : [])
      this.typed = (this.typed ?? 0) + (await this.approve(t, waiting.length));
    const ticket = waiting.length === 1 ? this.proposal(waiting[0]) : undefined;
    const sha = ticket ? ticket.evidence.sha : this.integration();
    const tree = this.whole(sha);
    this.reviewed = { ticket, tree };
    fs.mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', tree], { cwd: this.checkout, maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
  }
  decision(ticket) {
    return this.notes('.decision.json').find(
      (p) =>
        p.id === ticket.id &&
        p.rev === ticket.rev &&
        p.sha === ticket.evidence.sha &&
        p.kind === 'delivery' &&
        p.delivery === 'integration' &&
        !p.report &&
        !p.remote &&
        !p.push &&
        p.at > Math.max(this.terminal.sent, Date.now() - freshFor(p)) &&
        p.at <= Date.now(),
    );
  }
  presented(ticket) {
    return !!this.decision(ticket);
  }
  // The one sentence for every pass, or what this delivery asks for: on the screen, or in what
  // Relais noted when a long delivery has pushed it out of sight.
  words(ticket) {
    if (this.approval !== 'screen') return APPROVE;
    const screen = this.terminal.screen().replace(/[\s│|]+/g, ' ');
    const asked = [...screen.matchAll(/reply “(yes|I reviewed and approve)”/gi)].at(-1);
    return asked?.[1] ?? (this.decision(ticket)?.manual ? APPROVE : 'yes');
  }
  // Nobody reads a delivery at once, and Relais takes no answer that fast.
  async read() {
    const shown = this.notes('.decision.json').map((p) => p.at ?? 0);
    const left = Math.max(0, ...shown) + 2000 - Date.now();
    if (left > 0) await delay(Math.min(2000, left));
  }
  async say(text) {
    await this.read();
    return super.say(text);
  }
  async approvalTurn(message) {
    await this.read();
    await this.terminal.say(message);
    const from = this.terminal.sent;
    await this.terminal.idle();
    this.approvals.push({ from, to: Date.now() });
  }
  // The ticket, once nothing runs on it any more.
  async rested(id) {
    for (const end = Date.now() + this.limit; Date.now() < end; await delay(this.poll)) {
      const { ticket } = this.cli('show', id);
      if (!RUNNING.includes(ticket.state) && !ticket.resumeRequested) return ticket;
      await this.terminal.idle();
    }
    throw this.terminal.incident(`${id} never settled`);
  }
  // The project moved on after the checks of this delivery: another one was integrated, or a commit
  // made in the checkout.
  behind(ticket) {
    const bases = [this.integration(), git(this.checkout, 'rev-parse', 'HEAD')];
    return bases.some((base) => !contains(this.checkout, ticket.evidence.sha, base));
  }
  // Approves one delivery in the conversation. Resolves to the number of messages typed. Relais
  // refuses one that is behind: it is brought up to date with the person's agreement, checked again
  // and shown again, and this has to be approved too. Among several, it is asked for by its name.
  async approve(ticket, among = 1) {
    const { id } = ticket;
    for (let typed = 0; typed < 10; ) {
      if (!this.presented(ticket)) {
        await this.approvalTurn(among > 1 ? SHOW.replace('.', ` of ${id}.`) : SHOW);
        typed += 1;
        if (!this.presented(ticket)) {
          // Left behind by another one, it was checked again and is a new commit.
          ticket = await this.rested(id);
          if (ticket.state === 'approval') continue;
          throw new Incident(`${id} waits for no approval: ${ticket.state}`);
        }
      }
      this.proposal(ticket);
      await this.approvalTurn(this.words(ticket));
      typed += 1;
      let current = await this.rested(id);
      if (current.state === 'approval' && current.rev === ticket.rev && this.behind(ticket)) {
        const offered = () =>
          this.notes('.decision.json').some((p) => p.id === id && p.operation?.name === 'recheck');
        for (const words of offered() ? ['yes'] : [REFRESH, 'yes']) {
          await this.approvalTurn(words);
          typed += 1;
        }
        current = await this.rested(id);
      }
      if (
        current.state === 'delivered' &&
        current.project === this.target &&
        current.evidence?.sha === ticket.evidence.sha
      )
        return typed;
      if (current.state !== 'approval')
        throw new Incident(`Unexpected result for ${id}: ${current.state}`);
      ticket = current;
    }
    throw this.terminal.incident(`${id} could not be approved in the conversation`);
  }
  // A request that follows a delivery nobody has answered yet: the person takes it first.
  async clear() {
    let typed = 0;
    const waiting = this.pending();
    for (const ticket of waiting) typed += await this.approve(ticket, waiting.length);
    return typed;
  }
  async accept() {
    let typed = this.typed ?? 0;
    this.typed = 0;
    const pending = this.pending();
    const { ticket, tree } = this.reviewed;
    if (ticket ? pending.length !== 1 || pending[0].id !== ticket.id : pending.length)
      throw new Incident('The pending delivery changed during review');
    if (ticket) typed += await this.approve(ticket);
    this.checkOthers();
    if (this.whole(this.integration()) !== tree)
      throw new Incident('The integrated commit differs from the one judged');
    this.commit();
    this.accepted = tree;
    this.mark();
    return typed;
  }
  async usage(from, to) {
    const jobs = path.join(this.home, 'profiles', 'local', 'jobs');
    const roles = new Map();
    for (const name of fs.existsSync(jobs) ? fs.readdirSync(jobs) : []) {
      const file = path.join(jobs, name, 'runs.jsonl');
      if (!fs.existsSync(file)) continue;
      for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        const run = JSON.parse(line);
        roles.set(run.session, run.role === 'review' ? 'review' : 'agent');
      }
    }
    const conversation = encoded(this.project);
    const found = spent(this.root, from, to, (r) => {
      if (!r.file.split(path.sep).includes(conversation)) return roles.get(r.session) ?? 'agent';
      if (r.side) return 'subagent';
      return this.approvals.some((interval) => r.at >= interval.from && r.at < interval.to)
        ? 'approval'
        : 'conversation';
    });
    // An approval that Relais settles by itself sends no request. It is known to cost nothing.
    if (this.approvals.some((interval) => interval.from >= from && interval.from < to))
      found.lines.approval ??= total([]);
    return found;
  }
}
