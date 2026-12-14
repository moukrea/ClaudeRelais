import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs';
import {
  home,
  bin,
  cli,
  client,
  repo,
  resolveScope,
  conversation,
  turnIntent,
} from './fixtures/chat.mjs';
import { pinnedProfile } from '../dist/local/config.js';

function plain(cwd, ...args) {
  const { RELAIS_PROFILE: _, ...env } = process.env;
  const r = spawnSync(bin, args, { env, cwd, encoding: 'utf8', timeout: 12000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('A profile preference belongs to the confirmed root, outside the checkout', async () => {
  const cwd = join(home, 'Studio');
  const shop = join(cwd, 'shop');
  repo(shop);
  cli(cwd, 'init', '--space', 'Studio');
  cli(shop, 'init', '--check', 'node --test');
  const scope = await resolveScope(client, cwd);
  const { say, api } = conversation(scope.projects, cwd, true, scope);
  say('Retiens ce profil pour cet espace.');
  const proposal = await api.workspace({ action: 'pin' });
  assert.equal(proposal.path, cwd);
  assert.equal(proposal.profile, 'local');
  assert.equal(pinnedProfile(shop), undefined);
  await assert.rejects(api.workspace({ action: 'confirm-profile' }));
  say('Je confirme ce dossier');
  await assert.rejects(api.workspace({ action: 'confirm-profile' }));
  assert.equal(pinnedProfile(shop), undefined);
  say('Please remember this profile.');
  await api.workspace({ action: 'pin' });
  say('Confirm this profile');
  await assert.rejects(api.workspace({ action: 'confirm-profile', project: 'shop' }));
  assert.equal((await api.workspace({ action: 'confirm-profile' })).pinned, true);
  await assert.rejects(api.workspace({ action: 'confirm-profile' }));
  assert.deepEqual(pinnedProfile(join(shop, 'src')), { path: cwd, profile: 'local', space: 'Studio' });
  assert.equal(pinnedProfile(home), undefined);
  const sibling = join(home, 'Studio-other');
  mkdirSync(sibling);
  assert.equal(pinnedProfile(sibling), undefined);
  assert.equal(plain(join(shop, 'src'), '--dry-run').project, 'shop');
  assert.equal(plain(shop, 'profiles', '--json')[0].pinnedAt, cwd);
  const state = join(home, 'state', 'folder-profiles');
  const preference = join(state, readdirSync(state)[0]);
  assert.equal(statSync(preference).mode & 0o077, 0);
  assert.deepEqual(JSON.parse(readFileSync(preference)), {
    path: cwd,
    profile: 'local',
    space: 'Studio',
  });
  assert.deepEqual(readdirSync(cwd), ['shop']);
  say('Unpin the profile for this workspace.');
  await api.workspace({ action: 'unpin' });
  say('Je confirme ce profil.');
  assert.equal((await api.workspace({ action: 'confirm-profile' })).pinned, false);
  assert.equal(pinnedProfile(shop), undefined);
  for (const prompt of ['Confirm this profile', 'Je confirme ce profil.']) {
    const v = turnIntent(prompt);
    assert.ok(v.confirmProfile && !v.confirmFolder && !v.canAnswer && !v.canStart && !v.decision);
  }
  assert.equal(turnIntent('Je confirme ce profil si tu en es sûr').confirmProfile, false);
});

test('Nested pins take priority. Stale choices never fall back to another store', async () => {
  const parent = join(home, 'Tools'),
    child = join(parent, 'kit');
  repo(child);
  cli(parent, 'init', '--space', 'Tools');
  cli(child, 'init', '--check', 'node --test');
  cli(parent, 'profile', 'pin');
  cli(child, 'profile', 'pin', 'local');
  assert.equal(pinnedProfile(child).path, child);
  assert.equal(plain(child, 'profile', 'unpin', '--json').pinned, false);
  assert.equal(pinnedProfile(child).path, parent);
  assert.throws(() => cli(child, 'profile', 'unpin'));
  assert.throws(() => cli(join(child, 'src'), 'profile', 'pin'));
  const scope = await resolveScope(client, parent);
  const { say, api } = conversation(scope.projects, parent, true, scope);
  say('Please remove my saved profile for this workspace.');
  await api.workspace({ action: 'unpin' });
  cli(parent, 'profile', 'unpin');
  say('I confirm this profile.');
  await assert.rejects(api.workspace({ action: 'confirm-profile' }));
  cli(parent, 'profile', 'pin');
  cli(parent, 'space', 'detach', 'Tools', '--apply');
  assert.equal(pinnedProfile(parent), undefined);
  const saved = join(home, 'state', 'profiles', 'local', 'projects.json');
  const before = readFileSync(saved);
  cli(child, 'profile', 'pin');
  try {
    writeFileSync(saved, '{}');
    assert.throws(() => plain(child, '--dry-run'), /pin|saved profile/);
    assert.equal(plain(child, '--profile=local', '--dry-run').kind, 'unbound');
    assert.equal(plain(child, 'profile', 'unpin', '--json').pinned, false);
  } finally {
    writeFileSync(saved, before);
  }
});
