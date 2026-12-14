import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
const base = mkdtempSync(join(tmpdir(), 'relais-members-'));
Object.assign(process.env, { RELAIS_HOME: join(base, 'state'), RELAIS_PROFILE: 'local' });
const { connect, Client } = await import('../dist/local/client.js');
const { leadTools } = await import('../dist/local/lead.js');
const { topicDir } = await import('../dist/local/hooks.js');
const { conversationViews } = await import('../dist/local/views.js');
const local = await connect('camille');
// Exercise the shared API over the in-process store without network requests.
const remote = new Client({ ...local.profile, url: 'https://demo.invalid' }, local.db);
await remote.admin('project', { project: 'shop' });
await remote.admin('project', { project: 'other' });
test.after(() => {
  local.close();
  rmSync(base, { recursive: true, force: true });
});

async function session(t, c = remote, desktop = true) {
  const session = randomUUID(),
    topic = 'Team',
    folder = topicDir(topic, base);
  const pages = [];
  const views = conversationViews(c, async (url) => {
    if (!desktop) return false;
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(url.hash, '');
    assert.equal(url.search, '');
    assert.equal((await fetch(new URL('/', url))).status, 404);
    assert.equal((await fetch(url, { headers: { Origin: 'https://example.invalid' } })).status, 404);
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
    const html = await response.text();
    const [worker, code] = Array.from(html.matchAll(/<code>(.+?)<\/code>/g), (m) => m[1]);
    assert.equal(worker, remote.profile.url);
    assert.ok(code && !url.href.includes(code));
    pages.push({ html, code, url });
    await assert.rejects(fetch(url));
    return true;
  });
  t.after(() => views.close());
  const projects = (await c.me()).projects.filter((p) => p.id === 'shop');
  const lead = (delegate = true) =>
    Object.fromEntries(
      leadTools(
        c,
        projects,
        topic,
        folder,
        delegate,
        session,
        undefined,
        { project: 'shop' },
        views,
      ).map((t) => [t.name, t.run]),
    );
  const say = (prompt) =>
    execFileSync(resolve('bin/claude-relais.mjs'), ['__hook', 'prompt'], {
      cwd: base,
      input: JSON.stringify({ session_id: session, prompt }),
      env: { ...process.env, RELAIS_CWD: base, RELAIS_TOPIC: topic, RELAIS_JOURNAL: '0' },
    });
  return { say, lead, pages, folder, ...lead() };
}
const confirm = { action: 'confirm' };
test('Access changes need their own named confirmation. Credentials never enter the conversation', async (t) => {
  const { say, access, lead, pages, folder } = await session(t);
  assert.equal(lead(false).access, undefined);
  const invite = { action: 'invite', account: 'lea', project: 'shop', role: 'member' };
  say('Invite Lea to the shop.');
  await assert.rejects(access({ ...invite, project: 'other' }), /managed project/);
  const offer = await access(invite);
  assert.equal(offer.before.createAccount, true);
  assert.equal(offer.before.durationMinutes, 15);
  await assert.rejects(access(confirm), /Preview/);
  say('yes');
  await assert.rejects(access(confirm), /naming/);
  assert.equal((await access({ action: 'accounts', account: 'lea' })).total, 0);
  say('Invite Lea to the shop as a member.');
  await access(invite);
  say('Confirm for sam');
  await assert.rejects(access(confirm), /naming/);
  say('Invite Lea to the shop as a member.');
  await access(invite);
  say('Je confirme pour lea.');
  await assert.rejects(access({ ...confirm, role: 'manager' }), /new arguments/);
  const outcome = await access(confirm);
  assert.deepEqual(outcome.completed, ['account', 'grant', 'invite']);
  assert.equal(outcome.display, 'browser');
  assert.equal(pages.length, 1);
  const { code } = pages[0];
  assert.ok(!JSON.stringify(outcome).includes(code));
  assert.ok(!readFileSync(join(folder, 'messages.jsonl'), 'utf8').includes(code));
  await assert.rejects(access(confirm), /already/);
  const enrolled = await remote.request('/api/auth/enroll', { code, label: 'Lea laptop' });
  await assert.rejects(remote.request('/api/auth/enroll', { code, label: 'Again' }), { status: 401 });
  const lea = new Client({ ...enrolled, url: remote.profile.url }, remote.db);
  const { projects } = await lea.me();
  assert.deepEqual(
    projects.map((p) => [p.id, p.role]),
    [['shop', 'member']],
  );
  const limited = await session(t, lea);
  limited.say('Change a role.');
  await assert.rejects(limited.access({ action: 'grant', account: 'lea', role: 'manager' }));
  await assert.rejects(limited.access({ action: 'accounts' }), { status: 403 });
  await assert.rejects(limited.access({ action: 'invite', account: 'sam' }), { status: 403 });
  say('Find the device for Lea.');
  const devices = await access({ action: 'devices', account: 'lea' });
  assert.equal(devices.total, 1);
  assert.equal(devices.entries[0].id, enrolled.device);
  say('Remove the laptop.');
  await access({ action: 'revoke-device', account: 'lea', device: enrolled.device });
  say('Confirm for lea');
  await access(confirm);
  await assert.rejects(lea.me(), { status: 401 });
});
test('A web code, permissions and account removal use fresh previews and explicit targets', async (t) => {
  const { say, access, pages } = await session(t);
  say('Give Sam dashboard access.');
  const preview = await access({ action: 'web-code', role: 'reader', account: 'sam' });
  assert.equal(preview.project, 'shop');
  assert.equal(preview.before.durationMinutes, 5);
  say(preview.confirmation.en);
  const outcome = await access(confirm);
  assert.equal(outcome.display, 'browser');
  assert.ok(!JSON.stringify(outcome).includes(pages[0].code));
  assert.deepEqual(await remote.admin('members', { project: 'other' }), []);
  say('Give Sam member access.');
  const upgrade = { action: 'grant', account: 'sam', role: 'member' };
  await access(upgrade);
  await remote.admin('grant', { account: 'sam', project: 'shop', role: 'manager' });
  say('Confirm for sam');
  await assert.rejects(access(confirm), /changed/);
  say('Change Sam to a member.');
  await access(upgrade);
  say('I confirm for sam');
  assert.equal((await access(confirm)).role, 'member');
  say('Remove access to shop.');
  await access({ action: 'revoke', account: 'sam' });
  say('Je confirme pour sam');
  await access(confirm);
  say('Remove Sam.');
  const remove = { action: 'remove-account', account: 'sam' };
  const before = await access(remove);
  assert.equal(before.before.projects, 0);
  assert.equal(before.before.credentials, 1);
  say('Je confirme pour sam');
  await assert.rejects(access(confirm), /naming/);
  say('Remove Sam.');
  await access(remove);
  say('Supprime le compte sam');
  assert.equal((await access(confirm)).removed, true);
  assert.equal((await access({ action: 'devices', account: 'sam' })).total, 0);
  await assert.rejects(remote.admin('account', { account: 'sam' }), /removed/);
});
test('A headless device revokes an undisplayed credential. A private profile never offers invalid invitations', async (t) => {
  const { say, access } = await session(t, remote, false);
  say('Invite my new device.');
  await access({ action: 'invite', account: 'camille' });
  say('Confirm for camille');
  await assert.rejects(access(confirm), /unused code was revoked/);
  assert.equal((await access({ action: 'devices', account: 'camille' })).total, 1);
  const privateSession = await session(t, local);
  privateSession.say('Invite a device.');
  await assert.rejects(
    privateSession.access({ action: 'invite', account: 'camille' }),
    /shared profile/,
  );
});
