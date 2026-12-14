import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { serve } from '../dist/core/api.js';
import { LocalStore } from '../dist/local/store.js';
import { contract } from './contract.mjs';
test('Même contrat pour les postes, le navigateur, les droits et la prise concurrente', async (t) => {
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
test('Deux postes administrateurs qui se révoquent en même temps en gardent un actif', async (t) => {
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
  const a = await post('auth/bootstrap', { account: 'alice', label: 'Poste A', code: bootstrap });
  const invite = await post('admin', { action: 'invite', account: 'alice' }, a.token);
  const b = await post('auth/enroll', { code: invite.code, label: 'Poste B' });
  const out = await Promise.all([
    post('admin', { action: 'revoke-device', device: b.device }, a.token),
    post('admin', { action: 'revoke-device', device: a.device }, b.token),
  ]);
  assert.equal(out.filter((x) => x.status === 200).length, 1);
  assert.equal((await db.all("SELECT 1 FROM credentials WHERE kind='device'")).length, 1);
  assert.equal((await db.all("SELECT 1 FROM access_log WHERE action='revoke-device'")).length, 1);
});

test('Un responsable rétrogradé entre lecture et écriture ne peut plus affecter un ticket à un tiers', async (t) => {
  const db = new LocalStore(':memory:');
  t.after(() => db.close());
  const { change } = await import('../dist/core/tickets.js');
  const { projects } = await import('../dist/core/access.js');
  await db.batch([
    ["INSERT INTO accounts VALUES('bob',0,1)"],
    ["INSERT INTO accounts VALUES('lea',0,1)"],
    [
      "INSERT INTO credentials VALUES('office','bob','Poste','device','digest',NULL,0,?)",
      Date.now() + 60000,
    ],
    ["INSERT INTO projects VALUES('engine','Moteur','[\"test\"]','',1)"],
    ["INSERT INTO memberships VALUES('bob','engine','manager')"],
    ["INSERT INTO memberships VALUES('lea','engine','member')"],
  ]);
  const actor = { kind: 'device', device: 'office', label: 'Poste', account: 'bob', admin: false };
  const ps = await projects(db, actor);
  await db.batch([["UPDATE memberships SET role='member' WHERE account='bob'"]]);
  await assert.rejects(
    change(db, ps, actor, 'create', {
      project: 'engine',
      title: 'Corriger la liste',
      criteria: 'Liste exacte',
      scope: ['src'],
      origin: 'demande-1',
      proof: 'command',
      route: 'express',
      assignee: 'lea',
    }),
    { status: 409 },
  );
  assert.equal((await db.all('SELECT 1 FROM tickets')).length, 0);
});
