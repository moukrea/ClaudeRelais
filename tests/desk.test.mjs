import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { desk, until } from './fixtures/native.mjs';
function connectTo(url, key) {
  const ws = new WebSocket('ws://' + url.host + '/answers', { origin: url.origin });
  const messages = [];
  ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
  ws.on('open', () => ws.send(JSON.stringify({ type: 'join', key })));
  return { ws, messages };
}
test('A managed background question opens once, outlives both terminals and resumes only its original checkout', async (t) => {
  const { root, config, path, attach, running, opened, get, launch, git } = desk(t);
  const monitors = await Promise.all([attach(), attach()]);
  const { id } = launch();
  await until(
    () => opened().length && monitors.every((m) => m.line.includes('Which value?')) && !running(id),
    'automatic opening',
  );
  assert.match(monitors[0].line, /Which value\?/);
  assert.match(monitors[1].line, /1\. Choice forty-two/);
  assert.equal(opened().length, 1);
  const url = new URL(opened()[0]);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname + url.search, '/');
  assert.equal((await fetch(url.origin + '/api/me')).status, 404);
  assert.equal((await fetch(url, { headers: { origin: 'https://example.invalid' } })).status, 404);
  const wrong = new WebSocket('ws://' + url.host + '/answers', { origin: 'https://example.invalid' });
  const [err] = await once(wrong, 'error');
  assert.match(err.message, /403/);
  const key = new URLSearchParams(url.hash.slice(1)).get('join');
  const { ws, messages } = connectTo(url, key);
  t.after(() => ws.terminate());
  const state = await until(() => messages.find((m) => m.type === 'state'), 'first live snapshot');
  const item = state.rows[0];
  assert.equal(item.id, id);
  assert.equal(item.question.managed, true);
  assert.equal(item.question.own, true);
  assert.deepEqual(item.question.choices, ['Choice forty-two', 'Zero']);
  const replay = connectTo(url, key);
  assert.equal((await once(replay.ws, 'close'))[0], 4001);
  assert.deepEqual(replay.messages, []);
  await until(() => existsSync(join(root, 'jobs', id, 'question.json')), 'persisted reply grant');
  monitors.forEach((m) => m.close());
  await pause(4300);
  assert.equal(get(id).usage.requests, 1);
  assert.equal(ws.readyState, WebSocket.OPEN);
  const send = (data) =>
    ws.send(JSON.stringify({ type: 'answer', id, rev: item.rev, choice: 0, ...data }));
  for (const [rev, status, extra] of [
    [item.rev - 1, 409, {}],
    [item.rev, 400, { approve: true }],
    [item.rev, 400, { choice: 56 }],
    [item.rev, 400, { text: 'Other' }],
  ]) {
    const from = messages.length;
    send({ rev, ...extra });
    await until(
      () => messages.slice(from).some((m) => m.type === 'failed' && m.status === status),
      'rejected reply ' + status,
    );
  }
  assert.equal(get(id).state, 'waiting');
  send({});
  await until(() => messages.some((m) => m.type === 'answered' && m.requested), 'reply accepted');
  await until(
    async () => !running(id) && get(id).state === 'approval',
    'just the suspended job is resumed',
  );
  const final = get(id);
  assert.equal(final.lastAnswer, 'Choice forty-two');
  assert.equal(final.usage.requests, 2);
  assert.equal(final.afterReply.runs, 1);
  assert.equal(final.point.kind, 'delivery');
  assert.equal(git('branch', '--list', 'relais/demo/integration'), '');
  assert.equal(opened().length, 1);
  assert.ok(messages.some((m) => m.type === 'state' && m.rows.length === 0));
  rmSync(config);
  await until(() => !existsSync(path), 'listener shutdown');
});
test('A question still resumes its job when notes came before the answer', async (t) => {
  const { attach, running, opened, cli, get, launch } = desk(t);
  await attach();
  const { id } = launch();
  await until(() => opened().length && !running(id), 'automatic opening');
  const url = new URL(opened()[0]);
  const { ws, messages } = connectTo(url, new URLSearchParams(url.hash.slice(1)).get('join'));
  t.after(() => ws.terminate());
  cli('note', id, 'Use the constant of the config file');
  const { rev } = get(id);
  const shown = () => messages.some((m) => m.type === 'state' && m.rows[0]?.rev === rev);
  await until(shown, 'the question as it stands');
  ws.send(JSON.stringify({ type: 'answer', id, rev, choice: 0 }));
  await until(() => !running(id) && get(id).state === 'approval', 'the job resumed');
  assert.equal(get(id).usage.requests, 2);
});
test('Work answered then put off goes on at its date, with only a conversation open', async (t) => {
  const { attach, running, opened, cli, get, launch } = desk(t);
  await attach();
  const { id } = launch();
  await until(() => opened().length && !running(id), 'automatic opening');
  const url = new URL(opened()[0]);
  const { ws, messages } = connectTo(url, new URLSearchParams(url.hash.slice(1)).get('join'));
  t.after(() => ws.terminate());
  await until(() => messages.some((m) => m.type === 'state' && m.rows.length), 'the question');
  // Nothing goes on before the answer is put off.
  cli('admin', 'pause');
  ws.send(JSON.stringify({ type: 'answer', id, rev: get(id).rev, choice: 0 }));
  await until(() => get(id).state === 'paused', 'the answer');
  assert.equal(cli('edit', id, '--not-before', '+2h').resumeRequested, true);
  cli('admin', 'pause', '--off');
  await pause(1500);
  assert.deepEqual([get(id).state, get(id).attempts], ['paused', 1]);
  // Nothing else than its time tells the conversation.
  cli('edit', id, '--not-before', new Date(Date.now() + 3000).toISOString());
  await until(() => !running(id) && get(id).state === 'approval', 'the job resumed');
  assert.equal(get(id).usage.requests, 2);
});
// A question asked in the background, with only a conversation open.
const asked = async (t, env = {}) => {
  const f = desk(t);
  Object.assign(f.env, env);
  await f.attach();
  const { id } = f.launch();
  await until(() => f.opened().length && !f.running(id), 'automatic opening');
  const url = new URL(f.opened()[0]);
  const { ws, messages } = connectTo(url, new URLSearchParams(url.hash.slice(1)).get('join'));
  t.after(() => ws.terminate());
  await until(() => messages.some((m) => m.type === 'state' && m.rows.length), 'the question');
  const grant = join(f.root, 'jobs', id, 'question.json');
  await until(() => existsSync(grant), 'persisted reply grant');
  return Object.assign(f, {
    grant,
    answer: async () => {
      ws.send(JSON.stringify({ type: 'answer', id, rev: f.get(id).rev, choice: 0 }));
      await until(() => !f.running(id) && f.get(id).state === 'approval', 'the job resumed');
      assert.equal(f.get(id).usage.requests, 2);
    },
  });
};
// No process has such a number.
const GONE = JSON.stringify({ pid: 2 ** 30, stamp: 'gone' });
test('The mark of a job that died holds back no answer', async (t) => {
  const { grant, answer } = await asked(t);
  writeFileSync(join(grant, '..', 'running.json'), GONE);
  await answer();
});
test('An answered ticket whose launch was refused is launched again a little later', async (t) => {
  const { grant, answer } = await asked(t, { RELAIS_TEST_RETRY_MS: '1500' });
  const { device, rev } = JSON.parse(readFileSync(grant, 'utf8'));
  const launch = createHash('sha256').update(`${device}/${rev}`).digest('hex');
  writeFileSync(`${grant}.${launch}`, GONE);
  await answer();
});
