import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANSWER, Incident, pass } from '../lib/pass.mjs';
import { turn } from '../lib/terminal.mjs';
import { compare, render } from '../report.mjs';

const usage = (usd) => ({
  total: { usd, requests: 1 },
  lines: { conversation: { usd } },
  paused: 1,
  torn: 0,
});
const good = {
  verdict: 'pass',
  criteria: [],
  ownTests: { ok: true },
  dist: { ok: true },
  correction: null,
};
const bad = { ...good, verdict: 'fail', correction: 'The fee must be 2.00.' };

// A side that answers from lists, and keeps what was typed.
function fake({ settles = [], usd = 1 } = {}) {
  const said = [];
  return {
    said,
    say: async (text) => void said.push(text),
    settle: async () => ({ kind: settles.shift() ?? 'done' }),
    delivered: async () => {},
    accept: async () => 1,
    usage: async () => usage(usd),
  };
}
const lead = (side, verdicts, steps = ['a'], more = {}) => {
  const state = { steps: [] };
  const run = pass(
    side,
    steps.map((id) => ({ id, request: `Do ${id}.` })),
    state,
    { save() {}, scratch: () => '', judge: async () => verdicts.shift() ?? good, ...more },
  );
  return { state, run };
};

test('A step that fails gets its written correction, two at most', async () => {
  const once = fake();
  const first = lead(once, [bad, good]);
  await first.run;
  assert.deepEqual(once.said, ['Do a.', bad.correction]);
  assert.deepEqual([first.state.steps[0].passed, first.state.steps[0].corrections], [true, 1]);
  const never = fake();
  const second = lead(never, [bad, bad, bad, bad]);
  await second.run;
  assert.deepEqual(never.said, ['Do a.', bad.correction, bad.correction]);
  assert.deepEqual([second.state.steps[0].passed, second.state.steps[0].corrections], [false, 2]);
});

test('A question gets the one fixed sentence, and is counted', async () => {
  const side = fake({ settles: ['question', 'question', 'done'] });
  const { state, run } = lead(side, []);
  await run;
  assert.deepEqual(side.said, ['Do a.', ANSWER, ANSWER]);
  assert.deepEqual(
    state.steps[0].messages.map((m) => m.kind),
    ['request', 'answer', 'answer', 'approval'],
  );
  await assert.rejects(lead(fake({ settles: Array(9).fill('question') }), []).run, Incident);
});

test('No step starts once the budget is spent, and a pass is taken up where it stopped', async () => {
  const side = fake({ usd: 3 });
  const { state, run } = lead(side, [], ['a', 'b', 'c'], { budget: 5 });
  await assert.rejects(run, /budget/);
  assert.deepEqual(side.said, ['Do a.', 'Do b.']);
  const next = fake();
  await pass(
    next,
    ['a', 'b', 'c'].map((id) => ({ id, request: `Do ${id}.` })),
    state,
    {
      save() {},
      scratch: () => '',
      judge: async () => good,
    },
  );
  assert.deepEqual(next.said, ['Do c.']);
});

test('A checkpoint includes the work and reader just paid for, even before closing', async () => {
  const saved = [];
  const first = fake({ usd: 2 });
  const { run } = lead(first, [], ['a', 'b', 'c'], {
    budget: 4.5,
    spending: (state) => state.steps.length * 2 + (state.steps.length ? 0.5 : 0),
    save: (state) => saved.push([state.steps.length, state.spentUsd]),
  });
  await assert.rejects(run, /budget.*c was not started/);
  assert.deepEqual(saved, [
    [1, 2.5],
    [2, 4.5],
  ]);
});

test('A billed pass cannot keep spending with missing request counts', async () => {
  const side = fake();
  side.usage = async () => ({ ...usage(0), total: { usd: 0, requests: 0 } });
  const { run, state } = lead(side, [], ['a', 'b'], { spending: () => 0, budget: 10 });
  await assert.rejects(run, /a.*no recorded request/);
  assert.deepEqual(side.said, ['Do a.']);
  assert.equal(state.steps.length, 1);
  const next = fake();
  await assert.rejects(
    pass(next, [{ id: 'b', request: 'Do b.' }], state, { spending: () => 0, budget: 10 }),
    /a.*no recorded request/,
  );
  assert.deepEqual(next.said, []);
});

test('A turn has ended when the model stopped by itself and nothing came after', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bench-turn-')), 't.jsonl');
  const row = (type, message, more) =>
    JSON.stringify({ type, timestamp: '2026-01-01T10:00:00Z', message, ...more });
  const end = row('assistant', { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] });
  const at = (...lines) => (writeFileSync(file, lines.join('\n')), turn(file));
  assert.deepEqual([at(end).ended, at(end).text], [true, 'Done.']);
  assert.equal(at(end, row('user', { content: 'Next' })).ended, false);
  assert.equal(at(row('assistant', { stop_reason: 'tool_use', content: [] })).ended, false);
  // A sub-agent that is still talking is not the session, and a torn line is not a turn.
  assert.equal(at(end, row('user', { content: 'x' }, { isSidechain: true }), '{"type":"us').ended, true);
});

test('A report compares only what every pass did, and says what weakens it', () => {
  const step = (id, usd, more = {}) => ({
    id,
    passed: true,
    corrections: 0,
    messages: [1],
    usage: usage(usd),
    ...more,
  });
  const setup = { case: 'chain', model: 'm', effort: 'high', claude: '1' };
  const result = compare([
    {
      name: 'c1',
      setup: { ...setup, side: 'plain' },
      incidents: [],
      steps: [step('a', 2, { corrections: 1 }), step('b', 9)],
    },
    {
      name: 'r1',
      setup: { ...setup, side: 'relais', relais: 'x' },
      incidents: [],
      steps: [step('a', 3)],
    },
  ]);
  assert.deepEqual(
    result.totals.map((t) => [t.usd, t.pausedUsd, t.corrections]),
    [
      [2, 2, 1],
      [3, 3, 0],
    ],
  );
  assert.match(result.warnings.join('\n'), /c1: 1 step\(s\) left out[^]*1 pass\(es\) for plain/);
  const text = render(result);
  assert.match(text, /\| a \| \$2\.00 · 1 corr\. \| \$3\.00 \|/);
  assert.match(text, /computed\*\* \| \*\*\$2\.00/);
  assert.match(result.warnings.join('\n'), /c1: not closed/);
  assert.match(text, /Total with compactions\*\* \| \*\*\?\*\*/);
  const closed = compare(result.passes.map((p) => ({ ...p, unseen: 0.5 })));
  assert.match(render(closed), /Total with compactions\*\* \| \*\*\$2\.50\*\* \| \*\*\$3\.50\*\*/);
  assert.throws(
    () => compare([{ ...result.passes[0], setup: { case: 'scoped' } }, result.passes[1]]),
    /same case/,
  );
});

test('A pass with eight steps has seven possible pauses even in an older archive', async () => {
  const { state, run } = lead(fake(), [], [...'abcdefgh']);
  await run;
  assert.deepEqual(
    state.steps.map((s) => s.usage.paused),
    [0, 1, 1, 1, 1, 1, 1, 1],
  );
  state.steps[0].usage.paused = 2.0691372;
  const trial = {
    name: 'trial',
    setup: { side: 'plain', case: 'chain' },
    steps: state.steps,
    incidents: [],
  };
  assert.equal(compare([trial]).totals[0].pausedUsd, 15);
});
