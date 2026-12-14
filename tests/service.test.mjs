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
