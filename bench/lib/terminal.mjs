// One interactive Claude Code session in a private tmux server, typed into as a person would, and
// watched through the transcript it keeps. It never answers a dialog: that is left to a person.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Incident } from './pass.mjs';

// Where Claude Code keeps the transcripts of a folder, and of every folder below it.
export const projects = () =>
  path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
export const encoded = (dir) => path.resolve(dir).replace(/[^A-Za-z0-9]/g, '-');

// Stand in for the commands that open a page.
const programs = path.join(import.meta.dirname, 'programs');

// The environment of the person's shell, without what a surrounding session left in it, and
// without a way to their browser.
export function cleanEnv(more = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) =>
        !/^(RELAIS_|jaunt_|TMUX|CLAUDECODE$|CLAUDE_CODE_(ENTRYPOINT|SESSION|CHILD|SSE|EFFORT|TMP))/i.test(
          k,
        ),
    ),
  );
  return { ...env, PATH: `${programs}:${env.PATH}`, DISABLE_AUTOUPDATER: '1', ...more };
}

const quote = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;

// tmux reads an argument that ends in a semicolon as the end of its command and drops the
// semicolon, even with -l; a backslash before it keeps it as text.
export const literal = (part) => (part.endsWith(';') ? `${part.slice(0, -1)}\\;` : part);

// The conversation prompt sits between rules. A choice can carry the same
// marker, and a previous prompt can remain visible above a dialog.
export function waiting(screen) {
  const lines = screen.split('\n').filter((l) => l.trim());
  const choice = lines.findLastIndex((l) => /^\s*[│|]?\s*[❯>](\s|$)/.test(l));
  if (choice > 0 && /^\s*[╭─]─{9,}/.test(lines[choice - 1])) {
    // A modal can cover a prompt that is still in the pane's scrollback.
    const below = lines.slice(choice + 1);
    const edge = /^\s*[╰─]─{9,}/;
    // Claude Code can suggest "yes, fix both" there. Only its prompt has a
    // no-break space after the marker and its rule on the next line.
    const input = /❯\u00a0/.test(lines[choice]) && edge.test(below[0] ?? '');
    if (
      !below.some((l) => edge.test(l)) ||
      (!input && /^\s*[│|]?\s*[❯>]\s*(?:\d+[.)]\s+|yes,?\s|no,?\s)/i.test(lines[choice])) ||
      /enter to confirm|esc to cancel|trust this folder\?/i.test(below.join('\n'))
    )
      return 'dialog';
    return 'prompt';
  }
  if (choice !== -1 || /trust (this|the files)|enter to confirm|Yes, I accept/i.test(screen))
    return 'dialog';
  return undefined;
}

// Some clients keep the slash-command menu open even after /exit is complete.
// Only close() may submit that selection. Other sends still stop at the menu.
function exitReady(screen) {
  const lines = screen
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const at = lines.findLastIndex((s) => /^❯\s+\/exit$/.test(s));
  if (at < 1 || !/^─{10,}/.test(lines[at - 1]) || !/^─{10,}/.test(lines[at + 1])) return false;
  if (waiting(screen) === 'prompt')
    return !lines.slice(at + 2).some((s) => /^[│|]?\s*[❯>](\s|$)/.test(s));
  const [selected, ...others] = lines.slice(at + 2);
  return (
    /^❯\s+\/exit\s+Exit the CLI$/.test(selected) && others.every((s) => /^\/[\w-]+\s{2,}\S/.test(s))
  );
}

// What Claude Code asks on its way out while a command is still open. The runner has waited for all
// that ends: only a command that never does is left.
const stops = (screen) =>
  /Background work is running/.test(screen) && /^\s*❯\s+1\. Exit and stop tasks\s*$/m.test(screen);

// The last thing a transcript says about its own turn: 'ended' when the model has finished and
// nothing was typed or returned since, and when that was.
export function turn(file) {
  let last = { ended: false, at: 0, text: '' };
  if (!file || !fs.existsSync(file)) return last;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    // A hook answered the message by itself: the turn is over and no request was sent.
    if (row.type === 'system' && row.promptSubmitEnding?.ending?.kind === 'stopped_by_hook') {
      last = { ...last, ended: true, at: Date.parse(row.timestamp) };
      continue;
    }
    if (
      row.isSidechain ||
      row.isMeta ||
      row.isCompactSummary ||
      row.isVisibleInTranscriptOnly ||
      !['user', 'assistant'].includes(row.type)
    )
      continue;
    const said = row.message?.content;
    const text =
      typeof said === 'string'
        ? said
        : (said ?? [])
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n');
    // Tool results also have type "user". They continue the turn without
    // replacing the message whose text the runner needs to verify.
    const typed =
      row.type === 'user' &&
      text.trim() &&
      !(Array.isArray(said) && said.some((b) => b.type === 'tool_result'));
    last = {
      ended: row.type === 'assistant' && ['end_turn', 'stop_sequence'].includes(row.message.stop_reason),
      failed: !!row.isApiErrorMessage,
      at: Date.parse(row.timestamp),
      text,
      typed: typed ? Date.parse(row.timestamp) : last.typed,
      said: typed ? text : last.said,
    };
  }
  return last;
}

export class Terminal {
  constructor({ name, cwd, env, sockets, since = 0, quiet = 25000, limit = 3 * 3600e3, steady = 8000 }) {
    Object.assign(this, { name, cwd, quiet, limit, since, sent: 0, rows: 50, asking: 0, steady });
    this.env = { ...env, TMUX_TMPDIR: sockets };
  }
  tmux(...args) {
    return spawnSync('tmux', args, { cwd: this.cwd, env: this.env, encoding: 'utf8' });
  }
  alive() {
    return this.tmux('has-session', '-t', `=${this.name}`).status === 0;
  }
  start(command, ...args) {
    if (this.alive()) return;
    const line = ['exec', quote(command), ...args.map(quote)].join(' ');
    execFileSync(
      'tmux',
      ['new-session', '-d', '-s', this.name, '-x', '180', '-y', String(this.rows), '-c', this.cwd, line],
      { cwd: this.cwd, env: this.env },
    );
  }
  // Leaves as a person would: Claude Code writes what the session cost as it closes.
  // On a loaded machine that took more than half a minute.
  async close(patience = 120000) {
    if (!this.alive()) return;
    if (!exitReady(this.screen())) {
      this.type('-l', '--', '/exit');
      await delay(700);
    }
    // A loaded machine takes its time to show what was typed.
    this.#write(['Enter'], exitReady, Math.max(20, this.steady / 40));
    // Nothing else will be typed. While the client is exiting it can print
    // a resume hint below the old menu before tmux removes the pane.
    const end = Date.now() + patience;
    for (let asked = false; this.alive() && Date.now() < end; await delay(250)) {
      if (asked || !stops(this.screen())) continue;
      asked = true;
      this.#write(['Enter'], stops);
    }
    if (!this.alive()) return;
    const screen = this.screen();
    if (waiting(screen) === 'dialog' && !exitReady(screen))
      throw this.incident('a person has to finish closing the session');
    throw this.incident('the session did not close');
  }
  stop() {
    this.tmux('kill-session', '-t', `=${this.name}`);
  }
  screen() {
    return this.tmux('capture-pane', '-p', '-t', `=${this.name}:`).stdout ?? '';
  }
  // Check again just before every write, including a newline, a retry, or /exit.
  // A dialog can appear after ready() has seen the conversation prompt.
  type(...keys) {
    this.#write(keys, (screen) => waiting(screen) === 'prompt');
  }
  #write(keys, ready, tries = 20) {
    // A screen caught halfway through a redraw shows no prompt either.
    for (let left = tries; !ready(this.screen()); left--) {
      if (!left) throw this.incident('no conversation prompt, leaving the session for a person');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
    if (this.tmux('send-keys', '-t', `=${this.name}:`, ...keys).status !== 0)
      throw this.incident('the session did not receive the keys');
  }
  attach() {
    return `TMUX_TMPDIR=${this.env.TMUX_TMPDIR} tmux attach -t ${this.name}`;
  }
  // A dialog stays until somebody answers it. A tall message on its way from the
  // prompt to the conversation can look like one for a moment. In a session
  // that nobody watches, Claude Code refuses some commands by itself after two
  // minutes, and goes on.
  asks() {
    const screen = this.screen();
    const settles = /will automatically block this request in \d/i.test(screen);
    if (settles || waiting(screen) !== 'dialog') this.asking = 0;
    else this.asking ||= Date.now();
    return this.asking > 0 && Date.now() - this.asking >= this.steady;
  }
  incident(what) {
    const shown = this.screen()
      .split('\n')
      .filter((l) => l.trim())
      .slice(-12)
      .join('\n');
    return new Incident(`${what}\n${shown}\n\nLook at the session: ${this.attach()}`);
  }
  // The transcript of the conversation in this folder: the one written to last.
  transcript() {
    const dir = path.join(projects(), encoded(this.cwd));
    if (!fs.existsSync(dir)) return undefined;
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => path.join(dir, f))
      .filter((f) => fs.statSync(f).mtimeMs >= this.since)
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  }
  // Waits for the prompt. A dialog (trust, permissions, sign-in) is the person's to answer.
  async ready(patience = 60000) {
    for (const end = Date.now() + patience; Date.now() < end; await delay(500)) {
      if (!this.alive()) throw new Incident(`the session "${this.name}" ended as it started`);
      const state = waiting(this.screen());
      if (state === 'prompt') return;
      if (state === 'dialog') break;
    }
    throw this.incident('the session shows no prompt: a person has to answer what it asks');
  }
  // Waits until the screen shows what was just typed. On a loaded machine the keys would otherwise
  // reach Claude Code all at once, which is how it recognises a paste.
  async shows(part, patience = 90000) {
    const bare = (text) => text.replace(/[\s│|]/g, '');
    const end = bare(part).slice(-20);
    for (const until = Date.now() + patience; Date.now() < until; await delay(40))
      if (bare(this.screen()).includes(end)) return;
    throw this.incident('what is typed does not show in the session');
  }
  // A message taller than the window pushes the prompt out of it, and with it the only sign that the
  // session takes the next key. The window grows then, and only then.
  fit(text) {
    const lines = text.split('\n').map((line) => Math.ceil((line.length + 1) / 170));
    const rows = lines.reduce((sum, n) => sum + n, 25);
    if (rows <= this.rows) return;
    this.rows = rows;
    this.tmux('resize-window', '-t', `=${this.name}:`, '-y', String(rows));
  }
  // Types one message. The lines of a message are typed with a line feed between them, not pasted:
  // Claude Code marks pasted text as coming from somewhere else.
  async say(text) {
    this.fit(text.trim());
    await this.ready();
    this.sent = Date.now();
    for (const [i, line] of text.trim().split('\n').entries()) {
      if (i) this.type('C-j');
      for (let at = 0; at < line.length; at += 80) {
        const part = line.slice(at, at + 80);
        this.type('-l', '--', literal(part));
        await this.shows(part);
      }
    }
    await delay(700);
    this.type('Enter');
    // Once submitted, a delayed transcript is never a reason to press Enter
    // again. The exact message must appear before the pass can count it, and it
    // waits for the prompt hook, which may take a minute to integrate a commit.
    for (const end = Date.now() + 90000; Date.now() < end; await delay(250)) {
      if (this.asks()) throw this.incident('the session is waiting for a person');
      const last = turn(this.transcript());
      if ((last.typed ?? 0) < this.sent - 1000) continue;
      if (/<pasted_content\b/.test(last.said))
        throw this.incident('the message was typed but Claude Code took it for pasted text');
      if (last.said.trim().replaceAll('\r\n', '\n') !== text.trim().replaceAll('\r\n', '\n'))
        throw this.incident('the recorded message differs from what was typed');
      return;
    }
    throw this.incident('the message was typed but the session never took it');
  }
  // The turn has ended, `busy` sees nothing still running, and the transcript has been quiet.
  async idle(busy = () => false) {
    const end = Date.now() + this.limit;
    for (; Date.now() < end; await delay(1000)) {
      if (!this.alive()) throw new Incident(`the session "${this.name}" has ended`);
      if (this.asks()) throw this.incident('the session is waiting for a person');
      const file = this.transcript();
      const last = turn(file);
      if (!last.ended || last.at < this.sent - 1000) continue;
      if (Date.now() - fs.statSync(file).mtimeMs < this.quiet) continue;
      // No Stop hook follows a request that failed for good.
      if (last.failed) throw this.incident('the last request failed and the session stopped');
      if (!busy(last)) return last;
    }
    throw this.incident(`no end after ${Math.round(this.limit / 60000)} minutes`);
  }
}
