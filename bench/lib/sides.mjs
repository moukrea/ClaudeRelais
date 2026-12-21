// The two sides of the comparison, as pass.mjs expects them.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Incident } from './pass.mjs';
import { Terminal, cleanEnv, encoded, projects } from './terminal.mjs';
import { account, between, cold, requests, total } from './usage.mjs';

export const SHOW = 'Show me the delivery.';
export const APPROVE = 'I reviewed and approve.';
// Older binaries have a single 15-minute window. Leave a minute for the reply.
const freshFor = (p) => (p.localCommit === true ? 59 : 14) * 60000;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

// Every transcript of the folders under `root`, except those of the readers.
export function transcriptsUnder(root) {
  const prefix = encoded(root);
  const dir = projects();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name === prefix || name.startsWith(`${prefix}-`))
    .filter((name) => !name.startsWith(`${prefix}-reader`))
    .map((name) => path.join(dir, name));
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

// Claude Code alone: one session for the whole case, as a person would keep it.
export class Plain {
  constructor({ root, sockets, model, effort, session, ...timing }) {
    Object.assign(this, { root, model, effort, session });
    this.project = path.join(root, 'project');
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
    const command = `cat >> '${this.stops}'; echo >> '${this.stops}'`;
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
  // Closes the conversation. Resolves to the account of every session of the pass.
  async close(since) {
    await this.terminal.close();
    return account(transcriptsUnder(this.root), undefined, since);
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
    const now = git(this.project, 'rev-parse', 'HEAD') + git(this.project, 'status', '--porcelain');
    return now !== this.accepted;
  }
  mark() {
    this.accepted = git(this.project, 'rev-parse', 'HEAD') + git(this.project, 'status', '--porcelain');
  }
  async delivered(dir) {
    const skip = new Set(['.git', 'node_modules'].map((name) => path.join(this.project, name)));
    fs.cpSync(this.project, dir, { recursive: true, filter: (from) => !skip.has(from) });
  }
  // The work is already in the project. It is committed if the session left it uncommitted, so that
  // the next step starts from a clean state, as it does on the other side.
  async accept() {
    if (git(this.project, 'status', '--porcelain')) {
      git(this.project, 'add', '-A');
      git(this.project, '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'Accepted work');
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
export class Relais {
  constructor({ root, sockets, bin, model, effort, ...timing }) {
    Object.assign(this, { root, bin, model, effort });
    this.project = path.join(root, 'project');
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
    if (out.status !== 0) throw new Incident(`claude-relais ${args[0]}: ${out.stderr.trim()}`);
    return JSON.parse(out.stdout);
  }
  start() {
    const resume = fs.existsSync(this.home) && this.terminal.transcript();
    if (!fs.existsSync(this.home)) {
      fs.mkdirSync(this.home, { mode: 0o700 });
      // Both sides work without permission prompts. This store is thrown away with the pass.
      const machine = { dedicated: true, label: 'Bench' };
      fs.writeFileSync(path.join(this.home, 'machine.json'), JSON.stringify(machine));
      const recipe = ['--project', 'toolshed', '--check', 'npm test', '--regression', 'npm test'];
      const tuned = ['--model', this.model, '--effort', this.effort];
      this.cli('init', ...recipe, ...tuned, '--trusted', '--accept');
    }
    this.terminal.start(this.bin, resume ? '-c' : '--fresh');
  }
  // Closes the conversation. Resolves to the account of every session of the pass.
  async close(since) {
    await this.terminal.close();
    return account(transcriptsUnder(this.root), undefined, since);
  }
  say(text) {
    return this.terminal.say(text);
  }
  tickets() {
    return this.cli('status', '--all').tickets.filter((t) => !this.done?.has(t.id));
  }
  mark() {
    this.done = new Set(this.cli('status', '--all').tickets.map((t) => t.id));
  }
  pending() {
    return this.tickets().filter((t) => t.state === 'approval');
  }
  // The conversation is free and no ticket of this step is being worked on.
  async settle() {
    for (const end = Date.now() + this.limit; Date.now() < end; await delay(this.poll)) {
      await this.terminal.idle();
      const open = this.tickets().filter((t) => !['delivered', 'retired'].includes(t.state));
      const stuck = open.find((t) => t.state === 'paused');
      if (stuck) throw new Incident(`${stuck.id} is paused: ${stuck.point?.text ?? 'no reason given'}`);
      if (open.some((t) => t.state === 'waiting')) return { kind: 'question' };
      if (open.some((t) => RUNNING.includes(t.state) || t.busy)) continue;
      // Work in several tickets: what waits behind an approval starts once it is given.
      if (this.pending().length && open.length > this.pending().length) {
        this.typed = (this.typed ?? 0) + (await this.approve(this.pending()[0]));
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
    const sha =
      waiting.length === 1
        ? this.cli('show', waiting[0].id).ticket.evidence.sha
        : git(this.project, 'rev-parse', 'refs/heads/relais/toolshed/integration');
    fs.mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', sha], { cwd: this.project, maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
  }
  presented(id) {
    const topics = path.join(this.home, 'profiles', 'local', 'topics');
    if (!fs.existsSync(topics)) return false;
    return fs
      .readdirSync(topics, { recursive: true })
      .filter((name) => name.endsWith('.decision.json'))
      .map((name) => JSON.parse(fs.readFileSync(path.join(topics, name), 'utf8')))
      .some(
        (p) =>
          p.id === id &&
          p.kind === 'delivery' &&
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
  async approve({ id }) {
    for (let typed = 0; typed < 6; ) {
      if (!this.presented(id)) {
        await this.approvalTurn(SHOW);
        typed += 1;
        if (!this.presented(id)) continue;
      }
      await this.approvalTurn(APPROVE);
      typed += 1;
      if (this.cli('show', id).ticket.state !== 'approval') return typed;
    }
    throw this.terminal.incident(`${id} could not be approved in the conversation`);
  }
  async accept() {
    let typed = this.typed ?? 0;
    this.typed = 0;
    for (const t of this.pending()) typed += await this.approve(t);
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
