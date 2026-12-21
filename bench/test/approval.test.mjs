import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APPROVE, SHOW, Relais } from '../lib/sides.mjs';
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
    writeFileSync(join(dest, 's.jsonl'), rows.join('\n'));
  };
  add(side.project, [1, 3, 5, 7]);
  add(join(root, 'other'), [4]);
  side.approvals = [{ from: at + 3, to: at + 6 }];
  const { lines, total } = await side.usage(at, at + 6);
  assert.equal(lines.conversation.requests, 1);
  assert.equal(lines.approval.requests, 2);
  assert.equal(lines.agent.requests, 1);
  assert.equal(total.requests, 4);
  assert.equal(total.input, 13);
  const next = await side.usage(at + 6, at + 10);
  assert.equal(next.paused, (5 * (8 - 0.2)) / 1e6);
  assert.equal(next.lines.approval, undefined);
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
