// The two sides of the comparison, as pass.mjs expects them.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { repositories } from './cases.mjs';
import { Incident } from './pass.mjs';
import { Terminal, cleanEnv, encoded, projects } from './terminal.mjs';
import { account, between, cold, requests, total } from './usage.mjs';

export const SHOW = 'Show me the delivery.';
export const APPROVE = 'I reviewed and approve.';
// Older binaries have a single 15-minute window. Leave a minute for the reply.
const freshFor = (p) => (p.localCommit === true ? 59 : 14) * 60000;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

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
function spent(root, from, to, role) {
  const all = requests(transcriptsUnder(root));
  const window = between(all, from, to);
  const lead = (r) => !r.side && ['conversation', 'approval'].includes(role(r));
  const current = new Set(window.filter(lead).map((r) => r.session));
  const lines = {};
  for (const r of window) (lines[role(r)] ??= []).push(r);
  return {
    total: total(window),
    lines: Object.fromEntries(Object.entries(lines).map(([name, list]) => [name, total(list)])),
    paused: cold(
      all.filter((r) => current.has(r.session) && lead(r)),
      from,
    ),
    torn: all.torn,
  };
}

// The conversation stays at the same root. A delivery belongs to just one repository.
class Workspace {
  constructor({ root, scenario, model, effort }) {
    Object.assign(this, { root, scenario, model, effort });
    this.project = path.join(root, 'project');
    this.repos = repositories(root, scenario);
    this.target = 'toolshed';
    this.checkout = this.repos.toolshed;
  }
  select({ target }) {
    if (!Object.hasOwn(this.repos, target)) throw new Incident('Unknown project: ' + target);
    this.target = target;
    this.checkout = this.repos[target];
    this.siblings = this.others();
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
  constructor({ root, scenario, sockets, model, effort, session, ...timing }) {
    super({ root, scenario, model, effort });
    this.session = session;
    this.stops = path.join(root, 'stops.jsonl');
    this.terminal = new Terminal({
      name: 'plain',
      cwd: this.project,
      env: cleanEnv(),
      sockets,
      ...timing,
    });
  }
  start() {
    // What the session says as a turn ends: the commands it left in the background.
    const settings = path.join(this.root, 'settings.json');
    const file = "'" + this.stops.replaceAll("'", "'\\''") + "'";
    const command = `cat >> ${file}; echo >> ${file}`;
    fs.writeFileSync(
      settings,
      JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } }),
    );
    const known = fs.existsSync(path.join(projects(), encoded(this.project), `${this.session}.jsonl`));
    this.terminal.start(
      'claude',
      ...[known ? '--resume' : '--session-id', this.session, '--model', this.model],
      ...['--effort', this.effort, '--dangerously-skip-permissions', '--settings', settings],
    );
  }
  select(step) {
    super.select(step);
    this.mark();
  }
  say(text) {
    this.seen = this.records().length;
    return this.terminal.say(text);
  }
  records() {
    if (!fs.existsSync(this.stops)) return [];
    return fs.readFileSync(this.stops, 'utf8').split('\n').filter(Boolean);
  }
  async settle() {
    const last = await this.terminal.idle(() => {
      const records = this.records();
      if (records.length <= this.seen) return true;
      try {
        return (JSON.parse(records.at(-1)).background_tasks ?? []).length > 0;
      } catch {
        return true;
      }
    });
    // A turn that ends on a question and left the project as it was is waiting for its answer.
    const asks = /\?\s*$/.test(last.text.trim());
    return { kind: asks && !this.changed() ? 'question' : 'done' };
  }
  changed() {
    this.checkOthers();
    const now = git(this.checkout, 'rev-parse', 'HEAD') + git(this.checkout, 'status', '--porcelain');
    return now !== this.accepted;
  }
  mark() {
    this.accepted =
      git(this.checkout, 'rev-parse', 'HEAD') + git(this.checkout, 'status', '--porcelain');
  }
  async delivered(dir) {
    this.checkOthers();
    const skip = new Set(['.git', 'node_modules'].map((name) => path.join(this.checkout, name)));
    fs.cpSync(this.checkout, dir, { recursive: true, filter: (from) => !skip.has(from) });
  }
  // The work is already in the project. It is committed if the session left it uncommitted, so that
  // the next step starts from a clean state, as it does on the other side.
  async accept() {
    this.checkOthers();
    if (git(this.checkout, 'status', '--porcelain')) {
      git(this.checkout, 'add', '-A');
      git(
        this.checkout,
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'Accepted work',
      );
    }
    this.mark();
    return 0;
  }
  async usage(from, to) {
    return spent(this.root, from, to, () => 'conversation');
  }
}

const RUNNING = ['working', 'review', 'landing'];

// claude-relais: one conversation, which hands the work to agents and presents what they deliver.
export class Relais extends Workspace {
  constructor({ root, scenario, sockets, bin, model, effort, ...timing }) {
    super({ root, scenario, model, effort });
    this.bin = bin;
    this.home = path.join(root, 'state');
    this.env = cleanEnv({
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
      ...timing,
    });
    this.poll = timing.poll ?? 5000;
    this.limit = timing.limit ?? 3 * 3600e3;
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
      const tuned = ['--model', this.model, '--effort', this.effort];
      if (workspace) this.cli('tune', ...tuned);
      this.cli('init', ...scope, ...recipe, ...tuned, '--trusted', '--accept');
    }
    this.terminal.start(this.bin, resume ? '-c' : '--fresh');
  }
  say(text) {
    return this.terminal.say(text);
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
    this.reviewed = undefined;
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
  integration() {
    return git(this.checkout, 'rev-parse', 'refs/heads/relais/' + this.target + '/integration');
  }
  // The conversation is free and no ticket of this step is being worked on.
  async settle() {
    for (const end = Date.now() + this.limit; Date.now() < end; await delay(this.poll)) {
      const last = await this.terminal.idle();
      const open = this.tickets().filter((t) => !['delivered', 'retired'].includes(t.state));
      const stuck = open.find((t) => t.state === 'paused');
      if (stuck) throw new Incident(`${stuck.id} is paused: ${stuck.point?.text ?? 'no reason given'}`);
      if (open.some((t) => t.state === 'waiting')) return { kind: 'question' };
      const running = open.filter((t) => RUNNING.includes(t.state) || t.busy);
      // The conversation does this ticket itself, and a question at its end holds the checks.
      const held = running.every((t) => t.route === 'here' && t.state === 'working' && !t.busy);
      if (running.length && held && asks(last?.text ?? '')) return { kind: 'question' };
      if (running.length) continue;
      // Work in several tickets: what waits behind an approval starts once it is given.
      const pending = open.filter((t) => t.state === 'approval');
      if (pending.length && open.length > pending.length) {
        this.typed = (this.typed ?? 0) + (await this.approve(pending[0]));
        continue;
      }
      if (open.some((t) => t.state === 'open' && t.started)) continue;
      // No ticket at all, or one that was not started: the conversation asks something first.
      const idle = this.tickets().length === 0 || open.some((t) => t.state === 'open');
      return { kind: idle ? 'question' : 'done' };
    }
    throw this.terminal.incident('the tickets never settled');
  }
  // One delivery waiting for approval is judged as it would land. Otherwise the branch is.
  async delivered(dir) {
    const waiting = this.pending();
    for (const t of waiting.length > 1 ? waiting : [])
      this.typed = (this.typed ?? 0) + (await this.approve(t));
    const ticket = waiting.length === 1 ? this.proposal(waiting[0]) : undefined;
    const sha = ticket ? ticket.evidence.sha : this.integration();
    this.reviewed = { ticket, sha };
    fs.mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', sha], { cwd: this.checkout, maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
  }
  presented(ticket) {
    const topics = path.join(this.home, 'profiles', 'local', 'topics');
    if (!fs.existsSync(topics)) return false;
    return fs
      .readdirSync(topics, { recursive: true })
      .filter((name) => name.endsWith('.decision.json'))
      .map((name) => JSON.parse(fs.readFileSync(path.join(topics, name), 'utf8')))
      .some(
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
  async approvalTurn(message) {
    await this.say(message);
    const from = this.terminal.sent;
    await this.terminal.idle();
    this.approvals.push({ from, to: Date.now() });
  }
  // Approves one delivery in the conversation. Resolves to the number of messages typed.
  async approve(ticket) {
    const { id } = ticket;
    for (let typed = 0; typed < 6; ) {
      if (!this.presented(ticket)) {
        await this.approvalTurn(SHOW);
        typed += 1;
        if (!this.presented(ticket)) continue;
      }
      this.proposal(ticket);
      await this.approvalTurn(APPROVE);
      typed += 1;
      const current = this.cli('show', id).ticket;
      if (
        current.state === 'delivered' &&
        current.project === this.target &&
        current.evidence?.sha === ticket.evidence.sha
      )
        return typed;
      if (current.state !== 'approval')
        throw new Incident(`Unexpected result for ${id}: ${current.state}`);
    }
    throw this.terminal.incident(`${id} could not be approved in the conversation`);
  }
  async accept() {
    let typed = this.typed ?? 0;
    this.typed = 0;
    const pending = this.pending();
    const { ticket, sha } = this.reviewed;
    if (ticket ? pending.length !== 1 || pending[0].id !== ticket.id : pending.length)
      throw new Incident('The pending delivery changed during review');
    if (ticket) typed += await this.approve(ticket);
    this.checkOthers();
    if (this.integration() !== sha)
      throw new Incident('The integrated commit differs from the one judged');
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
    return spent(this.root, from, to, (r) => {
      if (!r.file.split(path.sep).includes(conversation)) return roles.get(r.session) ?? 'agent';
      return this.approvals.some((interval) => r.at >= interval.from && r.at < interval.to)
        ? 'approval'
        : 'conversation';
    });
  }
}
