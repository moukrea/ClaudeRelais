import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { setTimeout as pause } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { Client } from './fixtures/http.mjs';
function storeEvents(c, changed, offline) {
  const ws = new WebSocket(c.url.replace(/^http/, 'ws') + '/api/live', {
    headers: { authorization: 'Bearer ' + c.profile.token },
  });
  ws.on('message', (data) => {
    if (String(data) === 'revoked') {
      offline(true);
      ws.removeAllListeners('close');
      ws.terminate();
    } else {
      assert.ok(['ready', 'change'].includes(String(data)));
      changed();
    }
  });
  ws.on('close', (code) => offline(code === 4001));
  return () => ws.close();
}

export async function until(fn, timeout = 6000) {
  const limit = Date.now() + timeout;
  do {
    if (await fn()) return;
    await pause(25);
  } while (Date.now() < limit);
  assert.fail('Timed out waiting for an event');
}

export async function liveContract(url, token) {
  const cw = new Client({ url, token, device: 'bootstrap' });
  const admin = new Client({ ...cw.profile, device: (await cw.me()).actor.device });
  const project = 'news-wire',
    other = 'other-wire';
  await admin.admin('project', { project });
  await admin.admin('project', { project: other });
  const { code } = await admin.admin('invite', { account: 'listener' });
  const listener = await admin.request('/api/auth/enroll', { code, label: 'Elsewhere' });
  await admin.admin('grant', { project, account: listener.account, role: 'member' });
  const device = new Client({ ...listener, url });
  const endpoint = url.replace(/^http/, 'ws') + '/api/live';
  const deny = (headers) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(endpoint, { headers, handshakeTimeout: 4000 });
      ws.once('open', () => {
        ws.terminate();
        reject(Error('Unexpected subscription'));
      });
      ws.once('unexpected-response', (_req, res) => {
        res.resume();
        ws.terminate();
        resolve(res.statusCode);
      });
      ws.on('error', reject);
    });
  assert.ok([403, 401].includes(await deny({ origin: url })));
  assert.ok(
    [403, 401].includes(
      await deny({ origin: 'https://elsewhere.test', authorization: 'Bearer ' + listener.token }),
    ),
  );
  const seen = [],
    disconnected = [];
  const unsubscribe = storeEvents(
    device,
    () => seen.push(Date.now()),
    (revoked) => disconnected.push(revoked),
  );
  try {
    await until(() => seen.length);
    const draft = (project) => ({
      project,
      title: 'Sales export',
      topic: 'Formats',
      proof: 'command',
      origin: randomUUID(),
      scope: ['src'],
      criteria: 'Header',
    });
    await admin.create(draft(other));
    await pause(250);
    assert.equal(seen.length, 1, 'A private project must not leak activity');
    let t = await admin.create(draft(project));
    await until(() => seen.length > 1);
    t = await admin.change(t, 'claim', { session: randomUUID() });
    const before = seen.length;
    t = await admin.change(t, 'ask', {
      text: 'Which format?',
      choices: ['CSV', 'JSON'],
      recommendation: 'CSV',
    });
    await until(() => seen.length > before);
    assert.equal((await device.get(t.id)).ticket.point.kind, 'question');
    const changed = seen.length;
    await admin.admin('revoke', { project, account: listener.account });
    await until(() => seen.length > changed);
    assert.equal((await device.me()).projects.length, 0);
    await device.request('/api/auth/logout', {});
    await until(() => disconnected.length > 0);
    assert.deepEqual(disconnected, [true]);
  } finally {
    unsubscribe();
  }
}
