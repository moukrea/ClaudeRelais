import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANSWER, FALLBACK, Incident, pass } from '../lib/pass.mjs';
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
    settle: async () => {
      const next = settles.shift() ?? 'done';
      return typeof next === 'string' ? { kind: next, changed: next === 'done' } : next;
    },
    clear: async () => {
      said.push('(approves)');
      return 1;
    },
    delivered: async () => {},
    accept: async () => 1,
    usage: async () => usage(usd),
  };
}
const lead = (side, verdicts, steps = ['a'], more = {}) => {
  const state = { steps: [] };
  const run = pass(
    side,
    steps.map((id) => (typeof id === 'string' ? { id, request: `Do ${id}.` } : id)),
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
  const { state, run } = lead(side, [bad]);
  await run;
  assert.deepEqual(side.said, ['Do a.', ANSWER, ANSWER]);
  assert.deepEqual(
    state.steps[0].messages.map((m) => m.kind),
    ['request', 'answer', 'answer', 'approval'],
  );
  await assert.rejects(lead(fake({ settles: Array(9).fill('question') }), [bad]).run, Incident);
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
  // A hook that answered the message by itself: the turn is over without a request.
  const typed = row('user', { content: 'I reviewed and approve.' });
  const stopped = {
    subtype: 'informational',
    promptSubmitEnding: { ending: { kind: 'stopped_by_hook' } },
  };
  const settled = at(end, typed, row('system', undefined, stopped));
  assert.deepEqual([settled.ended, settled.said], [true, 'I reviewed and approve.']);
  const refused = { ...stopped, promptSubmitEnding: { ending: { kind: 'blocked_by_hook' } } };
  assert.equal(at(end, typed, row('system', undefined, refused)).ended, false);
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
  assert.match(text, /Total at close\*\* \| \*\*\?\*\*/);
  const closed = compare(result.passes.map((p) => ({ ...p, unseen: 0.5 })));
  assert.match(
    render(closed),
    /suggested replies, compactions\*\* \| \*\*\$0\.50\*\* \| \*\*\$0\.50\*\*/,
  );
  assert.match(render(closed), /Total at close\*\* \| \*\*\$2\.50\*\* \| \*\*\$3\.50\*\*/);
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

test('A change that is neither made nor asked about gets one fixed sentence, once', async () => {
  const side = fake({ settles: ['idle', 'idle'] });
  const { state, run } = lead(side, [bad, bad, good]);
  await run;
  // What waits for the person is taken before the next request, and left alone by a correction.
  assert.deepEqual(side.said, ['Do a.', '(approves)', FALLBACK, bad.correction]);
  assert.deepEqual(
    state.steps[0].messages.map((m) => m.kind),
    ['request', 'approval', 'fallback', 'correction', 'approval'],
  );
  const stuck = fake({ settles: ['done', 'idle', 'idle'] });
  await lead(stuck, [bad, good]).run;
  assert.deepEqual(stuck.said, ['Do a.', bad.correction, FALLBACK]);
});

test('A question is answered by the reply, whatever the reply offers', async () => {
  const turns = [
    { say: 'Is that normal?', expects: 'answer', reply: true },
    { say: 'Yes, go ahead.', expects: 'change' },
  ];
  const seen = [];
  const reply = async (id, text) => {
    seen.push(text);
    return text.includes('no') ? undefined : 'the reply does not say no';
  };
  const ask = (settles, judged = [good]) => {
    const side = fake({ settles });
    return { side, ...lead(side, judged, [{ id: 'a', turns }], { reply }) };
  };
  const fine = ask([{ kind: 'question', text: 'It is not normal, no. Shall I fix it?' }, 'done']);
  await fine.run;
  assert.deepEqual(fine.side.said, ['Is that normal?', 'Yes, go ahead.']);
  assert.deepEqual(seen, ['It is not normal, no. Shall I fix it?']);
  const [step] = fine.state.steps;
  assert.equal(step.passed, true);
  assert.deepEqual(step.turns, [
    { expects: 'answer', changed: undefined },
    { expects: 'change', changed: true },
  ]);

  // Done before it was asked for: a failure of the step, but nothing is asked for twice.
  const early = ask([{ kind: 'done', text: 'It is wrong.', changed: true }, 'idle']);
  await early.run;
  assert.deepEqual(early.side.said, ['Is that normal?', 'Yes, go ahead.']);
  assert.equal(early.state.steps[0].passed, false);
  assert.deepEqual(early.state.steps[0].rounds.at(-1).failed, [
    'a · a question changed the project',
    'a · the reply does not say no',
  ]);
  assert.equal(early.state.steps[0].corrections, 0);

  // Work under way that waits for an answer gets it, or it would never end.
  const open = ask([
    { kind: 'question', open: true, text: 'no?' },
    { kind: 'idle', text: 'no' },
  ]);
  await open.run;
  assert.deepEqual(open.side.said, ['Is that normal?', ANSWER, 'Yes, go ahead.']);
});

test('A change that an earlier step already made is not asked for again', async () => {
  const turns = ['Fix the count.', 'And the date.'].map((say) => ({ say, expects: 'change' }));
  const offer = { kind: 'question', text: 'It is right since the last fix. Shall I change the rule?' };
  for (const last of ['idle', offer]) {
    const side = fake({ settles: ['idle', 'idle', last] });
    const readers = [];
    const judge = async (dir, id, { reader = true } = {}) => {
      readers.push(reader);
      return reader ? good : { ...good, verdict: 'reader' };
    };
    const { state, run } = lead(side, [], [{ id: 'a', turns }], { judge });
    await run;
    // What follows the first message is not there yet, so the step cannot be judged on it.
    assert.deepEqual(side.said, ['Fix the count.', '(approves)', FALLBACK, 'And the date.']);
    // The reader is paid for, and only comes once the step is over.
    assert.deepEqual(readers, [false, true]);
    assert.equal(state.steps[0].passed, true);
  }
});

test('A step made of questions is judged on its replies alone', async () => {
  const turns = [{ say: 'Where is it?', expects: 'answer', reply: true }];
  for (const [said, passed] of [
    ['In src.', true],
    ['No idea.', false],
  ]) {
    const side = fake({ settles: [{ kind: 'idle', text: said }] });
    const { state, run } = lead(side, [], [{ id: 'q', turns }], {
      judge: () => assert.fail('nothing to judge'),
      reply: async (id, text) => (/src/.test(text) ? undefined : 'the reply names no folder'),
    });
    await run;
    assert.equal(state.steps[0].passed, passed);
    assert.deepEqual(side.said, ['Where is it?']);
  }
});

test('A pause is really waited for, belongs to the step after it and is not computed again', async () => {
  const minute = 60_000;
  const steps = ['a', 'b', 'c'].map((id) => ({ id, request: `Do ${id}.` }));
  steps[1].pause = 61 * minute;
  const run = async (more) => {
    const side = fake();
    const waits = [];
    const wait = async (ms) => {
      waits.push([ms, side.said.length, side.accepted ?? 0]);
      return ms;
    };
    const accept = side.accept;
    side.accept = async () => {
      side.accepted = (side.accepted ?? 0) + 1;
      return accept();
    };
    const { state, run } = lead(side, [], steps, { wait, ...more });
    await run;
    return { waits, steps: state.steps };
  };
  const after = await run({});
  assert.deepEqual(after.waits, [[61 * minute, 1, 1]]);
  assert.deepEqual(
    after.steps.map((s) => [s.pause, s.left, s.usage.paused]),
    [
      [undefined, undefined, 0],
      [61 * minute, undefined, 0],
      [undefined, undefined, 1],
    ],
  );
  // The person can also leave with a delivery on the screen.
  const before = await run({ pending: true });
  assert.deepEqual(before.waits, [[61 * minute, 1, 0]]);
  assert.deepEqual(
    before.steps.map((s) => [s.pause, s.left, s.usage.paused]),
    [
      [undefined, 61 * minute, 0],
      [undefined, undefined, 0],
      [undefined, undefined, 1],
    ],
  );
});
