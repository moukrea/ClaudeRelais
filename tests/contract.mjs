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
  await admin('pause', {}, m, 403);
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
  const change = async (t, action, body = {}, auth = a, status = 200, extra) =>
    (await request('tickets/' + t.id + '/' + action, { ...body, rev: t.rev }, auth, status, extra)).data
      .ticket;
  const take = async (t, auth = a, status = 200) =>
    change(t, 'claim', { session: randomUUID() }, auth, status);
  await create({ criteria: '' }, a, 400);
  // A long request is kept word for word.
  const whole = 'Keep this rule. '.repeat(1499) + 'The end.';
  assert.equal((await create({ origin: 'long-request', criteria: whole })).criteria, whole);
  await create({ origin: 'too-long', criteria: 'x'.repeat(24001) }, a, 400);
  const many = Array.from({ length: 65 }, (_, i) => `lib/part-${i}.mjs`);
  assert.equal((await create({ origin: 'wide', scope: many.slice(1) })).scope.length, 64);
  await create({ origin: 'too-wide', scope: many }, a, 400);
  await create({}, r, 403);
  await create({ scope: ['../etc'] }, a, 400);
  const priv = await create({ title: 'Confidential', project: 'private' });
  await request('tickets/' + priv.id, null, m, 404);
  assert.equal((await request('tickets?q=Confidential', null, cookie)).data.total, 0);
  // A search finds a ticket by its words, in any order and across its fields.
  const sought = await create({ title: 'Sort the ledger rows', criteria: 'Newest entry first' });
  const found = async (words) =>
    (await request('tickets?q=' + encodeURIComponent(words), null, a)).data.tickets.map((t) => t.id);
  for (const words of ['Sort the ledger', 'rows sort', 'entry LEDGER', '  newest   rows '])
    assert.deepEqual(await found(words), [sought.id], words);
  assert.deepEqual(await found('ledger absent'), []);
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
  const alerts = (await request('attention?space=studio', null, other)).data;
  assert.equal(alerts.rows.find((x) => x.id === t.id)?.kind, 'question');
  assert.doesNotMatch(JSON.stringify(alerts), /Which sort|Stable by name/);
  assert.deepEqual((await request('attention?space=studio&cursor=' + alerts.cursor, null, other)).data, {
    cursor: alerts.cursor,
  });
  assert.deepEqual((await request('attention', null, r)).data.rows, []);
  assert.deepEqual(Object.keys((await request('attention', null, cookie)).data), ['cursor']);
  assert.deepEqual((await request('attention?project=private', null, m)).data.projects, []);
  await request('attention', null, null, 401);
  await request(pulse, { session: t.session }, holder, 409);
  assert.equal(t.lastSeen, undefined);
  let u = await take(second, m);
  // A visit session settles what waits for its account, from the service's
  // own page: an answer, an approval or a correction. Nothing else.
  const page = { origin };
  const visit = (await request('auth/login', { code: await loginCode(other) })).cookie.split(';')[0];
  const reply = { text: 'Name', resume: true };
  await change(t, 'answer', reply, cookie, 403, page);
  await change(t, 'answer', reply, visit, 403);
  await change(t, 'answer', reply, visit, 403, { origin: 'https://example.org' });
  await change(t, 'stop', {}, visit, 403, page);
  await request('tickets', draft, visit, 403, page);
  await request('auth/code', {}, visit, 403, page);
  t = await change(t, 'answer', reply, visit, 200, page);
  assert.equal(
    (await request('attention', null, holder)).data.rows.find((x) => x.id === t.id).resume,
    1,
  );
  assert.equal((await request('attention', null, other)).data.rows.find((x) => x.id === t.id).resume, 0);
  await change(t, 'resume', { session: randomUUID() }, holder, 409);
  u = await change(u, 'stop', {}, m);
  u = await change(u, 'retire', {}, a);
  await take(u, m, 409);
  t = await change(t, 'resume', { session: randomUUID() }, holder);
  const measure = {
    role: 'worker',
    usage: { requests: 3, input: 13, read: 2000, write5: 21, output: 90, usd: 0.22 },
  };
  t = await change(t, 'usage', measure, holder);
  t = await change(t, 'usage', measure, holder);
  const answerCost = (await request('usage?project=engine', null, holder)).data.find(
    (x) => x.coordination,
  );
  assert.equal(answerCost.usage.requests, 6);
  assert.equal(answerCost.coordination.replyRuns, 1);
  assert.equal(answerCost.coordination.replyTokens, 2124);
  assert.equal(answerCost.coordination.replyRequests, 3);
  assert.equal(answerCost.coordination.replyCacheReads, 2000);
  assert.equal(answerCost.coordination.replyUsd, 0.22);
  assert.equal(answerCost.coordination.waiting, 0);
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
  await change(t, 'approve', { sha }, cookie, 403, page);
  await change(t, 'correct', { text: 'Rename it' }, cookie, 403, page);
  t = await change(t, 'approve', { sha }, visit, 200, page);
  assert.equal(t.evidence.approval, 'alice');
  await request('auth/logout', {}, visit);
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
  // A closing message reaches the next ticket whole.
  const closing = 'Left to do. '.repeat(333).trim();
  await change(d, 'submit', { ...evidence, summary: 'x'.repeat(4001) }, a, 400);
  d = await change(d, 'submit', { ...evidence, summary: closing });
  assert.equal(d.evidence.summary, closing);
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
  // A published interface crosses this boundary, access to the producer does not.
  await admin('project', { project: 'client', spaces: ['studio'] });
  await admin('grant', { project: 'client', account: 'bob', role: 'member' });
  const card = {
    provider: 'private',
    consumer: 'client',
    space: 'studio',
    version: 0,
    requests: true,
    contract: 'GET /v2/items returns a list',
  };
  await request('interfaces', card, m, 404);
  await request('interfaces', card, cookie, 403);
  await request('interfaces', card, a);
  await request('interfaces', card, a, 409);
  assert.equal((await request('interfaces?consumer=client', null, m)).data[0].contract, card.contract);
  assert.deepEqual((await request('interfaces?consumer=engine', null, m)).data, []);
  await create({ project: 'engine', uses: ['private'], assignee: 'bob' }, m, 409);
  const src = await create(
    {
      project: 'client',
      assignee: 'bob',
      uses: ['private'],
      topic: 'Hidden subject',
      title: 'Private issue',
    },
    m,
  );
  const ask = {
    project: 'private',
    id: src.id,
    rev: src.rev,
    space: 'studio',
    title: 'Expose labels',
    criteria: 'An item has a label',
    scope: ['src'],
  };
  await request('requests', ask, cookie, 403);
  await request('requests', { ...ask, project: 'client' }, m, 400);
  await request('requests', { ...ask, space: 'lab' }, m, 403);
  const sent = (await request('requests', ask, m, 201)).data;
  assert.equal(sent.target, undefined);
  assert.deepEqual(sent.source.outside, ['pending']);
  await request('requests', ask, m, 409);
  const received = (await request('tickets?inbox=1&project=private&q=Expose', null, a)).data;
  assert.equal(received.total, 1);
  assert.doesNotMatch(
    JSON.stringify(received),
    new RegExp(src.id + '|Hidden subject|Private issue|Office'),
  );
  const incoming = received.tickets[0];
  assert.equal(incoming.point.kind, 'request');
  await take(incoming, a, 409);
  await change(incoming, 'launch', {}, a, 409);
  await request('tickets/' + incoming.id, null, m, 404);
  const cursorPath = 'attention?project=client';
  const before = (await request(cursorPath, null, m)).data.cursor;
  const accepted = await change(incoming, 'accept');
  assert.equal(accepted.started, false);
  assert.deepEqual((await request('tickets/' + src.id, null, m)).data.ticket.outside, ['accepted']);
  await take(src, m, 409);
  const planned = async (ticket) => change(await take(ticket), 'plan', { text: 'Use the interface' });
  await change(await change(await planned(accepted), 'submit', evidence), 'land', {
    sha,
    delivery: 'integration',
  });
  const signal = (await request(cursorPath + '&cursor=' + before, null, m)).data;
  assert.equal(signal.rows.find((s) => s.id === src.id).kind, 'ready');
  assert.doesNotMatch(JSON.stringify(signal), new RegExp(incoming.id + '|Expose labels'));
  const src2 = await create({ project: 'client', assignee: 'bob' }, m);
  await request('requests', { ...ask, id: src2.id, title: 'Decline this' }, m, 201);
  const pending = (await request('tickets?project=private&inbox=1&q=Decline', null, a)).data.tickets[0];
  const declined = await change(pending, 'decline');
  await change(declined, 'reopen', {}, a, 409);
  assert.equal(
    (await request(cursorPath, null, m)).data.rows.find((s) => s.id === src2.id).kind,
    'blocked',
  );
  const plan = {
    space: 'studio',
    topic: 'Labels',
    design: 'Pass the label',
    tasks: [
      { ...tasks[0], project: 'private' },
      { ...tasks[1], project: 'client', uses: ['private'] },
    ],
  };
  await request('workspace-plans', plan, m, 404);
  await request('workspace-plans', { ...plan, tasks: [plan.tasks[0], plan.tasks[0]] }, a, 400);
  assert.equal((await request('tickets?topic=Labels', null, a)).data.total, 0);
  const [producer, consumer] = (await request('workspace-plans', plan, a, 201)).data.tickets;
  assert.equal(consumer.workspacePlan.id, producer.workspacePlan.id);
  assert.equal(consumer.proof, 'regression');
  await take(consumer, a, 409);
  await change(consumer, 'edit', { depends: [] }, a, 409);
  await change(await change(await planned(producer), 'submit', evidence), 'land', {
    sha,
    delivery: 'integration',
  });
  const partial = (await request('tickets?workspacePlan=' + producer.workspacePlan.id, null, m)).data;
  assert.equal(partial.total, 1);
  assert.equal(partial.tickets[0].needsAccess, true);
  const verifying = await planned(consumer);
  await change(verifying, 'submit', evidence, a, 409);
  await change(verifying, 'submit', { ...evidence, peers: [{ project: 'private', sha: base }] }, a, 409);
  const proof = await change(verifying, 'submit', { ...evidence, peers: [{ project: 'private', sha }] });
  assert.deepEqual(proof.evidence.peers, [{ project: 'private', sha }]);
  assert.equal(proof.evidence.checkedAt, proof.updated);
  const signed = await change(proof, 'land', { sha, delivery: 'integration' });
  const conditional = await create({
    project: 'client',
    depends: [signed.id],
    conditions: [{ id: signed.id, stage: 'deployed' }],
  });
  assert.equal(conditional.blocked, 1);
  const attestation = { sha, stage: 'deployed', reference: 'deploy-42' };
  await change(signed, 'attest', attestation, m, 403);
  await change(signed, 'attest', { ...attestation, sha: base }, a, 409);
  await change(
    signed,
    'attest',
    { ...attestation, reference: 'https://example.invalid/job?token=test' },
    a,
    400,
  );
  const released = await change(signed, 'attest', { ...attestation, stage: 'published' });
  await take(conditional, a, 409);
  assert.equal((await request('tickets/' + conditional.id, null, a)).data.ticket.blocked, 1);
  const deployed = await change(released, 'attest', attestation);
  assert.equal(deployed.milestones[0].at, released.updated);
  assert.equal(deployed.milestones[1].at, deployed.updated);
  await change(deployed, 'attest', attestation, a, 409);
  assert.equal((await request('tickets/' + conditional.id, null, a)).data.ticket.blocked, 0);
  assert.equal(
    (await request('attention?project=client', null, a)).data.rows.find((s) => s.id === conditional.id)
      .kind,
    'ready',
  );
  assert.deepEqual((await request('tickets/' + consumer.id, null, m)).data.ticket.evidence.peers, []);
  await request('interfaces', { ...card, version: 1, revoke: true }, a);
  assert.deepEqual((await request('interfaces?consumer=client', null, m)).data, []);
  await take((await request('tickets/' + src.id, null, m)).data.ticket, m, 409);
  await request('interfaces', { ...card, version: 2 }, a);
  await admin('update-project', { project: 'client', spaces: ['lab'] });
  await admin('update-project', { project: 'client', spaces: ['studio'] });
  assert.deepEqual((await request('interfaces?consumer=client', null, m)).data, []);
  await request('interfaces', { ...card, version: 3 }, a, 409);
  await admin('revoke', { project: 'client', account: 'bob' });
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
  // A project runs one ticket at a time until its administrator opens more places.
  await admin('project', { project: 'wide', spaces: ['studio'] });
  const places = async () =>
    (await request('me', null, a)).data.projects.find((p) => p.id === 'wide').parallel;
  assert.equal(await places(), 1);
  const wide = [];
  for (const title of ['First', 'Second', 'Third'])
    wide.push(await create({ title, project: 'wide', origin: 'wide-' + title }));
  wide[0] = await take(wide[0]);
  assert.match(
    (
      await request(
        'tickets/' + wide[1].id + '/claim',
        { session: randomUUID(), rev: wide[1].rev },
        a,
        409,
      )
    ).data.error,
    /as many tickets as it allows/,
  );
  await admin('update-project', { project: 'wide', parallel: 9 }, a, 400);
  await admin('update-project', { project: 'wide', parallel: 2 }, b, 200);
  assert.equal(await places(), 2);
  wide[1] = await take(wide[1]);
  assert.equal((await request('tickets/' + wide[2].id, null, a)).data.ticket.busy, true);
  await take(wide[2], a, 409);
  // Closing places never stops a ticket that already runs.
  await admin('update-project', { project: 'wide', parallel: 1 });
  wide[0] = await change(wide[0], 'ask', {
    text: 'Which one?',
    choices: ['A', 'B'],
    recommendation: 'A',
  });
  wide[1] = await change(wide[1], 'note', { text: 'Still running' });
  assert.equal(wide[1].state, 'working');
  await take(wide[2], a, 409);
  // What a person or their conversation does by hand takes no place, and needs none.
  let hand = await create({ title: 'By hand', project: 'wide', origin: 'wide-hand' });
  hand = await change(hand, 'claim', { session: randomUUID(), manual: true });
  assert.deepEqual([hand.state, hand.claim.manual], ['working', true]);
  await take(wide[2], a, 409);
  await change(await change(wide[1], 'stop', {}), 'retire', {});
  assert.equal((await request('tickets/' + wide[2].id, null, a)).data.ticket.busy, false);
  wide[2] = await take(wide[2]);
  // An agent that takes it over counts like any other.
  hand = await change(hand, 'stop', {});
  await change(hand, 'resume', { session: randomUUID() }, a, 409);
  await change(await change(wide[2], 'stop', {}), 'retire', {});
  hand = await change(hand, 'resume', { session: randomUUID() });
  assert.equal(hand.claim.manual, undefined);
  await change(await change(hand, 'stop', {}), 'retire', {});
  // A ticket may name the model and effort of its sessions, and drop them later.
  await create({ origin: 'tuned-0', model: '--help' }, a, 400);
  await create({ origin: 'tuned-0', effort: 'huge' }, a, 400);
  let tuned = await create({ origin: 'tuned-1', model: 'claude-sonnet-5-5', effort: 'medium' });
  assert.deepEqual([tuned.model, tuned.effort], ['claude-sonnet-5-5', 'medium']);
  tuned = await change(tuned, 'edit', { model: '', effort: 'low' });
  assert.deepEqual([tuned.model, tuned.effort], [undefined, 'low']);
  // A report ticket ends with a text. It changes no file and approving it closes it.
  await admin('project', { project: 'notes', spaces: ['studio'] });
  const head = 'e'.repeat(40);
  const asked = { project: 'notes', proof: 'report', scope: [], route: 'express', risk: 'high' };
  await create({ ...asked, origin: 'study-0', keepTests: true }, a, 400);
  let study = await create({ ...asked, origin: 'study-1', title: 'Compare the two queues' });
  assert.deepEqual([study.route, study.risk], ['delegated', 'low']);
  study = await take(study);
  study = await change(study, 'plan', { text: 'Read both queues, then compare' });
  const result = {
    summary: 'The second queue is simpler',
    report: '# Result\n\nKeep the second queue.',
  };
  await change(study, 'submit', { ...result, sha: head, base: 'f'.repeat(40) }, a, 409);
  await change(study, 'submit', { ...result, sha: head, base: head, files: ['queue.ts'] }, a, 409);
  await change(study, 'submit', { summary: 'No text', sha: head, base: head }, a, 400);
  study = await change(study, 'submit', { ...result, sha: head, base: head });
  assert.deepEqual(
    [study.state, study.point.kind, study.point.text],
    ['approval', 'delivery', 'Approve the report after reading it.'],
  );
  assert.equal(study.evidence.report, result.report);
  study = await change(study, 'approve', { sha: head });
  assert.deepEqual([study.state, study.delivery, study.claim], ['delivered', 'Report', undefined]);
  // A note can still be added once the ticket is closed, and may be long.
  const remark = 'Read again a month later.\n' + 'x'.repeat(11900);
  await change(study, 'note', { text: 'x'.repeat(12001) }, a, 400);
  study = await change(study, 'note', { text: remark });
  assert.equal(study.state, 'delivered');
  const [last] = (await request('tickets/' + study.id, null, a)).data.events;
  assert.deepEqual([last.action, last.detail], ['note', remark]);
  await change(study, 'stop', {}, a, 409);
  // A review cut short keeps the commit it was reading. Its device takes up the
  // review alone when it asks to; otherwise the work starts again.
  const work = { sha, base, files: ['src/main.ts'], gates: ['check', 'regression'], summary: 'Done' };
  await admin('project', { project: 'reads', spaces: ['studio'] });
  let reviewed = await take(await create({ project: 'reads', risk: 'high' }));
  reviewed = await change(reviewed, 'plan', { text: 'Sort, then check' });
  if (reviewed.state === 'waiting') {
    reviewed = await change(reviewed, 'answer', { text: 'Go', approve: true, resume: true });
    reviewed = await change(reviewed, 'resume', { session: randomUUID(), review: true });
    assert.equal(reviewed.state, 'working');
  }
  reviewed = await change(reviewed, 'submit', { ...work, complete: true });
  assert.equal(reviewed.state, 'review');
  reviewed = await change(reviewed, 'incident', { text: 'Request limit reached.' });
  assert.deepEqual(
    [reviewed.state, reviewed.point.kind, reviewed.point.step],
    ['paused', 'machine', 'review'],
  );
  reviewed = await change(reviewed, 'resume', { session: randomUUID(), review: true });
  assert.deepEqual([reviewed.state, reviewed.evidence.sha, reviewed.point], ['review', sha, undefined]);
  reviewed = await change(reviewed, 'stop', {});
  assert.deepEqual([reviewed.point.kind, reviewed.point.step], ['pause', 'review']);
  reviewed = await change(reviewed, 'resume', { session: randomUUID() });
  assert.deepEqual([reviewed.state, reviewed.evidence], ['working', undefined]);
  // A pause during the work leaves nothing to review.
  reviewed = await change(reviewed, 'stop', {});
  assert.equal(reviewed.point.step, undefined);
  reviewed = await change(reviewed, 'resume', { session: randomUUID(), review: true });
  assert.equal(reviewed.state, 'working');
  // A refused review sends the work back: only a new commit can be reviewed.
  reviewed = await change(reviewed, 'submit', { ...work, complete: true });
  reviewed = await change(reviewed, 'review', { sha, ok: false, text: 'Not sorted' });
  assert.equal(reviewed.point?.step, undefined);
  await change(reviewed, 'retire', {});
  // Work done without a plan: a sensitive ticket or one without a scope needs
  // none, and the launcher alone says whether the change must be reviewed.
  await admin('project', { project: 'light', spaces: ['studio'] });
  const light = async (body) => take(await create({ project: 'light', route: 'delegated', ...body }));
  const done = { ...work, complete: true, plain: true };
  let simple = await light({ scope: [] });
  assert.equal(simple.risk, 'low');
  await change(simple, 'submit', { ...work, complete: true }, a, 409);
  simple = await change(simple, 'usage', { usage: { requests: 3, usd: 0.5 }, role: 'worker' });
  simple = await change(simple, 'usage', {
    usage: { requests: 1, usd: 0.25 },
    role: 'worker',
    partial: true,
  });
  simple = await change(simple, 'usage', { usage: { requests: 2, usd: 0.1 }, role: 'review' });
  // Requests that only kept the cache during a command are counted apart.
  const paced = { usage: { requests: 3, usd: 0.25 }, role: 'worker', waits: 2 };
  await change(simple, 'usage', { ...paced, waits: 4 }, a, 400);
  await change(simple, 'usage', { ...paced, waits: 0.5 }, a, 400);
  simple = await change(simple, 'usage', paced);
  assert.deepEqual(simple.costs, {
    worker: { requests: 7, usd: 1, waits: 2 },
    review: { requests: 2, usd: 0.1 },
  });
  await change(simple, 'submit', { ...done, known: ['x'.repeat(301)] }, a, 400);
  await change(simple, 'submit', { ...done, known: Array(21).fill('x') }, a, 400);
  simple = await change(simple, 'submit', {
    ...done,
    files: ['elsewhere.ts'],
    known: ['an old defect'],
  });
  assert.deepEqual(
    [simple.state, simple.risk, simple.plan, simple.evidence.known],
    ['landing', 'low', undefined, ['an old defect']],
  );
  await change(simple, 'land', { sha, delivery: 'Local' });
  const weighed = await change(await light({}), 'submit', { ...done, high: true });
  assert.deepEqual([weighed.state, weighed.risk], ['review', 'high']);
  await change(await change(weighed, 'stop', {}), 'retire', {});
  // Asked for at creation, a review is due whatever the launcher says.
  const wanted = await change(await light({ risk: 'high' }), 'submit', done);
  assert.equal(wanted.state, 'review');
  await change(await change(wanted, 'stop', {}), 'retire', {});
  // A sensitive path the scope only names is no such request: a change that
  // leaves it alone is not reviewed for it.
  const named = await light({ scope: ['src', 'migrations'] });
  assert.deepEqual([named.risk, named.byScope], ['high', true]);
  const spared = await change(named, 'submit', done);
  assert.deepEqual([spared.state, spared.risk, spared.byScope], ['landing', 'low', undefined]);
  await change(spared, 'land', { sha, delivery: 'Local' });
  const reached = await change(await light({ scope: ['migrations'] }), 'submit', {
    ...done,
    high: true,
  });
  assert.deepEqual([reached.state, reached.risk, reached.byScope], ['review', 'high', undefined]);
  await change(await change(reached, 'stop', {}), 'retire', {});
  // Asked for as well, the review stays. Before work starts the risk follows
  // the scope, and a request for it outlives the path.
  const both = await create({
    project: 'light',
    route: 'delegated',
    scope: ['migrations'],
    risk: 'high',
  });
  assert.deepEqual([both.risk, both.byScope], ['high', undefined]);
  let moved = await create({ project: 'light', route: 'delegated', scope: ['migrations'] });
  moved = await change(moved, 'edit', { scope: ['src'] });
  assert.deepEqual([moved.risk, moved.byScope], ['low', undefined]);
  moved = await change(moved, 'edit', { scope: ['migrations'], risk: 'high' });
  moved = await change(moved, 'edit', { scope: ['src'] });
  assert.deepEqual([moved.risk, moved.byScope], ['high', undefined]);
  for (const left of [both, moved]) await change(left, 'retire', {});
  // Past 500 files a folder stands for all it holds, and only the launcher has
  // compared those with the scope. A sensitive one still wants its review.
  for (const [file, risk] of [
    ['src/pages/ (812)', 'low'],
    ['infra/ (812)', 'high'],
    ['other.ts', 'high'],
  ]) {
    let wide = await change(await light({ scope: ['src/pages/home.ts'] }), 'plan', {
      text: 'Move them',
    });
    wide = await change(wide, 'submit', { ...work, complete: true, files: [file] });
    assert.equal(wide.risk, risk, file);
    if (risk === 'low') await change(wide, 'land', { sha, delivery: 'Local' });
    else await change(await change(wide, 'stop', {}), 'retire', {});
  }
  // A project sets how many questions a ticket may ask. One more pauses the
  // ticket for a rewrite. A question may be long and offer up to six options.
  await admin('project', { project: 'talk', spaces: ['studio'] });
  const limitOf = async () =>
    (await request('me', null, a)).data.projects.find((p) => p.id === 'talk').questions;
  assert.equal(await limitOf(), 2);
  const question = (n) => ({ text: 'Question ' + n + '?', choices: ['A', 'B'], recommendation: 'A' });
  const talk = async (count) => {
    let t = await take(await create({ project: 'talk', origin: 'talk-' + randomUUID().slice(0, 8) }));
    for (let n = 1; n <= count; n++) {
      t = await change(t, 'ask', question(n));
      if (t.state !== 'waiting') break;
      t = await change(t, 'answer', { text: 'A', resume: true });
      t = await change(t, 'resume', { session: randomUUID() });
    }
    return t;
  };
  let third = await talk(3);
  assert.deepEqual(
    [third.state, third.point.kind, third.point.text, third.questions],
    ['paused', 'return', 'One question too many. Clarify the ticket. Question 3?', 3],
  );
  await change(third, 'answer', { text: 'A' }, a, 409);
  assert.equal(
    (await request('tickets/' + third.id, null, a)).data.events[0].detail,
    'One question too many. Clarify the ticket. Question 3?\n\n1. A\n2. B\nRecommended: A',
  );
  await change(third, 'retire', {});
  await admin('update-project', { project: 'talk', questions: 0 }, a, 400);
  await admin('update-project', { project: 'talk', questions: 101 }, a, 400);
  await admin('update-project', { project: 'talk', questions: 4 });
  assert.equal(await limitOf(), 4);
  // Opening places leaves the question limit alone.
  await admin('update-project', { project: 'talk', parallel: 2 });
  assert.equal(await limitOf(), 4);
  let fourth = await talk(3);
  assert.deepEqual([fourth.state, fourth.questions], ['working', 3]);
  const long = {
    text: 'Context. '.repeat(440) + 'Which one?',
    choices: ['One', 'Two', 'Three', 'Four', 'Five', 'x'.repeat(400)],
    recommendation: 'r'.repeat(600),
  };
  await change(fourth, 'ask', { ...long, text: long.text + 'x'.repeat(40) }, a, 400);
  await change(fourth, 'ask', { ...long, choices: [...long.choices, 'Seven'] }, a, 400);
  await change(fourth, 'ask', { ...long, choices: ['x'.repeat(401), 'Two'] }, a, 400);
  fourth = await change(fourth, 'ask', long);
  assert.deepEqual(
    [
      fourth.state,
      fourth.point.kind,
      fourth.point.text.length,
      fourth.point.choices.length,
      fourth.questions,
    ],
    ['waiting', 'question', 3970, 6, 4],
  );
  // The statistics follow the limit of the project, not a fixed one.
  const talked = (await request('usage?project=talk', null, a)).data;
  const told = (key) => talked.reduce((sum, row) => sum + (row.coordination?.[key] ?? 0), 0);
  assert.deepEqual([told('questions'), told('returned'), told('waiting')], [7, 0, 1]);
  // A question may show images and one sound. The device working on the
  // ticket uploads them one by one, then names them in its question.
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const wav = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([40, 0, 0, 0]),
    Buffer.from('WAVEfmt '),
    Buffer.alloc(32),
  ]).toString('base64');
  const { token: guest } = await invite('guest', 'Laptop');
  let shown = await create({ project: 'talk', origin: 'talk-media' });
  const media = 'tickets/' + shown.id + '/media';
  await request(media, { n: 1, name: 'before.png', data: png }, a, 409);
  shown = await take(shown);
  await request(media, { n: 1, name: 'before.png', data: png }, b, 409);
  await request(media, { n: 1, name: 'before.png', data: png }, guest, 404);
  await request(media, { n: 8, name: 'before.png', data: png }, a, 400);
  await request(media, { n: 1, name: '../before.png', data: png }, a, 400);
  await request(media, { n: 1, name: 'page.html', data: btoa('<script>alert(1)</script>') }, a, 415);
  await request(media, { n: 1, name: 'not.png', data: 'not base64!' }, a, 400);
  await request(media, { n: 1, name: 'big.png', data: png.slice(0, 16) + 'A'.repeat(1398104) }, a, 400);
  await request(media, { n: 1, name: 'huge.png', data: 'A'.repeat(1600000) }, a, 413);
  assert.deepEqual((await request(media, { n: 1, name: 'before.png', data: png }, a, 201)).data, {
    n: 1,
    type: 'image/png',
    name: 'before.png',
    size: 70,
  });
  for (const n of [2, 3, 4, 5, 6]) await request(media, { n, name: n + '.png', data: png }, a, 201);
  await request(media, { n: 7, name: 'tone.wav', data: wav }, a, 201);
  const choice = { text: 'Which screen?', choices: ['Before', 'After'], recommendation: 'After' };
  await change(shown, 'ask', { ...choice, media: [1, 1] }, a, 400);
  await change(shown, 'ask', { ...choice, media: 'all' }, a, 400);
  // Seven images is one too many: the seventh place is for a sound.
  await request(media, { n: 7, name: '7.png', data: png }, a, 201);
  await change(shown, 'ask', { ...choice, media: [1, 2, 3, 4, 5, 6, 7] }, a, 400);
  await request(media, { n: 7, name: 'tone.wav', data: wav }, a, 201);
  shown = await change(shown, 'ask', { ...choice, media: [7, 1, 2] });
  assert.deepEqual(shown.point.media, [
    { n: 1, type: 'image/png', name: 'before.png', size: 70 },
    { n: 2, type: 'image/png', name: '2.png', size: 70 },
    { n: 7, type: 'audio/wav', name: 'tone.wav', size: 48 },
  ]);
  // Anyone who sees the ticket reads the attachment. What was not named is gone.
  const read = (await request(media + '/1?json=1', null, b)).data;
  assert.deepEqual([read.type, read.name, read.size, read.data], ['image/png', 'before.png', 70, png]);
  const raw = await send(
    new Request(origin + '/api/' + media + '/7', { headers: { authorization: 'Bearer ' + b } }),
  );
  assert.deepEqual(
    [
      raw.status,
      raw.headers.get('content-type'),
      Buffer.from(await raw.arrayBuffer()).toString('base64'),
    ],
    [200, 'audio/wav', wav],
  );
  await request(media + '/3?json=1', null, a, 404);
  await request(media + '/1?json=1', null, guest, 404);
  await request(media + '/1?json=1', null, null, 401);
  await request(media, { n: 3, name: 'late.png', data: png }, a, 409);
  const seen = (await request('attention?questions=1', null, a)).data.rows.find(
    (x) => x.id === shown.id,
  );
  assert.deepEqual(
    seen.question.media.map((x) => x.n),
    [1, 2, 7],
  );
  // The attachments leave with the question.
  // A person answers with files too, and at length. Each file is uploaded
  // first, belongs to its author, and stays with the entry that shows it.
  const files = 'tickets/' + shown.id + '/files';
  await request(files, { name: 'seen.png', data: png }, guest, 404);
  await request(files, { name: 'page.html', data: btoa('<script>alert(1)</script>') }, a, 415);
  for (const [n, name, data] of [
    [1, 'seen.png', png],
    [2, 'said.wav', wav],
    [3, 'unsent.png', png],
  ])
    assert.equal((await request(files, { name, data }, a, 201)).data.n, n);
  assert.equal((await request('tickets/' + shown.id, null, a)).data.files, undefined);
  await change(shown, 'answer', { text: 'After', files: [1, 1] }, a, 400);
  await change(shown, 'answer', { text: 'After', files: [9] }, a, 400);
  await change(shown, 'answer', { text: 'x'.repeat(12001) }, a, 400);
  shown = await change(shown, 'answer', { text: 'After', resume: true, files: [2, 1] });
  assert.equal(shown.point, undefined);
  const answered = (await request('tickets/' + shown.id, null, b)).data;
  assert.deepEqual(answered.files, [
    { rev: shown.rev, n: 1, type: 'image/png', name: 'seen.png', size: 70 },
    { rev: shown.rev, n: 2, type: 'audio/wav', name: 'said.wav', size: 48 },
  ]);
  assert.equal((await request(files + '/2?json=1', null, b)).data.data, wav);
  await request(files + '/1?json=1', null, guest, 404);
  // Already shown: it cannot be moved to another entry.
  await change(shown, 'note', { text: 'Again', files: [1] }, a, 400);
  // The history keeps the question whole: the option left aside, the
  // recommendation and the names of the files it showed.
  assert.deepEqual(
    (await request('tickets/' + shown.id, null, a)).data.events
      .slice(0, 2)
      .map((e) => [e.action, e.detail]),
    [
      ['answer', 'After'],
      [
        'ask',
        'Which screen?\n\n1. Before\n2. After\nRecommended: After\nAttached: before.png, 2.png, tone.wav',
      ],
    ],
  );
  await request(media + '/1?json=1', null, a, 404);
  shown = await change(shown, 'resume', { session: randomUUID() });
  await request(media, { n: 1, name: 'again.png', data: png }, a, 201);
  shown = await change(shown, 'ask', choice);
  assert.equal(shown.point.media, undefined);
  await request(media + '/1?json=1', null, a, 404);
  // Long texts come back whole, and a history is read 200 entries at a time.
  const words = 'Word by word. '.repeat(850).trim();
  let spoken = await take(await create({ project: 'talk', origin: 'talk-long' }));
  spoken = await change(spoken, 'ask', choice);
  spoken = await change(spoken, 'answer', { text: words, resume: true });
  assert.equal(spoken.lastAnswer, words);
  for (let k = 0; k < 203; k++) spoken = await change(spoken, 'note', { text: 'Note ' + k });
  const latest = (await request('tickets/' + spoken.id, null, a)).data.events;
  assert.deepEqual([latest.length, latest[0].detail], [200, 'Note 202']);
  const older = (await request('tickets/' + spoken.id + '?before=' + latest.at(-1).rev, null, a)).data;
  assert.deepEqual(older.events.map((e) => e.detail).slice(0, 4), ['Note 2', 'Note 1', 'Note 0', words]);
  assert.equal(older.events.at(-1).rev, 1);
  assert.equal(older.ticket.rev, spoken.rev);
  await request('tickets/' + spoken.id + '?before=none', null, a, 400);
  // The whole list, page by page, then only what has changed since.
  const pages = [];
  for (let next = ''; next !== undefined; ) {
    const page = (await request('tickets?limit=3' + (next && '&after=' + next), null, a)).data;
    pages.push(...page.tickets.map((x) => x.id));
    next = page.next;
  }
  const all = (await request('tickets?limit=100', null, a)).data;
  assert.equal(all.next, undefined);
  assert.deepEqual(
    pages,
    all.tickets.map((x) => x.id),
  );
  assert.ok(pages.length > 6 && new Set(pages).size === pages.length && pages.length === all.total);
  const recent = (await request('tickets?since=' + spoken.updated, null, a)).data;
  assert.ok(
    recent.total >= 1 && recent.total < all.total && recent.tickets.some((x) => x.id === spoken.id),
  );
  await request('tickets?after=soon', null, a, 400);
  await request('tickets?since=yesterday', null, a, 400);
  await request('tickets?order=priority&after=1-' + spoken.id, null, a, 400);
  // A history imported from elsewhere can be sent again, and extended when it
  // grew: what is known here must be the beginning of what arrives, and the
  // ticket must not have moved in this store since.
  const thread = (id, events, state = 'open') => ({
    id,
    rev: events.length,
    created: 1000,
    updated: 1000 + events.length,
    data: {
      title: 'Imported thread',
      criteria: 'Kept as it was',
      origin: 'thread-' + id,
      proof: 'command',
      scope: ['src'],
      usage: {},
      state,
    },
    events: events.map((e, k) => ({
      rev: k + 1,
      at: 1000 + k,
      actor: 'alice',
      device: 'Elsewhere',
      ...e,
    })),
  });
  const bring = async (records, status) =>
    (await request('admin/import', { project: 'talk', records }, a, status)).data;
  const begun = [{ action: 'create', detail: 'Imported thread' }];
  const longer = [
    ...begun,
    { action: 'note', detail: 'One more line' },
    { action: 'retire', detail: 'Dropped' },
  ];
  const kept = 'R-00000000A1',
    touched = 'R-00000000A2';
  assert.deepEqual(await bring([thread(kept, begun)]), { imported: 1, skipped: 0, updated: 0 });
  assert.deepEqual(await bring([thread(kept, begun)]), { imported: 0, skipped: 1, updated: 0 });
  await bring([thread(kept, [{ action: 'create', detail: 'Another start' }, longer[1]])], 409);
  assert.deepEqual(await bring([thread(kept, longer, 'retired')]), {
    imported: 0,
    skipped: 0,
    updated: 1,
  });
  const extended = (await request('tickets/' + kept, null, a)).data;
  assert.deepEqual(
    [extended.ticket.state, extended.ticket.rev, extended.events.map((e) => e.action)],
    ['retired', 4, ['migrate', 'retire', 'note', 'create']],
  );
  assert.deepEqual(await bring([thread(kept, longer, 'retired')]), {
    imported: 0,
    skipped: 1,
    updated: 0,
  });
  // The shorter history is no longer the one known here.
  await bring([thread(kept, begun)], 409);
  await bring([thread(touched, begun)]);
  const noted = await change((await request('tickets/' + touched, null, a)).data.ticket, 'note', {
    text: 'Seen here',
  });
  assert.match(
    (await bring([thread(touched, longer, 'retired')], 409)).error,
    /changed here since its import/,
  );
  const untouched = (await request('tickets/' + touched, null, a)).data.ticket;
  assert.deepEqual([untouched.rev, untouched.state], [noted.rev, 'open']);
  // A long history weighs more than a ticket, and each event is kept as it
  // was written, spaces at both ends included.
  const line = (k) => ({ action: 'note', detail: ' ' + k + ' ' + 'é'.repeat(10990) + '\n' });
  const heavy = 'R-00000000A3';
  const lengthy = [...begun, ...Array.from({ length: 150 }, (_, k) => line(k))];
  assert.deepEqual(await bring([thread(heavy, lengthy)]), { imported: 1, skipped: 0, updated: 0 });
  const written = (await request('tickets/' + heavy, null, a)).data.events;
  assert.equal(written.length, 152);
  assert.deepEqual(
    [written.at(-2).detail === line(0).detail, written[1].detail === line(149).detail],
    [true, true],
  );
  assert.deepEqual(
    await bring([thread(heavy, [...lengthy, { action: 'retire', detail: 'Dropped' }], 'retired')]),
    { imported: 0, skipped: 0, updated: 1 },
  );
  assert.equal((await request('tickets/' + heavy, null, a)).data.events[1].detail, 'Dropped');
  const beyond = [...begun, ...Array.from({ length: 200 }, (_, k) => line(k))];
  await bring([thread('R-00000000A4', beyond)], 413);
  // A general pause: nothing is claimed or resumed, and answers are still recorded.
  await admin('project', { project: 'hold', spaces: ['studio'], parallel: 2 });
  const held = (n) => create({ project: 'hold', origin: 'hold-' + n });
  let waiting = await change(await take(await held(1)), 'ask', question(1));
  const idle = await held(2);
  const watch = async () => (await request('attention', null, a)).data.cursor;
  const quiet = await watch();
  assert.deepEqual(await admin('pause'), { paused: true });
  assert.equal((await request('me', null, a)).data.paused, true);
  assert.equal((await request('me?overview=1', null, a)).data.paused, true);
  assert.notEqual(await watch(), quiet);
  assert.match(
    (await request('tickets/' + idle.id + '/claim', { session: randomUUID(), rev: idle.rev }, a, 409))
      .data.error,
    /Launches are paused/,
  );
  waiting = await change(waiting, 'answer', { text: 'A', resume: true });
  assert.deepEqual([waiting.state, waiting.lastAnswer], ['paused', 'A']);
  await change(waiting, 'resume', { session: randomUUID() }, a, 409);
  assert.deepEqual(await admin('pause', { on: false }), { paused: false });
  assert.equal((await request('me', null, a)).data.paused, undefined);
  waiting = await change(waiting, 'resume', { session: randomUUID() });
  assert.equal(waiting.state, 'working');
  assert.equal((await take(idle)).state, 'working');
  // The project lets its checks approve: the history says that no person did,
  // and what only a person can judge still waits for one.
  const project = async (id) => (await request('me', null, a)).data.projects.find((p) => p.id === id);
  await admin('project', { project: 'alone', spaces: ['studio'] });
  assert.equal((await project('alone')).approval, 'person');
  await admin('update-project', { project: 'alone', approval: 'nobody' }, a, 400);
  await admin('update-project', { project: 'alone', approval: 'checks' });
  assert.equal((await project('alone')).approval, 'checks');
  const solo = async (body = {}) =>
    take(await create({ project: 'alone', route: 'delegated', proof: 'command', ...body }));
  const handed = { ...work, plain: true, complete: false };
  let free = await change(await solo(), 'submit', handed);
  assert.deepEqual([free.state, free.evidence.approval], ['landing', 'auto:checks']);
  const detail = async (t) => (await request('tickets/' + t.id, null, a)).data.events[0].detail;
  assert.equal(
    await detail(free),
    'Done\n\nApproved by the rule of the project: the checks have passed.',
  );
  // A delivery cut short keeps its commit: its device takes it up from there.
  free = await change(free, 'incident', { text: 'Deployment failed.' });
  assert.deepEqual([free.state, free.point.step, free.evidence.sha], ['paused', 'landing', sha]);
  free = await change(free, 'resume', { session: randomUUID(), landing: true });
  assert.deepEqual([free.state, free.evidence.approval], ['landing', 'auto:checks']);
  const stages = [
    { stage: 'merged', reference: 'abc123' },
    { stage: 'deployed', reference: 'abc123' },
  ];
  const put = { sha, delivery: 'main' };
  await change(free, 'land', { ...put, stages: [stages[0], stages[0]] }, a, 409);
  await change(free, 'land', { ...put, stages: [{ stage: 'done', reference: 'x' }] }, a, 400);
  await change(free, 'land', { ...put, stages: [{ stage: 'merged', reference: '../x' }] }, a, 400);
  free = await change(free, 'land', { ...put, stages });
  assert.deepEqual(
    free.milestones.map((m) => [m.stage, m.reference, m.by, m.auto]),
    stages.map((m) => [m.stage, m.reference, 'alice', true]),
  );
  let checked = await change(await solo(), 'submit', { ...handed, high: true });
  assert.equal(checked.state, 'review');
  checked = await change(checked, 'review', { sha, ok: true, text: 'Read in full' });
  assert.deepEqual([checked.state, checked.evidence.approval], ['landing', 'auto:review']);
  // Its device watches the request and merges it: nobody is asked meanwhile.
  const asks = async () => (await request('tickets?inbox=1&project=alone', null, a)).data.total;
  const signals = async () =>
    (await request('attention?project=alone', null, a)).data.rows.filter((s) => s.kind === 'forge');
  const address = 'https://forge.test/21';
  checked = await change(checked, 'published', { sha, link: address, auto: true });
  assert.ok(checked.point.until > Date.now() + 3600000);
  assert.deepEqual([await asks(), (await signals()).length], [0, 0]);
  // Once merged, its project may be deployed for hours: nobody is asked either.
  const under = { text: 'Merged. Deployment under way.', lasts: 30000 };
  checked = await change(checked, 'note', under, b);
  assert.notEqual(checked.point.text, under.text);
  for (const lasts of [0, 1.5, 172801, null]) await change(checked, 'note', { ...under, lasts }, a, 400);
  checked = await change(checked, 'note', under);
  assert.equal(checked.point.text, under.text);
  assert.ok(Math.abs(checked.point.until - Date.now() - 30000_000) < 60_000);
  assert.deepEqual([await asks(), (await signals()).length], [0, 0]);
  // Only that device gives up, and the reason then reaches a person at once.
  checked = await change(checked, 'note', { text: 'Seen', stuck: true }, b);
  assert.ok(checked.point.until);
  checked = await change(checked, 'note', { text: 'Review required', stuck: true });
  const why = { kind: 'forge', text: 'Review required', choices: ['Check'], news: checked.rev };
  assert.deepEqual(checked.point, why);
  assert.deepEqual([await asks(), (await signals()).length], [1, 1]);
  await change(checked, 'merged', { sha, link: address, delivery: address, stages }, a, 409);
  checked = await change(checked, 'merged', {
    sha,
    link: address,
    delivery: address,
    stages: [stages[1]],
  });
  assert.deepEqual([checked.state, checked.milestones.length], ['delivered', 1]);
  // They merge one themselves, and were told of it. What its deployment then
  // stops on is news: the same again is not, nor is any other note.
  let byPerson = await change(await change(await solo(), 'submit', handed), 'published', {
    sha,
    link: address,
  });
  const alerted = async () => (await signals()).map((s) => s.revision);
  assert.deepEqual(await alerted(), [byPerson.rev]);
  byPerson = await change(await change(byPerson, 'note', { text: 'Seen' }), 'note', under);
  assert.deepEqual(await alerted(), []);
  byPerson = await change(byPerson, 'note', { text: 'Deployment failed', stuck: true });
  const failed = byPerson.rev;
  assert.deepEqual(await alerted(), [failed]);
  byPerson = await change(byPerson, 'note', { text: 'Deployment failed', stuck: true });
  byPerson = await change(byPerson, 'note', { text: 'Seen' });
  assert.deepEqual(await alerted(), [failed]);
  await change(byPerson, 'retire');
  for (const [body, sent] of [
    [{ proof: 'visual' }, handed],
    [{}, { ...handed, assumptions: ['The old format is gone'] }],
  ]) {
    const judged = await change(await solo(body), 'submit', sent);
    assert.deepEqual([judged.state, judged.evidence.approval], ['approval', undefined]);
    await change(judged, 'retire', {});
  }
  const recited = await change(await solo({ proof: 'report' }), 'submit', {
    ...result,
    sha: head,
    base: head,
    plain: true,
  });
  assert.deepEqual(
    [recited.state, recited.delivery, recited.claim, recited.evidence.approval],
    ['delivered', 'Report', undefined, 'auto:report'],
  );
  const sketched = await change(await solo({ risk: 'high' }), 'plan', { text: 'Move the key' });
  assert.deepEqual([sketched.state, sketched.planOK], ['working', true]);
  await change(await change(sketched, 'stop', {}), 'retire', {});
  // A ticket is not ready before its time. Asked for by name, it still starts.
  await create({ project: 'alone', notBefore: 'tomorrow' }, a, 400);
  const at = Date.now() + 3600000;
  let later = await create({ project: 'alone', notBefore: at });
  later = await change(later, 'launch', {});
  const startable = async () => (await request('tickets?ready=1&project=alone', null, a)).data.total;
  assert.deepEqual([later.notBefore, later.ready, await startable()], [at, false, 0]);
  later = await change(later, 'edit', { notBefore: 0 });
  later = await change(later, 'launch', {});
  assert.deepEqual([later.notBefore, later.ready, await startable()], [undefined, true, 1]);
  later = await change(later, 'edit', { notBefore: at });
  assert.equal((await take(later)).state, 'working');
  // A team shares one list. A ticket offered to everyone belongs to whoever
  // takes it, and returns to the list when that person gives it back.
  const { token: dana } = await invite('dana', 'Studio');
  await admin('project', { project: 'team', spaces: ['studio'] });
  await admin('update-project', { project: 'team', parallel: 8 });
  await admin('grant', { account: 'dana', project: 'team', role: 'member' });
  const shared = (body, auth) =>
    create(
      { project: 'team', route: 'delegated', origin: 'team-' + randomUUID(), scope: [], ...body },
      auth,
    );
  let pooled = await take(await shared(), dana);
  assert.deepEqual([pooled.assignee, pooled.offered], ['dana', true]);
  // Its author answers its questions, and the work goes on where it is.
  const aside = { text: 'Which name?', choices: ['A', 'B'], recommendation: 'A', audience: 'holder' };
  pooled = await change(pooled, 'ask', aside, dana);
  const noticed = async (id, auth) =>
    (await request('attention?project=team&questions=1', null, auth)).data.rows.find((s) => s.id === id);
  const row = await noticed(pooled.id, a);
  assert.deepEqual([row.kind, row.question.own, row.question.owner], ['question', true, 'dana']);
  assert.equal((await noticed(pooled.id, dana)).question.own, true);
  pooled = await change(pooled, 'answer', { text: 'B', resume: true });
  assert.equal((await noticed(pooled.id, dana)).resume, 1);
  pooled = await change(await change(pooled, 'release', {}, dana), 'launch');
  assert.deepEqual([pooled.state, pooled.assignee, pooled.offered], ['open', '*', undefined]);
  pooled = await take(pooled, dana);
  pooled = await change(await change(pooled, 'stop', {}, dana), 'retire');
  assert.equal((await change(pooled, 'reopen')).assignee, '*');
  // Sent back by its author, a delivery goes on the same way. One that was
  // given to someone waits for that person.
  const sentBack = async (body) => {
    const handed = { ...evidence, plain: true, complete: false };
    const ready = await change(await take(await shared(body), dana), 'submit', handed, dana);
    assert.equal(ready.state, 'approval');
    const back = await change(ready, 'correct', { text: 'Rename it', resume: true });
    assert.deepEqual([back.state, back.point.kind, back.lastAnswer], ['paused', 'pause', 'Rename it']);
    const held = await change(back, 'hold');
    assert.deepEqual([held.started, held.resumeRequested], [false, undefined]);
    return back.resumeRequested;
  };
  assert.deepEqual([await sentBack({}), await sentBack({ assignee: 'dana' })], [true, undefined]);
  // A question on a ticket given to one person stays with that person.
  let private1 = await change(await take(await shared({ assignee: 'dana' }), dana), 'ask', aside, dana);
  assert.equal(await noticed(private1.id, a), undefined);
  await change(private1, 'answer', { text: 'B' }, a, 403);
  await change(private1, 'retire');
  // Asking for a start commits a machine and its quota: the assignee and the
  // managers may. A new place in the list keeps the request, a new text does not.
  let listed = await change(await shared({ assignee: 'dana' }, dana), 'launch', {}, dana);
  listed = await change(listed, 'edit', { assignee: '*' });
  assert.deepEqual([listed.started, listed.ready], [true, true]);
  listed = await change(listed, 'edit', { priority: 1, topic: 'First' }, dana);
  assert.deepEqual([listed.started, listed.priority], [true, 1]);
  listed = await change(listed, 'edit', { criteria: 'Something else' }, dana);
  assert.equal(listed.started, false);
  await change(listed, 'launch', {}, dana, 403);
  listed = await change(listed, 'launch');
  listed = await change(listed, 'hold', {}, dana);
  assert.deepEqual([listed.state, listed.started], ['open', false]);
  await change(await take(listed), 'hold', {}, a, 409);
  // Given to someone, a ticket may be asked for by that person, and taken back.
  let given = await change(await shared({ assignee: 'dana' }), 'launch', {}, dana);
  given = await change(given, 'hold', {}, dana);
  assert.equal(given.started, false);
  // Cut short, it would go on by itself: that is taken back the same way.
  given = await change(await take(given, dana), 'incident', { text: 'The machine stopped' }, dana);
  assert.deepEqual([given.state, given.started], ['paused', true]);
  given = await change(given, 'hold', {}, dana);
  assert.deepEqual([given.state, given.started, given.point.kind], ['paused', false, 'machine']);
  // Stopped, a ticket goes on once its person or a manager asks for it, from a
  // browser too. Its device does the work, and nobody is asked meanwhile.
  const away = (await request('auth/login', { code: await loginCode(dana) })).cookie.split(';')[0];
  const theirs = async () => (await request('tickets?inbox=1&project=team', null, dana)).data.tickets;
  const waits = async () => [
    (await theirs()).some((t) => t.id === given.id),
    (await noticed(given.id, dana))?.kind,
  ];
  assert.deepEqual(await waits(), [true, 'machine']);
  for (const more of [[dana], [a], [away, 200, page]]) {
    given = await change(given, 'launch', {}, ...more);
    assert.deepEqual([given.state, given.started, given.resumeRequested], ['paused', true, true]);
    assert.equal(given.point.text, 'The machine stopped');
    assert.ok(Math.abs(given.point.until - Date.now() - 24 * 3600_000) < 60_000);
    assert.deepEqual(await waits(), [false, undefined]);
    // Nothing is written once that time has passed: whoever waits asks again.
    const { next, cursor } = (await request('attention?project=team', null, dana)).data;
    assert.equal(next, given.point.until);
    const same = await request('attention?project=team&cursor=' + cursor, null, dana);
    assert.deepEqual(same.data, { cursor });
    const [last] = (await request('tickets/' + given.id, null, dana)).data.events;
    assert.equal(last.detail, 'Resumption requested');
    given = await change(given, 'hold', {}, dana);
    assert.deepEqual(
      [given.started, given.resumeRequested, given.point.until],
      [false, undefined, undefined],
    );
    assert.deepEqual(await waits(), [true, 'machine']);
    assert.equal((await request('attention?project=team', null, dana)).data.next, undefined);
  }
  // That device alone says that it cannot go on, and why.
  given = await change(given, 'launch', {}, dana);
  const spent = { text: 'Its budget is used up', stuck: true };
  given = await change(given, 'note', spent);
  assert.equal(given.resumeRequested, true);
  given = await change(given, 'note', spent, dana);
  assert.deepEqual(
    [given.point, given.resumeRequested],
    [{ kind: 'machine', text: spent.text, choices: ['Resume', 'Retire'], news: given.rev }, undefined],
  );
  assert.deepEqual(await waits(), [true, 'machine']);
  // Something else is asked for: it starts again once someone says so.
  given = await change(await change(given, 'launch'), 'edit', { criteria: 'Another name' }, dana);
  assert.deepEqual(
    [given.started, given.resumeRequested, given.point.until],
    [false, undefined, undefined],
  );
  given = await change(await change(given, 'launch'), 'resume', { session: randomUUID() }, dana);
  assert.deepEqual([given.state, given.point, given.resumeRequested], ['working', undefined, undefined]);
  await change(await change(given, 'stop', {}, dana), 'retire');
  // Answered, it goes on the same way when its holder was not asked to resume.
  let heard = await change(
    await take(await shared({ assignee: 'dana' }), dana),
    'ask',
    question(1),
    dana,
  );
  heard = await change(heard, 'answer', { text: 'A' });
  const { revision } = await noticed(heard.id, dana);
  heard = await change(heard, 'launch');
  assert.deepEqual([heard.state, heard.point, heard.resumeRequested], ['paused', undefined, true]);
  // Its answer was announced once already.
  const again1 = await noticed(heard.id, dana);
  assert.deepEqual([again1.kind, again1.resume, again1.revision], ['answered', 1, revision]);
  // Its device cannot go on either: the ticket waits for a person again.
  heard = await change(heard, 'note', { text: 'Keep the name' }, dana);
  assert.deepEqual([heard.point, heard.resumeRequested], [undefined, true]);
  heard = await change(heard, 'note', spent, dana);
  assert.deepEqual(
    [heard.point, heard.resumeRequested],
    [{ kind: 'machine', text: spent.text, choices: ['Resume', 'Retire'], news: heard.rev }, undefined],
  );
  const cannot = await noticed(heard.id, dana);
  assert.deepEqual([cannot.kind, cannot.revision], ['machine', heard.rev]);
  await change(heard, 'retire');
  // One that was offered also goes on for its author. What a person does by
  // hand is theirs to hand over, and a browser starts nothing.
  const { token: erin } = await invite('erin', 'Library');
  const erinIs = (role) => admin('grant', { account: 'erin', project: 'team', role });
  const claimed = { session: randomUUID(), manual: true };
  await change(await shared({ assignee: 'dana' }), 'launch', {}, away, 403, page);
  await erinIs('manager');
  const open = await shared({ assignee: '*' }, erin);
  await erinIs('member');
  let byHand = await change(await change(open, 'claim', claimed, dana), 'stop', {}, dana);
  await change(byHand, 'launch', {}, erin, 403);
  await change(byHand, 'launch', {}, a, 403);
  byHand = await change(
    await change(byHand, 'launch', {}, dana),
    'resume',
    { session: randomUUID() },
    dana,
  );
  byHand = await change(await change(byHand, 'stop', {}, dana), 'launch', {}, erin);
  assert.equal(byHand.resumeRequested, true);
  await change(byHand, 'retire');
  // Two agents that nobody watches never change the same files side by side.
  const wide1 = await take(await shared({ scope: ['src/list', 'docs/[id].md', 'src/a_b'] }));
  for (const [scope, hit] of [
    [['src/list/sort.ts:10-20'], true],
    [['src'], true],
    [['src/list/'], true],
    [['docs/[id].md:4'], true],
    [['src/listing.ts', 'src/axb', 'SRC/list'], false],
    [[], false],
  ])
    assert.equal((await shared({ scope })).overlap, hit ? wide1.id : null, scope.join());
  assert.equal((await shared({ scope: ['src'], proof: 'report' })).overlap, null);
  const near = await shared({ scope: ['src/list/sort.ts'] });
  const alone1 = { session: randomUUID(), rev: near.rev, auto: true };
  assert.match(
    (await request('tickets/' + near.id + '/claim', alone1, a, 409)).data.error,
    new RegExp('same files: ' + wide1.id),
  );
  // Asked for by name, it starts all the same.
  assert.equal((await take(near)).overlap, undefined);
  // An approval never needs a place, nor does the delivery it lets through.
  await admin('project', { project: 'single', spaces: ['studio'] });
  const only = (n) =>
    create({ project: 'single', route: 'delegated', origin: 'single-' + n, scope: ['s' + n] });
  const handedOver = { ...work, plain: true, complete: false };
  let judged = await change(await take(await only(1)), 'submit', handedOver);
  assert.equal(judged.state, 'approval');
  let ahead = await take(await only(2));
  judged = await change(judged, 'approve', { sha });
  assert.equal(judged.state, 'landing');
  // The base moved under it. Its device brings it up to date in one step, and
  // the approval of the former commit does not cover the new one.
  const again = { sha, work: true, session: randomUUID(), watch: true, text: 'The base advanced.' };
  await change(judged, 'refresh', { ...again, sha: base }, a, 409);
  await change(judged, 'refresh', again, b, 403);
  judged = await change(judged, 'refresh', again);
  assert.deepEqual(
    [judged.state, judged.evidence, judged.session, judged.attempts],
    ['working', undefined, again.session, 1],
  );
  judged = await change(judged, 'submit', handedOver);
  assert.deepEqual([judged.state, judged.evidence.approval], ['approval', undefined]);
  judged = await change(judged, 'approve', { sha });
  judged = await change(judged, 'incident', { text: 'Push refused.' });
  judged = await change(judged, 'resume', { session: randomUUID(), landing: true });
  await change(judged, 'land', { sha, delivery: 'main' });
  // A review left to a person holds no place while it waits.
  ahead = await change(ahead, 'submit', { ...handedOver, high: true });
  const placeTaken = async (t) => (await request('tickets/' + t.id, null, a)).data.ticket.busy;
  const behind = await only(3);
  assert.equal(await placeTaken(behind), true);
  ahead = await change(ahead, 'pending-review', { sha, text: 'A picture changed' });
  assert.equal(await placeTaken(behind), false);
  await change(await change(ahead, 'stop'), 'retire');
  // Nor does a delivery that has landed while its project is deployed, and its
  // files are free.
  await admin('project', { project: 'landed', spaces: ['studio'] });
  await admin('update-project', { project: 'landed', approval: 'checks' });
  const same = (n) =>
    create({ project: 'landed', route: 'delegated', origin: 'landed-' + n, scope: ['src'] });
  const watched = { session: randomUUID(), watch: true };
  let landed = await change(await same(1), 'claim', watched);
  landed = await change(landed, 'submit', handedOver);
  const follower = await same(2);
  const hindered = async () => {
    const { ticket } = (await request('tickets/' + follower.id, null, a)).data;
    return [ticket.busy, ticket.overlap];
  };
  assert.deepEqual([landed.state, ...(await hindered())], ['landing', true, landed.id]);
  const left = { sha, text: 'Merged. Deployment under way.', lasts: 30000 };
  await change(landed, 'rest', { ...left, sha: base }, a, 409);
  await change(landed, 'rest', left, b, 403);
  for (const lasts of [0, 1.5, 172801, null]) await change(landed, 'rest', { ...left, lasts }, a, 400);
  landed = await change(landed, 'rest', left);
  const { until: end, ...point } = landed.point;
  assert.deepEqual(
    [landed.state, landed.evidence.sha, point],
    ['landing', sha, { kind: 'forge', text: left.text, choices: ['Check'] }],
  );
  assert.ok(Math.abs(end - Date.now() - 30000_000) < 60_000);
  assert.deepEqual(await hindered(), [false, null]);
  const appeals = async () =>
    (await request('tickets?inbox=1&project=landed', null, a)).data.total +
    (await request('attention?project=landed', null, a)).data.rows.filter((s) => s.kind === 'forge')
      .length;
  assert.equal(await appeals(), 0);
  // Its device gives its sign as before. Cut, it waits for a person, and goes on
  // from there, whoever has its place.
  await request('tickets/' + landed.id + '/pulse', { session: watched.session }, a);
  landed = await change(landed, 'incident', { text: 'Deployment failed.' });
  assert.deepEqual(
    [landed.state, landed.point.step, landed.point.until],
    ['paused', 'landing', undefined],
  );
  await change(landed, 'rest', left, a, 409);
  await take(follower);
  landed = await change(landed, 'resume', { session: randomUUID(), landing: true });
  assert.deepEqual([landed.state, landed.point], ['landing', undefined]);
  landed = await change(await change(landed, 'rest', left), 'land', { sha, delivery: 'main' });
  assert.deepEqual([landed.state, landed.point], ['delivered', undefined]);
  // One that waits for the next, to land with it, leaves its place and keeps its
  // files: only the ticket that starts from it may change them.
  {
    assert.equal((await request('me', null, a)).data.chains, true);
    await admin('project', { project: 'chained', spaces: ['studio'] });
    await admin('update-project', { project: 'chained', approval: 'checks' });
    const link = (n, scope = ['src']) =>
      create({ project: 'chained', route: 'delegated', origin: 'chained-' + n, scope });
    const alone = (on) => ({ session: randomUUID(), auto: true, ...(on ? { on } : {}) });
    const later = { ...handedOver, gates: ['check'], later: true };
    const waits = { sha, text: 'Waits for the next ticket.', lasts: 3600, holds: true };
    const turn = async (t) => {
      const { ticket } = (await request('tickets/' + t.id, null, a)).data;
      return [ticket.busy, ticket.overlap];
    };
    let [one, two, three] = [await link(1), await link(2), await link(3)];
    one = await change(one, 'claim', alone());
    // Its full check is still to come, and the store is told so.
    one = await change(one, 'submit', later);
    assert.deepEqual([one.state, one.evidence.gates, one.evidence.later], ['landing', ['check'], true]);
    await change(one, 'rest', { ...waits, with: 'R-1' }, a, 400);
    one = await change(one, 'rest', waits);
    assert.deepEqual([one.state, one.point.holds, one.point.with], ['landing', true, undefined]);
    assert.deepEqual(await turn(two), [false, one.id]);
    assert.deepEqual(await turn(await link(4, ['docs'])), [false, null]);
    await change(two, 'claim', alone(), a, 409);
    await change(two, 'claim', alone([three.id]), a, 409);
    await change(two, 'claim', alone('R-1'), a, 400);
    const five = [1, 2, 3, 4, 5].map((n) => one.id.slice(0, -1) + n);
    await change(two, 'claim', alone(five), a, 400);
    two = await change(two, 'claim', alone([one.id]));
    assert.deepEqual([two.state, two.on], ['working', [one.id]]);
    await admin('update-project', { project: 'chained', parallel: 3 });
    // Once it was done, nothing of it is left for later.
    two = await change(two, 'submit', { ...handedOver, later: true, on: [one.id] });
    assert.deepEqual([two.evidence.later, two.on], [undefined, [one.id]]);
    two = await change(two, 'rest', waits);
    // The third starts from both, whichever comes first, and only while both rest.
    await change(three, 'claim', alone([two.id]), a, 409);
    one = await change(await change(one, 'incident', { text: 'Cut.' }), 'resume', {
      session: randomUUID(),
      landing: true,
    });
    assert.equal(one.point, undefined);
    await change(three, 'claim', alone([two.id, one.id]), a, 409);
    one = await change(one, 'rest', waits);
    three = await change(three, 'claim', alone([two.id, one.id]));
    assert.deepEqual(three.on, [two.id, one.id]);
    // Given back, it is built on nothing any more.
    three = await change(await change(three, 'stop'), 'release');
    assert.deepEqual([three.state, three.on], ['open', undefined]);
    // On its way with another one, it keeps nothing.
    const carried = { ...waits, holds: undefined, with: two.id, text: 'On its way with the next one.' };
    one = await change(one, 'rest', carried);
    assert.deepEqual([one.point.holds, one.point.with], [undefined, two.id]);
    assert.deepEqual(await turn(three), [false, two.id]);
    two = await change(two, 'land', { sha, delivery: 'main' });
    assert.deepEqual(await turn(three), [false, null]);
    one = await change(one, 'land', { sha, delivery: 'main' });
    assert.deepEqual([one.state, one.point, two.state], ['delivered', undefined, 'delivered']);
    // Handed in, it is built on nothing but what it still has.
    three = await change(await change(three, 'claim', alone([two.id])), 'submit', handedOver);
    assert.equal(three.on, undefined);
    // Its device may not come back: it keeps its files for a time only.
    three = await change(three, 'rest', { ...waits, lasts: 1 });
    const last = await link(5);
    await new Promise((done) => setTimeout(done, three.point.until - Date.now() + 1000));
    assert.deepEqual(await turn(last), [false, null]);
  }
  return { a, request };
}
