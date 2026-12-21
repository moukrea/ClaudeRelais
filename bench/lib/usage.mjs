// What a piece of work cost, read from the transcripts Claude Code keeps:
// one request per message identifier, at list prices. Both sides of a
// comparison are read the same way, whatever tool started the sessions.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { PRICES, priceOf, usd } from './prices.mjs';

// Every transcript under the given files and folders, sub-agents included:
// what they asked the model was paid for like the rest.
export function transcripts(paths) {
  const found = [];
  const walk = (path) => {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name));
    else if (stat.isFile() && path.endsWith('.jsonl')) found.push(path);
  };
  for (const path of paths) walk(path);
  return found;
}

// A transcript repeats a message while it streams: the last line seen for an
// identifier carries its final count. A line cut short by a session still
// writing is skipped, and counted.
export function requests(paths) {
  const seen = new Map();
  let torn = 0;
  for (const file of transcripts(paths)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.includes('"assistant"')) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        torn++;
        continue;
      }
      const message = row.message;
      const u = message?.usage;
      if (row.type !== 'assistant' || !u || !message.id || message.model === '<synthetic>') continue;
      const split = u.cache_creation;
      const before = seen.get(message.id);
      seen.set(message.id, {
        id: message.id,
        at: before?.at ?? Date.parse(row.timestamp),
        session: row.sessionId,
        file,
        model: message.model,
        side: row.isSidechain === true,
        input: u.input_tokens ?? 0,
        // Without the split, what was written is counted at the five-minute price.
        write5: split ? (split.ephemeral_5m_input_tokens ?? 0) : (u.cache_creation_input_tokens ?? 0),
        write60: split?.ephemeral_1h_input_tokens ?? 0,
        read: u.cache_read_input_tokens ?? 0,
        output: Math.max(u.output_tokens ?? 0, before?.output ?? 0),
      });
    }
  }
  const list = [...seen.values()].sort((a, b) => a.at - b.at);
  return Object.assign(list, { torn });
}

const context = (r) => r.input + r.write5 + r.write60 + r.read;

// Totals of a set of requests. `peak` is the largest context one request
// carried; `first` and `last` are the contexts at both ends, in order of time.
export function total(list, prices = PRICES) {
  const sum = { requests: list.length, input: 0, write5: 0, write60: 0, read: 0, output: 0, usd: 0 };
  for (const r of list) {
    for (const k of ['input', 'write5', 'write60', 'read', 'output']) sum[k] += r[k];
    sum.usd += usd(r, prices);
  }
  return {
    ...sum,
    peak: list.reduce((max, r) => Math.max(max, context(r)), 0),
    first: list.length ? context(list[0]) : 0,
    last: list.length ? context(list.at(-1)) : 0,
  };
}

// What Claude Code itself counted. It writes that account in the transcript as a session closes, and
// it holds what no transcript line shows: the request that summarises a conversation at a compaction.
// `unseen` is the difference, and `open` the sessions that have written no account since their last
// request: until they close, nobody can say what they are missing.
export function account(paths, prices = PRICES, since = -Infinity) {
  // The same checkout can be used again after archiving a pass. Include only
  // sessions active in this pass, with their entire closing account.
  const allRequests = requests(paths);
  const active = new Set(allRequests.filter((r) => r.at >= since).map((r) => r.session));
  const sessions = new Map();
  const of = (id) => {
    if (!sessions.has(id)) sessions.set(id, { counted: 0, closed: undefined });
    return sessions.get(id);
  };
  for (const file of transcripts(paths)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const closing = line.includes('"cost-state"');
      if (!closing && !line.includes('"assistant"')) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      // A session taken up again goes on from its earlier account: the last one holds everything.
      if (row.type === 'cost-state' && row.totalCostUSD >= 0)
        of(row.sessionId).closed = row.totalCostUSD;
      else if (row.type === 'assistant' && !row.isSidechain && row.message?.model !== '<synthetic>')
        of(row.sessionId).closed = undefined;
    }
  }
  for (const r of allRequests)
    if (since === -Infinity || active.has(r.session)) of(r.session).counted += usd(r, prices);
  const all = [...sessions].filter(([id]) => since === -Infinity || active.has(id)).map(([, s]) => s);
  const closed = all.filter((s) => s.closed !== undefined);
  return {
    usd: closed.reduce((sum, s) => sum + s.closed, 0),
    unseen: closed.reduce((sum, s) => sum + s.closed - s.counted, 0),
    open: all.length - closed.length,
  };
}

export const between = (list, from, to) => list.filter((r) => r.at >= from && r.at < to);

// What a pause longer than the cache lasts would have added before a step:
// the context the session carried is written again at the one-hour price
// instead of being read. Computed, never measured.
export function cold(list, at, prices = PRICES) {
  const before = list.filter((r) => r.at < at && !r.side).at(-1);
  if (!before) return 0;
  const p = priceOf(before.model, prices);
  return (context(before) * (p.write60 - p.read)) / 1e6;
}

// A pass run with a cache of five minutes, priced as if the conversation had the one hour Claude Code
// gives a subscriber. What was written again after a silence shorter than an hour would have been read.
// `pauses` are the moments the person came back after a long time: there, the context is written again
// in both cases. `kept(r)` tells the sessions whose cache would not change: the agents of Relais ask
// for five minutes themselves, and so do sub-agents. Without `waits`, only `pauses` empty the cache: the
// hours a pass spends on the other side, or waiting for a calm machine, are nobody's. Computed, never
// measured.
export function asHour(list, { pauses = [], kept = () => false, waits = true } = {}) {
  const last = new Map();
  return list.map((r) => {
    if (r.side || kept(r)) return r;
    const before = last.get(r.session);
    last.set(r.session, r);
    const written = r.write5 + r.write60;
    const held = before ? context(before) : 0;
    const away = !before || (waits && r.at - before.at >= 3600e3);
    const back = before && pauses.some((at) => before.at < at && at <= r.at);
    // A context that shrank was summarised: what it holds is new.
    const still = !away && !back && context(r) >= held;
    const again = still ? Math.min(written, Math.max(0, held - r.read)) : 0;
    return { ...r, write5: 0, write60: written - again, read: r.read + again };
  });
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...{ from: { type: 'string' }, to: { type: 'string' }, json: { type: 'boolean' } },
      ...{ hour: { type: 'boolean' }, pause: { type: 'string', multiple: true, default: [] } },
      ...{ kept: { type: 'string', multiple: true, default: [] }, steady: { type: 'boolean' } },
    },
  });
  if (!positionals.length) {
    console.error(
      'Usage: node bench/lib/usage.mjs <transcript or folder>… [--from ISO] [--to ISO] [--json]' +
        '\n  --hour  priced as with one hour of cache. --pause ISO, once for each return after a long' +
        '\n          time. --kept TEXT, part of the path of the sessions that keep their five minutes.' +
        '\n          --steady, only the given pauses count: the waits of the measurement itself do not',
    );
    process.exit(2);
  }
  const read = requests(positionals);
  const pauses = values.pause.map((at) => Date.parse(at));
  if (pauses.some(Number.isNaN)) throw new Error('--pause wants a date such as 2026-01-31T10:00:00Z');
  const kept = (r) => values.kept.some((part) => r.file.includes(part));
  // Over the whole pass, before any window: a silence is seen from the request that precedes it.
  const all = values.hour
    ? Object.assign(asHour(read, { pauses, kept, waits: !values.steady }), { torn: read.torn })
    : read;
  const from = values.from ? Date.parse(values.from) : -Infinity;
  const to = values.to ? Date.parse(values.to) : Infinity;
  const own = account(positionals);
  const sum = { ...total(between(all, from, to)), torn: all.torn, account: own };
  if (values.json) return console.log(JSON.stringify(sum));
  console.log(
    `${sum.requests} requests · $${sum.usd.toFixed(3)} · output ${sum.output} · written ${sum.write5 + sum.write60}` +
      ` (1 h: ${sum.write60}) · read ${sum.read} · context ${sum.first} → ${sum.last}, peak ${sum.peak}` +
      (sum.torn ? ` · ${sum.torn} unreadable line(s) skipped` : '') +
      `\nWhole sessions, by Claude Code's own account: $${own.usd.toFixed(3)}, of which $${own.unseen.toFixed(3)}` +
      ` in no transcript line (compactions)` +
      (own.open ? ` · ${own.open} session(s) still open, not in it` : ''),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
