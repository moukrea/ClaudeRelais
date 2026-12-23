import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { serve } from '../dist/core/api.js';
import { LocalStore } from './fixtures/sqlite.mjs';
import { contract } from './contract.mjs';
test('Shared contract for devices, browser sessions, access and concurrent claims', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const bootstrap = randomBytes(32).toString('hex');
  await contract((req) => serve(req, { db, bootstrap }), bootstrap);
  assert.equal((await db.all('PRAGMA integrity_check'))[0].integrity_check, 'ok');
  assert.deepEqual(await db.all('PRAGMA foreign_key_check'), []);
  assert.equal(
    (
      await db.all(
        'SELECT count(*) AS n FROM tickets WHERE rev!=(SELECT COUNT(*) FROM events WHERE ticket=tickets.id)',
      )
    )[0].n,
    0,
  );
});
test('A note on an old delivery does not bring it back among the recent ones', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const bootstrap = randomBytes(32).toString('hex');
  const call = async (path, body, token) => {
    const res = await serve(
      new Request('https://relais.test/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      { db, bootstrap },
    );
    const data = await res.json();
    assert.ok(res.status < 300, path + ' ' + JSON.stringify(data));
    return data;
  };
  const { token } = await call('auth/bootstrap', { account: 'alice', label: 'Home', code: bootstrap });
  await call('admin', { action: 'project', project: 'notes', spaces: ['studio'] }, token);
  const head = 'e'.repeat(40);
  let { ticket } = await call(
    'tickets',
    {
      project: 'notes',
      proof: 'report',
      scope: [],
      origin: 'study-1',
      title: 'Compare the two queues',
      criteria: 'A text that compares them',
    },
    token,
  );
  const act = async (action, body) =>
    (ticket = (await call('tickets/' + ticket.id + '/' + action, { ...body, rev: ticket.rev }, token))
      .ticket);
  await act('claim', { session: randomUUID() });
  await act('plan', { text: 'Read both, then compare' });
  await act('submit', { summary: 'Done', report: 'The second one.', sha: head, base: head });
  await act('approve', { sha: head });
  const recent = async () =>
    (await call('attention', null, token)).rows.filter((x) => x.kind === 'delivered').map((x) => x.id);
  assert.deepEqual(await recent(), [ticket.id]);
  await db.batch([['UPDATE events SET at=at-? WHERE ticket=?', 8 * 86400000, ticket.id]]);
  await act('note', { text: 'Read again later' });
  assert.equal(ticket.state, 'delivered');
  assert.deepEqual(await recent(), []);
});
test('A device that went silent leaves its place, and new places wake every client', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const { liveCursors } = await import('../dist/core/live.js');
  const bootstrap = randomBytes(32).toString('hex');
  const call = async (path, body, token, status = 200) => {
    const res = await serve(
      new Request('https://relais.test/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      { db, bootstrap },
    );
    const data = await res.json();
    if (status) assert.equal(res.status, status, path + ' ' + JSON.stringify(data));
    return data;
  };
  const { token, device } = await call(
    'auth/bootstrap',
    { account: 'alice', label: 'Home', code: bootstrap },
    null,
    201,
  );
  await call('admin', { action: 'project', project: 'night', spaces: ['studio'] }, token);
  const add = async (origin) =>
    (
      await call(
        'tickets',
        { project: 'night', title: origin, criteria: 'Done', scope: ['src'], origin, proof: 'command' },
        token,
        201,
      )
    ).ticket;
  const act = async (t, action, body) =>
    (await call('tickets/' + t.id + '/' + action, { ...body, rev: t.rev }, token)).ticket;
  const session = randomUUID();
  const gone = await act(await add('first'), 'claim', { session, watch: true });
  const next = await add('second');
  const read = async () => (await call('tickets/' + next.id, null, token)).ticket;
  const state = async () => [(await read()).busy, (await read()).overlap];
  assert.deepEqual(await state(), [true, gone.id]);
  // Its last sign is eleven minutes old: the lid was closed.
  const old = Date.now() - 660000;
  await call('tickets/' + gone.id + '/pulse', { session }, token);
  await db.batch([['UPDATE tickets SET updated=?,rev=rev+1 WHERE id=?', old, gone.id]]);
  assert.deepEqual(await state(), [true, gone.id]);
  await db.batch([['UPDATE activity SET seen=? WHERE ticket=?', old, gone.id]]);
  assert.deepEqual(await state(), [false, null]);
  await act(await read(), 'claim', { session: randomUUID(), watch: true, auto: true });
  // It comes back: its claim still holds, and it goes on.
  assert.ok((await call('tickets/' + gone.id + '/pulse', { session }, token)).seen);
  const calm = (await liveCursors(db, [device])).get(device);
  await call('admin', { action: 'update-project', project: 'night', parallel: 2 }, token);
  assert.notEqual((await liveCursors(db, [device])).get(device), calm);
  await call('admin', { action: 'update-project', project: 'nowhere', parallel: 2 }, token, 404);
  assert.deepEqual(await db.all('PRAGMA foreign_key_check'), []);
});
test('Two administrators revoking devices concurrently keep at least one active', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const bootstrap = randomBytes(32).toString('hex');
  const post = async (path, body, tok) => {
    const res = await serve(
      new Request('https://relais.test/api/' + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(tok ? { authorization: 'Bearer ' + tok } : {}),
        },
        body: JSON.stringify(body),
      }),
      { db, bootstrap },
    );
    return { status: res.status, ...(await res.json()) };
  };
  const a = await post('auth/bootstrap', { account: 'alice', label: 'Device A', code: bootstrap });
  const invite = await post('admin', { action: 'invite', account: 'alice' }, a.token);
  const b = await post('auth/enroll', { code: invite.code, label: 'Device B' });
  const out = await Promise.all([
    post('admin', { action: 'revoke-device', device: b.device }, a.token),
    post('admin', { action: 'revoke-device', device: a.device }, b.token),
  ]);
  assert.equal(out.filter((x) => x.status === 200).length, 1);
  assert.equal((await db.all("SELECT 1 FROM credentials WHERE kind='device'")).length, 1);
  assert.equal((await db.all("SELECT 1 FROM access_log WHERE action='revoke-device'")).length, 1);
});

test('A manager demoted between read and write cannot assign tickets to other users', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const { change } = await import('../dist/core/tickets.js');
  const { projects } = await import('../dist/core/access.js');
  await db.batch([
    ["INSERT INTO accounts VALUES('bob',0,1)"],
    ["INSERT INTO accounts VALUES('lea',0,1)"],
    [
      "INSERT INTO credentials VALUES('office','bob','Device','device','digest',NULL,0,?)",
      Date.now() + 60000,
    ],
    ["INSERT INTO projects VALUES('engine','Engine','[\"test\"]','',1)"],
    ["INSERT INTO memberships VALUES('bob','engine','manager')"],
    ["INSERT INTO memberships VALUES('lea','engine','member')"],
  ]);
  const actor = { kind: 'device', device: 'office', label: 'Device', account: 'bob', admin: false };
  const ps = await projects(db, actor);
  await db.batch([["UPDATE memberships SET role='member' WHERE account='bob'"]]);
  await assert.rejects(
    change(db, ps, actor, 'create', {
      project: 'engine',
      title: 'Fix the list',
      criteria: 'Exact list',
      scope: ['src'],
      origin: 'request-1',
      proof: 'command',
      route: 'express',
      assignee: 'lea',
    }),
    { status: 409 },
  );
  assert.equal((await db.all('SELECT 1 FROM tickets')).length, 0);
});

test('Simultaneous claims admit independent projects while excluding another claim in the same project', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const { change } = await import('../dist/core/tickets.js');
  const { projects } = await import('../dist/core/access.js');
  await db.batch([
    ["INSERT INTO accounts VALUES('bob',1,1)"],
    [
      "INSERT INTO credentials VALUES('office','bob','Device','device','digest',NULL,0,?)",
      Date.now() + 60000,
    ],
    ...['app', 'server', 'docs'].map((p) => [
      "INSERT INTO projects VALUES(?,?,'[\"test\"]','',1)",
      p,
      p,
    ]),
  ]);
  const actor = { kind: 'device', device: 'office', label: 'Device', account: 'bob', admin: true };
  const ps = await projects(db, actor);
  const items = [];
  for (const project of ['app', 'app', 'server', 'docs']) {
    const { ticket } = await change(db, ps, actor, 'create', {
      project,
      title: 'Fix the list',
      criteria: 'Exact list',
      scope: ['src'],
      origin: randomUUID(),
      proof: 'command',
      route: 'express',
    });
    items.push(ticket);
  }
  const claims = await Promise.allSettled(
    items.map((ticket) =>
      change(db, ps, actor, 'claim', { session: randomUUID(), rev: ticket.rev }, ticket.id),
    ),
  );
  const rejected = claims.filter((r) => r.status === 'rejected');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.status, 409);
  assert.match(rejected[0].reason.message, /as many tickets as it allows|State changed/);
  const admitted = claims.filter((r) => r.status === 'fulfilled').map((r) => r.value.ticket.project);
  assert.deepEqual(admitted.sort(), ['app', 'docs', 'server']);
});
