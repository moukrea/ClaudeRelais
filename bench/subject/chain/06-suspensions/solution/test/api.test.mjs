import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServer, tempDataFile } from './helpers.mjs';

test('members, tools and loans go through the API', async (t) => {
  const api = await startServer(t, { data: tempDataFile(t), now: '2026-03-02' });

  assert.deepEqual((await api.get('/health')).body, { status: 'ok', today: '2026-03-02' });

  const member = await api.post('/members', { name: 'Ada' });
  assert.equal(member.status, 201);
  assert.deepEqual(member.body, {
    id: 'M1',
    name: 'Ada',
    joinedOn: '2026-03-02',
    owedCents: 0,
    suspended: false,
    suspendedUntil: null,
  });

  const tool = await api.post('/tools', { name: 'Claw hammer', category: 'hand' });
  assert.equal(tool.status, 201);
  assert.deepEqual(tool.body, {
    id: 'T1',
    name: 'Claw hammer',
    category: 'hand',
    available: true,
    heldFor: null,
    holdUntil: null,
  });

  const loan = await api.post('/loans', { memberId: 'M1', toolId: 'T1' });
  assert.equal(loan.status, 201);
  assert.equal(loan.body.dueOn, '2026-03-23');
  assert.equal((await api.get('/tools/T1')).body.available, false);
  assert.deepEqual((await api.get('/tools?available=true')).body, []);
  assert.equal((await api.get('/loans?memberId=M1&open=true')).body.length, 1);

  const returned = await api.post('/loans/L1/return');
  assert.equal(returned.status, 200);
  assert.equal(returned.body.returnedOn, '2026-03-02');
  assert.deepEqual((await api.get('/loans/L1')).body, returned.body);
});

test('refusals carry a status, a code and a message', async (t) => {
  const api = await startServer(t, { data: tempDataFile(t), now: '2026-03-02' });
  await api.post('/members', { name: 'Ada' });
  await api.post('/tools', { name: 'Drill', category: 'power' });
  await api.post('/loans', { memberId: 'M1', toolId: 'T1' });

  const unknown = await api.get('/tools/T9');
  assert.equal(unknown.status, 404);
  assert.deepEqual(unknown.body, { error: { code: 'not_found', message: 'Tool T9 does not exist' } });

  const taken = await api.post('/loans', { memberId: 'M1', toolId: 'T1' });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'tool_unavailable');

  assert.equal(
    (await api.post('/tools', { name: 'Kettle', category: 'kitchen' })).body.error.code,
    'invalid_input',
  );
  assert.equal((await api.post('/members')).status, 400);
  assert.equal((await api.get('/nowhere')).body.error.code, 'not_found');
  assert.equal((await api.send('DELETE', '/members')).status, 405);
  assert.equal((await api.get('/loans?open=perhaps')).status, 400);
});

test('the data file carries everything from one start to the next', async (t) => {
  const data = tempDataFile(t);
  const monday = await startServer(t, { data, now: '2026-03-02' });
  await monday.post('/members', { name: 'Ada' });
  await monday.post('/tools', { name: 'Spade', category: 'garden' });
  await monday.post('/loans', { memberId: 'M1', toolId: 'T1' });
  assert.deepEqual((await monday.get('/loans?overdue=true')).body, []);
  await monday.stop();

  const later = await startServer(t, { data, now: '2026-03-20T08:00:00Z' });
  assert.equal((await later.get('/health')).body.today, '2026-03-20');
  const overdue = (await later.get('/loans?overdue=true')).body;
  assert.deepEqual(
    overdue.map((loan) => loan.id),
    ['L1'],
  );
  assert.equal((await later.post('/members', { name: 'Grace' })).body.id, 'M2');
});
