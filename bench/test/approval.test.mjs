import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APPROVE, SHOW, Plain, Relais, asks } from '../lib/sides.mjs';
import { encoded } from '../lib/terminal.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'bench-approval-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const side = new Relais({ root, sockets: root });
  const dir = join(side.home, 'profiles', 'local', 'topics', 'sample');
  mkdirSync(dir, { recursive: true });
  const id = 'R-AA00000000';
  const ticket = {
    id,
    rev: 5,
    project: 'toolshed',
    state: 'approval',
    evidence: { sha: 'a'.repeat(40) },
  };
  const show = (minutes, more = {}) =>
    writeFileSync(
      join(dir, 'sample.decision.json'),
      JSON.stringify({
        id,
        rev: ticket.rev,
        sha: ticket.evidence.sha,
        delivery: 'integration',
        kind: 'delivery',
        at: Date.now() - minutes * 60000,
        ...more,
      }),
    );
  return { root, ticket, side, show };
}

test('Only a local commit gets an hour, including when the bench compares older releases', async (t) => {
  const { ticket, side, show } = fixture(t);
  assert.equal(side.env.RELAIS_REVIEW, 'chat');
  const sent = [];
  side.terminal.say = async (text) => {
    sent.push(text);
    side.terminal.sent = Date.now() - 1;
    if (text === SHOW) show(0);
  };
  side.terminal.idle = async () => {};
  let delivered = false;
  side.cli = () => {
    delivered = !delivered;
    return { ticket: delivered ? ticket : { ...ticket, state: 'delivered' } };
  };
  for (const [minutes, fields, ready] of [
    [10, {}, true],
    [15, {}, false],
    [50, { localCommit: true }, true],
    [60, { localCommit: true }, false],
    [20, { delivery: 'integration' }, false],
    [20, { delivery: 'github' }, false],
    [20, { report: true }, false],
    [1, { delivery: 'github' }, false],
    [1, { push: true }, false],
    [1, { report: true }, false],
    [1, { rev: 4 }, false],
    [1, { sha: 'b'.repeat(40) }, false],
    [2, { kind: 'plan' }, false],
    [-1, { localCommit: true }, false],
  ]) {
    side.terminal.sent = 0;
    show(minutes, fields);
    assert.equal(side.presented(ticket), ready, JSON.stringify(fields));
  }
  show(40, { localCommit: true });
  assert.equal(await side.approve(ticket), 1);
  assert.deepEqual(sent, [APPROVE]);
  assert.equal(await side.approve(ticket), 2);
  assert.deepEqual(sent, [APPROVE, SHOW, APPROVE]);
  assert.equal(side.approvals.length, 3);
});

test('Only a delivery that was just shown is given the time to be read', async (t) => {
  const { side, show } = fixture(t);
  const warned = [];
  const note = ({ name }) => warned.push(name);
  process.on('warning', note);
  t.after(() => process.off('warning', note));
  // None yet, then one from five minutes ago: a negative wait would be a warning of Node.
  await side.read();
  show(5);
  await side.read();
  const from = Date.now();
  show(0.025);
  await side.read();
  assert.ok(Date.now() - from >= 450);
  assert.deepEqual(warned, []);
});

test('Approval requests are separate, still counted once and still carried into the next step', async (t) => {
  const { root, side } = fixture(t);
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(root, 'config');
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
  });
  const at = Date.UTC(2026, 0, 1);
  const add = (dir, times) => {
    const dest = join(process.env.CLAUDE_CONFIG_DIR, 'projects', encoded(dir));
    mkdirSync(dest, { recursive: true });
    const rows = times.map((n) =>
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date(at + n),
        sessionId: 's',
        message: { id: 'm' + n, model: 'claude-opus-5-5', usage: { input_tokens: n } },
      }),
    );
    const compactMetadata = { trigger: 'auto', preTokens: 99000 };
    const full = { type: 'system', subtype: 'compact_boundary', sessionId: 's', compactMetadata };
    rows.push(JSON.stringify({ ...full, timestamp: new Date(at + times[0]) }));
    writeFileSync(join(dest, 's.jsonl'), rows.join('\n'));
  };
  add(side.project, [1, 3, 5, 7]);
  add(join(root, 'other'), [4]);
  side.approvals = [{ from: at + 3, to: at + 6 }];
  const { lines, total, models, compactions } = await side.usage(at, at + 6);
  assert.equal(lines.conversation.requests, 1);
  assert.equal(lines.approval.requests, 2);
  assert.equal(lines.agent.requests, 1);
  assert.equal(total.requests, 4);
  assert.deepEqual(compactions, { conversation: 1, agent: 1 });
  assert.deepEqual(models.approval, { 'claude-opus-5-5 · ?': 2 });
  assert.equal(total.input, 13);
  const next = await side.usage(at + 6, at + 10);
  assert.equal(next.paused, (5 * (8 - 0.2)) / 1e6);
  assert.equal(next.lines.approval, undefined);
  // Settled without a request: a measured zero, not a missing counter.
  side.approvals.push({ from: at + 8, to: at + 9 });
  const { requests, usd } = (await side.usage(at + 6, at + 10)).lines.approval;
  assert.deepEqual([requests, usd], [0, 0]);
});

test('A new conversation carries no context from an older pass in the same folder', async (t) => {
  const { root, side } = fixture(t);
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(root, 'config');
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
  });
  const dir = join(process.env.CLAUDE_CONFIG_DIR, 'projects', encoded(side.project));
  mkdirSync(dir, { recursive: true });
  const at = Date.UTC(2026, 0, 1);
  for (const [sessionId, offset, input_tokens] of [
    ['old', 0, 265274],
    ['new', 5, 96043],
  ]) {
    writeFileSync(
      join(dir, sessionId + '.jsonl'),
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date(at + offset),
        sessionId,
        message: { id: sessionId, model: 'claude-opus-5-5', usage: { input_tokens } },
      }),
    );
  }
  const first = await side.usage(at + 3, at + 10);
  assert.equal(first.total.requests, 1);
  assert.equal(first.paused, 0);
  side.terminal.since = Date.now() + 10000;
  assert.equal(side.terminal.transcript(), undefined);
  side.terminal.start = (_, flag) => assert.equal(flag, '--fresh');
  side.start();
});

test('A question counts wherever it stands in the last paragraph', () => {
  for (const said of [
    '**Keep zero ?**',
    'Fixed. Should I also remove the helper? (yes/no)',
    'Which one?\n\n1. Keep zero\n2. Reject zero',
    'Done.\n\n- Keep zero?',
  ])
    assert.ok(asks(said), said);
  for (const said of ['', 'Why? Zero.\n\nZero counts.', '`a ? b : c`', 'See https://a.invalid/?b=c'])
    assert.ok(!asks(said), said);
});

test('A closing question holds the checks of the ticket under way and gets its answer', async (t) => {
  const { ticket, side } = fixture(t);
  side.poll = 1;
  side.state = () => ['same'];
  side.before = ['same'];
  let text = 'Should zero stay allowed?';
  side.terminal.idle = async () => ({ text });
  let working = { ...ticket, state: 'working', route: 'here' };
  side.tickets = () => [working];
  const asked = await side.settle();
  assert.deepEqual([asked.kind, asked.open], ['question', true]);
  // A delegated ticket goes on whatever the conversation last said.
  for (const more of [{ route: 'delegated' }, { busy: true }, { state: 'review' }]) {
    working = { ...ticket, state: 'working', route: 'here', ...more };
    side.terminal.idle = async () => {
      side.terminal.idle = async () => {
        working = ticket;
        side.state = () => ['same', ticket.evidence.sha];
        return { text };
      };
      return { text };
    };
    assert.equal((await side.settle()).kind, 'done');
    side.state = () => ['same'];
  }
});

test('A turn without a ticket is a question only when it asks something', async (t) => {
  const { ticket, side } = fixture(t);
  Object.assign(side, { poll: 1, patience: 20, before: ['same'], state: () => ['same'] });
  let tickets = [];
  side.tickets = () => tickets;
  const after = async (text) => {
    side.terminal.idle = async () => ({ text, at: 1 });
    const { kind, changed, open } = await side.settle();
    return [kind, changed, open];
  };
  assert.deepEqual(await after('A tool can be kept for 14 days.'), ['idle', false, undefined]);
  assert.deepEqual(await after('Shall I start?'), ['question', false, undefined]);
  // A draft nobody started, and work stopped on request, are not under way.
  tickets = [
    { ...ticket, state: 'open', evidence: undefined },
    { ...ticket, state: 'paused', point: { kind: 'pause', text: 'Pause requested' } },
  ];
  assert.deepEqual(await after('Nothing was started.'), ['idle', false, undefined]);
  // A ticket left in the hands of a conversation that has stopped does not hold the pass for hours.
  tickets = [{ ...ticket, state: 'working', route: 'here' }];
  assert.deepEqual(await after('I looked at it.'), ['idle', false, undefined]);
  tickets = [{ ...ticket, state: 'waiting' }];
  assert.deepEqual(await after('The agent asks which one.'), ['question', false, true]);
  tickets = [{ ...ticket, state: 'paused', point: { kind: 'machine', text: 'No disk left' } }];
  await assert.rejects(after('It failed.'), /paused: No disk left/);
  // Edited in the project itself, without a ticket.
  tickets = [];
  side.state = () => ['other'];
  assert.deepEqual(await after('Fixed.'), ['done', true, undefined]);
});

test('What the conversation left in the background is waited for', async (t) => {
  const { root, side } = fixture(t);
  Object.assign(side, { poll: 1, before: [], state: () => ['delivered'], tickets: () => [] });
  const file = join(root, 'state', 'profiles', 'local', 'topics', 'sample', 'key.tasks.json');
  writeFileSync(file, JSON.stringify([{ id: 'b1' }]));
  let turns = 0;
  side.terminal.idle = async () => {
    turns += 1;
    if (turns === 3) writeFileSync(file, '[]');
    return { text: 'Started both.' };
  };
  assert.equal((await side.settle()).kind, 'done');
  assert.equal(turns, 3);
});

test('A command that never ends does not hold the pass once nobody writes any more', async (t) => {
  const { root, side } = fixture(t);
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(root, 'config');
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
  });
  const dir = join(process.env.CLAUDE_CONFIG_DIR, 'projects', encoded(side.project));
  mkdirSync(join(dir, 's', 'subagents'), { recursive: true });
  // The files of the session and of one of its agents, last written that many minutes ago.
  const written = (session, agent) => {
    for (const [name, minutes] of [
      ['s.jsonl', session],
      ['s/subagents/agent-a.jsonl', agent],
    ]) {
      writeFileSync(join(dir, name), '');
      utimesSync(join(dir, name), new Date(), new Date(Date.now() - minutes * 60000));
    }
  };
  const note = join(side.home, 'profiles', 'local', 'topics', 'sample', 'key.tasks.json');
  const stops = join(root, 'stops.jsonl');
  Object.assign(side, { poll: 1, tickets: () => [] });
  const plain = new Plain({ root, sockets: root });
  for (const each of [side, plain]) {
    Object.assign(each, { before: [], state: () => ['delivered'], seen: 0 });
    const left = (...ids) => {
      writeFileSync(note, JSON.stringify(ids));
      writeFileSync(stops, JSON.stringify({ background_tasks: ids.map((id) => ({ id })) }) + '\n');
    };
    let looks;
    each.terminal.idle = async (busy = () => false) => {
      do {
        looks += 1;
        // Its agent still works on the first look, and has been silent for long on the third.
        written(20, looks < 3 ? 2 : 16);
      } while (busy());
      return { text: 'Delivered.' };
    };
    const settle = async () => {
      looks = 0;
      assert.equal((await each.settle()).kind, 'done');
      return looks;
    };
    left('b1');
    assert.equal(await settle(), 3);
    // Left there for good, it is not waited for again. Another one is.
    assert.equal(await settle(), 1);
    left('b1', 'b2');
    assert.equal(await settle(), 3);
  }
});

test('An approval can be typed in the words the delivery asks for', (t) => {
  const { ticket, side, show } = fixture(t);
  side.terminal.screen = () => screen;
  side.terminal.sent = 0;
  let screen = 'Reply “yes” to integrate this commit, or say what to change.';
  assert.equal(side.words(ticket), APPROVE);
  side.approval = 'screen';
  assert.equal(side.words(ticket), 'yes');
  screen +=
    '\n │ Read the full review, then reply “I reviewed\n │ and approve” to integrate this commit';
  assert.equal(side.words(ticket), 'I reviewed and approve');
  // Pushed out of the screen by a long delivery.
  screen = '';
  show(0.1);
  assert.equal(side.words(ticket), 'yes');
  show(0.1, { manual: true });
  assert.equal(side.words(ticket), APPROVE);
});
