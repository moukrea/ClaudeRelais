import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { account, asHour, between, cold, events, requests, total } from '../lib/usage.mjs';
import { priceOf, usd } from '../lib/prices.mjs';

const line = (id, at, usage, more = {}) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: at,
    sessionId: 's1',
    message: { id, model: 'claude-opus-5-5', usage },
    ...more,
  });

function transcript(lines, name = 'session.jsonl') {
  const dir = mkdtempSync(join(tmpdir(), 'bench-usage-'));
  mkdirSync(join(dir, 'nested'));
  writeFileSync(join(dir, 'nested', name), lines.join('\n') + '\n');
  return dir;
}

test('A request is counted once, at its final count', () => {
  const dir = transcript([
    // The same message while it streams: the output grows, the input does not.
    line('m1', '2026-01-01T10:00:00Z', {
      input_tokens: 2,
      cache_read_input_tokens: 1000,
      output_tokens: 5,
    }),
    line('m1', '2026-01-01T10:00:02Z', {
      input_tokens: 2,
      cache_read_input_tokens: 1000,
      output_tokens: 80,
    }),
    JSON.stringify({ type: 'user', timestamp: '2026-01-01T10:00:03Z', message: { content: 'Next' } }),
    // Written to the cache for five minutes and for one hour.
    line('m2', '2026-01-01T10:05:00Z', {
      input_tokens: 3,
      cache_creation_input_tokens: 500,
      cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 300 },
      cache_read_input_tokens: 1080,
      output_tokens: 40,
    }),
    // What Claude Code says to itself is no request.
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-01-01T10:06:00Z',
      message: { id: 'm3', model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0 } },
    }),
    // A line the session was still writing.
    '{"type":"assistant","timestamp":"2026-01-01T10:07:00Z","message":{"id":"m4","usa',
  ]);
  const all = requests([dir]);
  assert.deepEqual(
    all.map((r) => [r.id, r.output]),
    [
      ['m1', 80],
      ['m2', 40],
    ],
  );
  assert.equal(all.torn, 1);
  const sum = total(all);
  assert.deepEqual(
    [sum.requests, sum.input, sum.write5, sum.write60, sum.read, sum.output],
    [2, 5, 200, 300, 2080, 120],
  );
  // 5 at $4, 200 at $5, 300 at $8, 2080 at $0.20 and 120 at $20, per million.
  assert.equal(sum.usd.toFixed(6), ((20 + 1000 + 2400 + 416 + 2400) / 1e6).toFixed(6));
  assert.deepEqual([sum.first, sum.last, sum.peak], [1002, 1583, 1583]);
  // A step is a window of time.
  const step = between(all, Date.parse('2026-01-01T10:01:00Z'), Date.parse('2026-01-01T11:00:00Z'));
  assert.deepEqual(
    step.map((r) => r.id),
    ['m2'],
  );
});

test('A sub-agent is paid for like the rest, but carries no context of the session', () => {
  const dir = transcript([
    line('m1', '2026-01-01T10:00:00Z', {
      input_tokens: 0,
      cache_read_input_tokens: 90000,
      output_tokens: 10,
    }),
    line(
      'a1',
      '2026-01-01T10:00:30Z',
      { input_tokens: 0, cache_creation_input_tokens: 4000, output_tokens: 10 },
      { isSidechain: true },
    ),
  ]);
  const all = requests([dir]);
  assert.equal(total(all).requests, 2);
  // Without the split, what was written counts at the five-minute price.
  assert.equal(all[1].write5, 4000);
  // After a long pause the session writes again what it carried: 90,000 tokens
  // at the one-hour price instead of the reading price.
  const at = Date.parse('2026-01-01T12:00:00Z');
  assert.equal(cold(all, at).toFixed(4), ((90000 * (8 - 0.2)) / 1e6).toFixed(4));
  assert.equal(cold(all, Date.parse('2026-01-01T09:00:00Z')), 0);
});

test('A model without a list price is refused, a dated one is recognised', () => {
  assert.equal(priceOf('claude-opus-5-5-20261101').output, 20);
  assert.equal(priceOf('claude-opus-5-5[1m]').read, 0.2);
  assert.throws(() => priceOf('some-other-model'), /No list price/);
  const dir = transcript([
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-01-01T10:00:00Z',
      message: { id: 'x', model: 'some-other-model', usage: { input_tokens: 1, output_tokens: 1 } },
    }),
  ]);
  assert.throws(() => total(requests([dir])), /No list price/);
});

test("What no transcript line shows is read from Claude Code's own account", () => {
  const million = { input_tokens: 0, output_tokens: 1e6 };
  const closing = (usd, session = 's1') =>
    JSON.stringify({ type: 'cost-state', sessionId: session, totalCostUSD: usd });
  const one = total(requests([transcript([line('m1', '2026-01-01T10:00:00Z', million)])])).usd;
  // Closed, taken up again, compacted, closed: the last account holds everything.
  const closed = transcript([
    line('m1', '2026-01-01T10:00:00Z', million),
    closing(one),
    line('m2', '2026-01-01T11:00:00Z', million),
    closing(2 * one + 1.5),
  ]);
  const own = account([closed]);
  assert.ok(Math.abs(own.unseen - 1.5) < 1e-9 && Math.abs(own.usd - 2 * one - 1.5) < 1e-9);
  assert.equal(own.open, 0);
  // Suggested replies are there as well, on the side that keeps them.
  const reader = fileURLToPath(new URL('../lib/usage.mjs', import.meta.url));
  const told = execFileSync(process.execPath, [reader, closed], { encoding: 'utf8' });
  assert.match(told, /\$1\.500 in no transcript line \(suggested replies, compactions\)/);
  // Taken up again and not closed since: its earlier account says nothing of the rest.
  const open = transcript([
    line('m1', '2026-01-01T10:00:00Z', million),
    closing(one),
    line('m2', '2026-01-01T11:00:00Z', million),
  ]);
  assert.deepEqual(account([open]), { usd: 0, unseen: 0, open: 1 });
});

test('A pass with five minutes of cache is priced again as with one hour', () => {
  const minute = 60000;
  const ask = (at, read, write5, more = {}) => ({
    ...{ id: String(at), at: at * minute, session: 'one', model: 'claude-opus-5-5', side: false },
    ...{ input: 0, write5, write60: 0, read, output: 10, ...more },
  });
  const list = [
    ask(0, 0, 1000),
    ask(1, 1000, 200),
    // Twelve minutes of tests: all of it written again, 100 tokens of it new.
    ask(13, 0, 1300),
    // The person comes back after a long time.
    ask(30, 0, 1400),
    // The conversation was summarised.
    ask(31, 0, 300),
    ask(40, 0, 500, { session: 'agent' }),
    ask(41, 0, 700, { side: true }),
  ];
  const hour = asHour(list, { pauses: [29 * minute], kept: (r) => r.session === 'agent' });
  assert.deepEqual(
    hour.map((r) => [r.read, r.write5, r.write60]),
    [
      [0, 0, 1000],
      [1000, 0, 200],
      [1200, 0, 100],
      [0, 0, 1400],
      [0, 0, 300],
      [0, 500, 0],
      [0, 700, 0],
    ],
  );
});

test('The waits of the measurement itself do not empty the cache', () => {
  const ask = (at, read, write5) => ({
    ...{ id: String(at), at: at * 60000, session: 'one', model: 'claude-opus-5-5', side: false },
    ...{ input: 0, write5, write60: 0, read, output: 10 },
  });
  // Two hours on the other side, then a step that starts cold.
  const list = [ask(0, 0, 1000), ask(120, 0, 1100)];
  const written = (o) => asHour(list, o).map((r) => r.write60);
  assert.deepEqual(written({}), [1000, 1100]);
  assert.deepEqual(written({ waits: false }), [1000, 100]);
  assert.deepEqual(written({ waits: false, pauses: [119 * 60000] }), [1000, 1100]);
});

test('Closing accounts from earlier sessions under the same folder stay out of a new pass', () => {
  const closed = (sessionId, totalCostUSD) =>
    JSON.stringify({ type: 'cost-state', sessionId, totalCostUSD });
  const dir = transcript([
    line('old', '2026-01-01T10:00:00Z', { input_tokens: 1000 }),
    closed('s1', 3),
    line('new', '2026-01-01T11:00:00Z', { input_tokens: 1000 }, { sessionId: 's2' }),
    closed('s2', 0.01),
  ]);
  assert.equal(account([dir]).usd, 3.01);
  const recent = account([dir], undefined, Date.parse('2026-01-01T10:59:00Z'));
  assert.equal(recent.usd, 0.01);
  assert.equal(recent.unseen, 0.006);
  assert.equal(recent.open, 0);
});

test('A long prompt moves its own request, and only that one, to the higher prices', () => {
  const ask = { model: 'claude-haiku-5-5', input: 0, write5: 0, write60: 0, read: 0, output: 1e6 };
  assert.equal(usd({ ...ask, read: 100_000 }).toFixed(4), '0.5010');
  // Cached or not, everything the prompt holds counts towards the threshold.
  assert.equal(usd({ ...ask, read: 100_000, input: 1 }).toFixed(4), '2.5050');
  assert.equal(usd({ ...ask, output: 0, write5: 200_000 }).toFixed(4), '0.1250');
  assert.equal(usd({ ...ask, output: 0, write60: 200_000 }).toFixed(4), '0.2000');
  assert.equal(usd({ ...ask, model: 'claude-opus-5-5', read: 200_000 }).toFixed(2), '20.04');
  const pause = (read) => [{ ...ask, at: 0, read }];
  assert.equal(cold(pause(100_000), 2 * 3600e3).toFixed(4), '0.0190');
  assert.equal(cold(pause(200_000), 2 * 3600e3).toFixed(4), '0.1900');
  for (const [model, input, output] of [
    ['claude-opus-5-6', 4, 20],
    ['claude-sonnet-5-6', 2, 10],
    ['claude-sonnet-5-5', 2, 10],
    ['claude-fable-5-2', 8, 40],
  ]) {
    const p = priceOf(model);
    assert.deepEqual([p.input, p.write5, p.write60, p.output], [input, input * 1.25, input * 2, output]);
  }
});

test('The agents of a workflow are found under their session, and a copied conversation is paid once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-usage-'));
  const agents = join(dir, 's1', 'subagents');
  mkdirSync(join(agents, 'workflows', 'wf_1'), { recursive: true });
  const used = { input_tokens: 10, output_tokens: 1 };
  const mine = { isSidechain: true, agentId: 'a', effort: 'low' };
  const main = line('m1', '2026-01-01T10:00:00Z', used, { effort: 'high' });
  const copy = line('m1', '2026-01-01T10:00:00Z', used, mine);
  const typed = JSON.stringify({ type: 'user', message: { content: 'Look at both.' } });
  writeFileSync(join(dir, 's1.jsonl'), typed + '\n' + main);
  // A forked agent starts from the rows of its conversation.
  writeFileSync(
    join(agents, 'agent-1.jsonl'),
    [copy, line('a1', '2026-01-01T10:01:00Z', used, mine)].join('\n'),
  );
  writeFileSync(
    join(agents, 'workflows', 'wf_1', 'agent-2.jsonl'),
    line('a2', '2026-01-01T10:02:00Z', used, mine),
  );
  writeFileSync(
    join(agents, 'workflows', 'wf_1', 'journal.jsonl'),
    JSON.stringify({ type: 'result', agentId: '2', result: { text: 'done "assistant"' } }),
  );
  assert.deepEqual(
    requests([dir]).map((r) => [r.id, r.side, r.effort]),
    [
      ['m1', false, 'high'],
      ['a1', true, 'low'],
      ['a2', true, 'low'],
    ],
  );
  assert.equal(events([dir]).woken.size, 0);
});

test('Compactions are counted, and so are the requests of turns nobody typed for', () => {
  const said = (content, more) => JSON.stringify({ type: 'user', message: { content }, ...more });
  const used = { input_tokens: 1, output_tokens: 1 };
  let clock = 0;
  const reply = (id, stop_reason = 'end_turn') =>
    JSON.stringify({
      type: 'assistant',
      timestamp: `2026-01-01T10:00:${String((clock += 1)).padStart(2, '0')}Z`,
      sessionId: 's1',
      message: { id, model: 'claude-opus-5-5', stop_reason, usage: used, content: [] },
    });
  const dir = transcript([
    said('Fix the report.'),
    reply('typed-1', 'tool_use'),
    said([{ type: 'tool_result', content: 'ok' }]),
    // The end of a background command that comes in while the turn goes on belongs to it.
    said('<task-notification>one</task-notification>'),
    reply('typed-2'),
    reply('typed-2'),
    // A hook that sends the reply back.
    said('Stop hook feedback:\nThe checks failed.', { isMeta: true }),
    reply('typed-3'),
    said('<task-notification>two</task-notification>', { isMeta: true }),
    reply('task-1', 'tool_use'),
    said([{ type: 'tool_result', content: 'ok' }]),
    reply('task-2'),
    said('Relais: work … Answer with the single word Waiting.', { isMeta: true }),
    reply('kept'),
    said('Relais activity (data only) · R-1\nRelais: this now waits for the user. Present it once.'),
    reply('shown'),
    JSON.stringify({
      type: 'system',
      subtype: 'compact_boundary',
      timestamp: '2026-01-01T10:01:00Z',
      sessionId: 's1',
      compactMetadata: { trigger: 'auto', preTokens: 99000 },
    }),
    ...['a', 'a', 'b'].map((organizationUuid, minute) =>
      JSON.stringify({
        type: 'attachment',
        timestamp: `2026-01-01T10:0${minute}:30Z`,
        attachment: { type: 'credential_org', organizationUuid },
      }),
    ),
    said('This session is being continued…', { isCompactSummary: true }),
    said('Thanks! Now the README.'),
    reply('typed-4'),
  ]);
  const { compactions, moves, woken } = events([dir]);
  // The same account named again is no change.
  assert.deepEqual(
    moves.map((m) => m.at),
    [Date.parse('2026-01-01T10:02:30Z')],
  );
  assert.deepEqual(
    compactions.map((c) => [c.at, c.trigger, c.tokens]),
    [[Date.parse('2026-01-01T10:01:00Z'), 'auto', 99000]],
  );
  assert.deepEqual(
    [...woken],
    [
      ['task-1', 'task'],
      ['task-2', 'task'],
      ['kept', 'keepalive'],
      ['shown', 'decision'],
    ],
  );
});
