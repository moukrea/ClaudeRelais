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
      assert.equal(res.status, status, path + ' ' + JSON.stringify(data.error ?? 'réponse inattendue'));
    return { data, status: res.status, cookie: res.headers.get('set-cookie') };
  };
  const bootstrap = { account: 'alice', label: 'Home', code: secret };
  await request('me', null, null, 401);
  await request('auth/bootstrap', { ...bootstrap, code: code() }, null, 403);
  const {
    data: { token: a },
  } = await request('auth/bootstrap', bootstrap, null, 201);
  await request('auth/bootstrap', bootstrap, null, 409);
  const admin = async (action, body = {}, auth = a, status) =>
    (await request('admin', { action, ...body }, auth, status)).data;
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
  await admin('grant', { account: 'bob', project: 'engine', role: 'member' });
  await admin('grant', { account: 'caro', project: 'engine', role: 'reader' });
  await admin('grant', { account: 'bob', project: 'engine', role: 'manager' }, m, 403);
  await admin('invite', { account: 'alice' }, m, 403);
  assert.deepEqual(
    (await request('me', null, m)).data.projects.map((p) => p.id),
    ['engine'],
  );
  const loginCode = async (auth) => (await request('auth/code', {}, auth)).data.code;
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
    title: 'Corriger la liste',
    criteria: 'Liste exacte',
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
  const priv = await create({ title: 'Confidentiel', project: 'private' });
  await request('tickets/' + priv.id, null, m, 404);
  assert.equal((await request('tickets?q=Confidentiel', null, cookie)).data.total, 0);
  const dep = await create({ depends: [priv.id] });
  const hidden = JSON.stringify((await request('tickets/' + dep.id, null, m)).data);
  assert.doesNotMatch(hidden, new RegExp(priv.id + '|private|Confidentiel'));
  assert.equal(JSON.parse(hidden).ticket.hidden, 1);
  await take(dep, m, 409);
  await change(priv, 'edit', { depends: [dep.id] }, a, 409);
  await create({ depends: [priv.id], assignee: 'bob' }, m, 404);
  const first = await create();
  const concurrent = await Promise.all(
    [a, b].map((auth) =>
      request('tickets/' + first.id + '/claim', { session: randomUUID(), rev: first.rev }, auth, null),
    ),
  );
  assert.deepEqual(concurrent.map((v) => v.status).sort(), [200, 409]);
  const [holder, other] = concurrent[0].status === 200 ? [a, b] : [b, a];
  let t = concurrent.find((v) => v.status === 200).data.ticket;
  await change(t, 'plan', { text: 'fraud' }, other, 403);
  const second = await create();
  await take(second, b, 409);
  t = await change(
    t,
    'ask',
    { text: 'Quel tri ?', choices: ['Date', 'Nom'], recommendation: 'Nom, stable.' },
    holder,
  );
  assert.equal(t.state, 'waiting');
  let u = await take(second, m);
  t = await change(t, 'answer', { text: 'Nom' }, a);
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
    summary: 'Tri par nom',
    complete: true,
  };
  t = await change(t, 'submit', { ...evidence, files: ['.github/workflows/test.yml'] }, holder);
  assert.equal(t.risk, 'high');
  assert.equal(t.state, 'review');
  await change(t, 'land', { sha, delivery: 'main' }, holder, 409);
  t = await change(t, 'review', { sha, ok: true, text: 'Relecture validée' }, holder);
  await change(t, 'approve', { sha: base }, a, 409);
  await change(t, 'approve', { sha }, r, 403);
  t = await change(t, 'approve', { sha }, a);
  await change(t, 'land', { sha: base, delivery: 'main' }, holder, 409);
  t = await change(t, 'land', { sha, delivery: 'integration' }, holder);
  assert.equal(t.state, 'delivered');
  assert.equal(t.claim, undefined);
  assert.equal((await request('tickets/' + t.id, null, r)).data.events.length, t.rev);
  let d = await take(priv);
  d = await change(d, 'submit', evidence);
  d = await change(d, 'land', { sha, delivery: 'integration' });
  assert.equal(d.state, 'delivered');
  const ready = await take(dep, m);
  assert.equal(ready.claim.account, 'bob');
  await admin('revoke', { project: 'engine', account: 'bob' });
  await request('tickets/' + dep.id, null, m, 404);
  assert.equal((await request('tickets', null, cookie)).data.total, 0);
  await admin('revoke-device', { device: memberDevice });
  await request('me', null, m, 401);
  await request('me', null, cookie, 401);
  const code2 = await loginCode(r);
  const s = await request('auth/login', { code: code2 });
  const browser = s.cookie.split(';')[0];
  await request('auth/logout', {}, browser);
  await request('me', null, browser, 401);
  return { a, request };
}
