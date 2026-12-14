import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
const code = () => randomBytes(32).toString('hex');
const sha = 'a'.repeat(40),
  base = 'b'.repeat(40);
export async function contract(send, secret, origin = 'https://relais.test') {
  const request = async (path, body, access, status = 200, extra = {}) => {
    const headers = { 'content-type': 'application/json', ...extra };
    if (access)
      headers[access.includes('=') ? 'cookie' : 'authorization'] = access.includes('=')
        ? access
        : 'Bearer ' + access;
    const res = await send(
      new Request(origin + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      }),
    );
    const data = await res.json();
    if (status !== null)
      assert.equal(res.status, status, path + ' ' + JSON.stringify(data.error ?? 'unexpected response'));
    return { data, status: res.status, cookie: res.headers.get('set-cookie') };
  };
  const bootstrap = { account: 'alice', label: 'Home', code: secret };
  await request('me', null, null, 401);
  await request('auth/bootstrap', { ...bootstrap, code: code() }, null, 403);
  const {
    data: { token: a, instance },
  } = await request('auth/bootstrap', bootstrap, null, 201);
  await request('auth/bootstrap', bootstrap, null, 409);
  assert.match(instance, /^[a-f0-9]{32}$/);
  await request('auth/logout', {}, a, 409);
  const admin = async (action, body = {}, auth = a, status) =>
    (await request('admin', { action, ...body }, auth, status)).data;
  const replacement = await admin('invite', { account: 'other' });
  const attempt = { code: replacement.code, label: 'Replacement' };
  await request(
    'auth/enroll',
    { ...attempt, expected: { account: 'other', instance: randomBytes(16).toString('hex') } },
    null,
    401,
  );
  await request('auth/enroll', { ...attempt, expected: { account: 'alice', instance } }, null, 401);
  const activated = await request('auth/enroll', {
    ...attempt,
    expected: { account: 'other', instance },
  });
  assert.equal(activated.data.instance, instance);
  assert.equal(activated.data.account, 'other');
  const invite = async (account, label) => {
    const { code } = await admin('invite', { account });
    const { data } = await request('auth/enroll', { code, label });
    await request('auth/enroll', { code, label }, null, 401);
    return data;
  };
  let { token: b } = await invite('alice', 'Work');
  let { token: m, device: memberDevice } = await invite('bob', 'Office');
  let { token: r } = await invite('caro', 'Desktop');
  await admin('project', { project: 'engine', spaces: ['lab', 'studio'] });
  await admin('project', { project: 'private', spaces: ['studio'] });
  await admin('update-project', { project: 'engine', name: 'Engine' });
  assert.deepEqual((await request('me', null, a)).data.projects.find((p) => p.id === 'engine').spaces, [
    'lab',
    'studio',
  ]);
  await admin('account', { account: 'webreader' }, m, 403);
  const former = await invite('ancien', 'Former');
  await admin('grant', { account: 'ancien', project: 'engine', role: 'member' });
  const beforeExit = (
    await request(
      'tickets',
      {
        project: 'engine',
        title: 'Preserved history',
        criteria: 'A history',
        scope: ['src'],
        origin: 'test-depart',
        proof: 'command',
      },
      former.token,
      201,
    )
  ).data.ticket;
  await request('tickets/' + beforeExit.id + '/retire', { rev: beforeExit.rev }, former.token);
  const unusedInvite = await admin('invite', { account: 'ancien' });
  const oldCode = await admin('web-code', { account: 'ancien' });
  const oldSession = (await request('auth/login', { code: oldCode.code })).cookie.split(';')[0];
  const newCode = await admin('web-code', { account: 'ancien' });
  await admin('remove-account', { account: 'ancien', apply: true }, m, 403);
  await admin('remove-account', { account: 'alice', apply: true }, a, 404);
  const preview = await admin('remove-account', { account: 'ancien' });
  assert.equal(preview.removed, false);
  assert.equal(preview.projects, 1);
  assert.equal(preview.credentials, 4);
  await request('me', null, oldSession);
  assert.equal((await admin('remove-account', { account: 'ancien', apply: true })).removed, true);
  await request('me', null, former.token, 401);
  await request('me', null, oldSession, 401);
  await request('auth/login', { code: newCode.code }, null, 401);
  await request('auth/enroll', { code: unusedInvite.code, label: 'Delay' }, null, 401);
  assert.equal((await request('tickets/' + beforeExit.id, null, a)).data.ticket.author, 'ancien');
  assert.ok(!(await admin('accounts')).some((r) => r.id === 'ancien'));
  assert.ok(!(await admin('members', { project: 'engine' })).some((r) => r.account === 'ancien'));
  for (const action of ['invite', 'web-code', 'account', 'grant'])
    await admin(action, { account: 'ancien', project: 'engine', role: 'reader' }, a, 409);
  assert.equal((await admin('log')).filter((row) => row.action === 'remove-account').length, 1);
  await admin('account', { account: 'webreader' });
  await admin('account', { account: 'webreader' }, a, 409);
  assert.equal(
    (await admin('log')).filter((row) => row.action === 'account' && row.detail === 'webreader').length,
    1,
  );
  assert.ok(!(await admin('devices')).some((row) => row.account === 'webreader'));
  await admin('grant', { account: 'webreader', project: 'engine', role: 'reader' });
  const unused = await admin('web-code', { account: 'webreader' });
  await admin('revoke-device', { device: unused.id });
  await request('auth/login', { code: unused.code }, null, 401);
  const browserOnly = await admin('web-code', { account: 'webreader' });
  await request('auth/enroll', { code: browserOnly.code, label: 'unused' }, null, 401);
  const sessionOnly = (await request('auth/login', { code: browserOnly.code })).cookie.split(';')[0];
  assert.deepEqual(
    (await request('me', null, sessionOnly)).data.projects.map((p) => [p.id, p.role]),
    [['engine', 'reader']],
  );
  await request('admin', { action: 'invite', account: 'webreader' }, sessionOnly, 403);
  await admin('revoke', { account: 'webreader', project: 'engine' });
  assert.equal((await request('me', null, sessionOnly)).data.projects.length, 0);
  await admin('grant', { account: 'bob', project: 'engine', role: 'member' });
  await admin('grant', { account: 'caro', project: 'engine', role: 'reader' });
  await admin('grant', { account: 'bob', project: 'engine', role: 'manager' }, m, 403);
  await admin('invite', { account: 'alice' }, m, 403);
  assert.deepEqual(
    (await request('me', null, m)).data.projects.map((p) => p.id),
    ['engine'],
  );
  const loginCode = async (auth) => (await request('auth/code', {}, auth)).data.code;
  const revokedInvite = await admin('invite', { account: 'bob' }, m);
  const webCode = await loginCode(m);
  const login = await request('auth/login', { code: webCode });
  assert.match(login.cookie, /HttpOnly/);
  assert.match(login.cookie, /SameSite=Strict/);
  if (origin.startsWith('https:')) assert.match(login.cookie, /Secure/);
  const cookie = login.cookie.split(';')[0];
  await request('auth/login', { code: webCode }, null, 401);
  await request('me', null, cookie);
  await request('auth/code', {}, cookie, 403);
  await request('tickets', {}, cookie, 403);
  await request('tickets', {}, a, 403, { origin: 'https://example.org' });
  await request('me', null, webCode, 401);
  const draft = {
    project: 'engine',
    title: 'Fix the list',
    criteria: 'Exact list',
    scope: ['src'],
    origin: 'demande-1',
    proof: 'command',
    route: 'express',
    assignee: '*',
  };
  const create = async (edit = {}, auth = a, status = 201) =>
    (await request('tickets', { ...draft, ...edit }, auth, status)).data.ticket;
  const change = async (t, action, body = {}, auth = a, status = 200) =>
    (await request('tickets/' + t.id + '/' + action, { ...body, rev: t.rev }, auth, status)).data.ticket;
  const take = async (t, auth = a, status = 200) =>
    change(t, 'claim', { session: randomUUID() }, auth, status);
  await create({ criteria: '' }, a, 400);
  await create({}, r, 403);
  await create({ scope: ['../etc'] }, a, 400);
  const priv = await create({ title: 'Confidential', project: 'private' });
  await request('tickets/' + priv.id, null, m, 404);
  assert.equal((await request('tickets?q=Confidential', null, cookie)).data.total, 0);
  const dep = await create({ depends: [priv.id] });
  const hidden = JSON.stringify((await request('tickets/' + dep.id, null, m)).data);
  assert.doesNotMatch(hidden, new RegExp(priv.id + '|private|Confidential'));
  assert.equal(JSON.parse(hidden).ticket.hidden, 1);
  await take(dep, m, 409);
  await change(priv, 'edit', { depends: [dep.id] }, a, 409);
  await create({ depends: [priv.id], assignee: 'bob' }, m, 404);
  const first = await create();
  const concurrent = await Promise.all(
    [a, b].map((auth) =>
      request(
        'tickets/' + first.id + '/claim',
        { session: randomUUID(), rev: first.rev, watch: true },
        auth,
        null,
      ),
    ),
  );
  assert.deepEqual(concurrent.map((v) => v.status).sort(), [200, 409]);
  const [holder, other] = concurrent[0].status === 200 ? [a, b] : [b, a];
  let t = concurrent.find((v) => v.status === 200).data.ticket;
  const pulse = 'tickets/' + t.id + '/pulse';
  await request(pulse, { session: t.session }, other, 409);
  await request(pulse, { session: randomUUID() }, holder, 409);
  const heartbeat = await request(pulse, { session: t.session }, holder);
  const live = (await request('tickets/' + t.id, null, r)).data.ticket;
  assert.equal(live.rev, t.rev);
  assert.equal(live.lastSeen, heartbeat.data.seen);
  assert.equal(live.stale, false);
  await change(t, 'plan', { text: 'fraud' }, other, 403);
  const second = await create();
  await take(second, b, 409);
  t = await change(
    t,
    'ask',
    { text: 'Which sort?', choices: ['Date', 'Name'], recommendation: 'Stable by name.' },
    holder,
  );
  assert.equal(t.state, 'waiting');
  await request(pulse, { session: t.session }, holder, 409);
  assert.equal(t.lastSeen, undefined);
  let u = await take(second, m);
  t = await change(t, 'answer', { text: 'Name' }, a);
  await change(t, 'resume', { session: randomUUID() }, holder, 409);
  u = await change(u, 'stop', {}, m);
  u = await change(u, 'retire', {}, a);
  await take(u, m, 409);
  t = await change(t, 'resume', { session: randomUUID() }, holder);
  const evidence = {
    sha,
    base,
    files: ['src/main.ts'],
    gates: ['check', 'regression'],
    summary: 'Sort by name',
    complete: true,
  };
  await change(t, 'submit', { ...evidence, red: base }, holder, 409);
  await change(t, 'submit', { ...evidence, gates: ['unverified'] }, holder, 400);
  t = await change(
    t,
    'submit',
    { ...evidence, findings: ['A limit is missing'], files: ['.github/workflows/test.yml'] },
    holder,
  );
  assert.equal(t.risk, 'high');
  assert.equal(t.state, 'review');
  await change(t, 'land', { sha, delivery: 'main' }, holder, 409);
  t = await change(t, 'review', { sha, ok: true, text: 'Review passed' }, holder);
  await change(t, 'approve', { sha: base }, a, 409);
  await change(t, 'approve', { sha }, r, 403);
  t = await change(t, 'approve', { sha }, a);
  await change(t, 'land', { sha: base, delivery: 'main' }, holder, 409);
  t = await change(t, 'land', { sha, delivery: 'integration' }, holder);
  assert.equal(t.state, 'delivered');
  assert.equal(t.claim, undefined);
  assert.equal((await request('tickets/' + t.id, null, r)).data.events.length, t.rev);
  const follow = {
    index: 1,
    scope: ['src'],
    criteria: 'Cover the missing case',
    project: 'private',
    assignee: 'hidden',
  };
  await change(t, 'follow', follow, r, 403);
  await change(t, 'follow', { ...follow, index: 3 }, a, 404);
  const followup = await change(t, 'follow', follow, a);
  assert.equal(followup.state, 'open');
  assert.equal(followup.started, false);
  assert.equal(followup.project, t.project);
  assert.equal(followup.assignee, 'alice');
  assert.equal((await request('tickets/' + t.id, null, r)).data.followups['1'], followup.id);
  await change(t, 'follow', follow, a, 409);
  await create({ origin: 'finding-' + t.id + '-1' }, a, 400);
  assert.equal((await request('tickets?findings=1', null, r)).data.total, 1);
  let d = await take(priv);
  d = await change(d, 'submit', evidence);
  d = await change(d, 'land', { sha, delivery: 'integration' });
  assert.equal(d.state, 'delivered');
  const ready = await take(dep, m);
  assert.equal(ready.claim.account, 'bob');
  const tasks = [
    { title: 'Start', criteria: 'One', scope: ['src'] },
    { title: 'End', criteria: 'Two', scope: ['src'] },
  ];
  const series = { project: 'private', topic: 'Folder', design: 'One unit', tasks };
  await request('bundles', series, cookie, 403);
  await request('bundles', series, r, 404);
  await request('bundles', { ...series, tasks: [tasks[0], {}] }, a, 400);
  const {
    data: {
      tickets: [one, two],
    },
  } = await request('bundles', series, a, 201);
  assert.equal(two.blocked, 1);
  assert.equal(one.bundle, two.id);
  await create({ depends: [one.id] }, a, 409);
  let step1 = await take(one);
  step1 = await change(step1, 'plan', { text: 'One' });
  step1 = await change(step1, 'submit', {
    ...evidence,
    assumptions: ['Sort by name'],
    complete: false,
  });
  assert.equal(step1.state, 'landing');
  await change(step1, 'published', { link: 'https://forge.test/15', sha }, a, 409);
  await change(step1, 'land', { sha, delivery: 'step' });
  await take(two, b, 403);
  let step2 = await take(two);
  step2 = await change(step2, 'plan', { text: 'Two' });
  await change(step2, 'submit', { ...evidence, gates: ['check'] }, a, 409);
  step2 = await change(step2, 'submit', evidence);
  assert.equal(step2.state, 'approval');
  assert.deepEqual(step2.evidence.assumptions, [one.id + ' · Sort by name']);
  step2 = await change(step2, 'approve', { sha });
  step2 = await change(step2, 'published', { link: 'https://forge.test/15', sha });
  await change(step2, 'approve', { sha }, a, 409);
  await change(step2, 'correct', { text: 'Again' }, a, 409);
  await change(step2, 'merged', { sha, delivery: 'PR 15', link: 'https://forge.test/15' });
  await admin('revoke', { project: 'engine', account: 'bob' });
  await request('tickets/' + dep.id, null, m, 404);
  assert.equal((await request('tickets', null, cookie)).data.total, 0);
  await admin('revoke-device', { device: memberDevice });
  await request('auth/enroll', { code: revokedInvite.code, label: 'Delay' }, null, 401);
  await request('me', null, m, 401);
  await request('me', null, cookie, 401);
  const code2 = await loginCode(r);
  const s = await request('auth/login', { code: code2 });
  const browser = s.cookie.split(';')[0];
  await request('auth/logout', {}, browser);
  await request('me', null, browser, 401);
  return { a, request };
}
