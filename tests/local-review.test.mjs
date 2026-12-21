import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checks,
  cli,
  client,
  conversation,
  draft,
  git,
  home,
  repo,
  resolveScope,
} from './fixtures/chat.mjs';

const line = 'module.exports = 42\n';
const many = '// <script>quoted</script>\n'.repeat(240) + line;
async function setup(
  project,
  { desktop = false, opens = true, notify = 'auto', push = false, risk = 'low' } = {},
) {
  const cwd = join(home, project);
  repo(cwd);
  // Both the original and the intended result pass. Only 41 is a regression.
  writeFileSync(
    join(cwd, 'answer.test.cjs'),
    "require('node:assert').ok([40, 42].includes(require('./answer.cjs')))\n",
  );
  git(cwd, 'add', '.');
  git(
    cwd,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=studio@example.invalid',
    'commit',
    '-qm',
    'Baseline tests',
  );
  if (push) {
    const remote = join(home, project + '.git');
    git(cwd, 'init', '--bare', '--initial-branch=main', '-q', remote);
    git(cwd, 'remote', 'add', 'origin', remote);
    git(cwd, 'push', '-q', 'origin', 'main');
    git(cwd, 'config', 'user.name', 'Studio');
    git(cwd, 'config', 'user.email', 'studio@example.invalid');
  }
  cli(
    cwd,
    'init',
    '--project',
    project,
    '--check',
    'node --test',
    '--regression',
    'node --test',
    ...checks.slice(4),
    ...(push ? ['--merge', 'push'] : []),
  );
  const scope = await resolveScope(client, cwd);
  const path = join(home, project + '.opened');
  const { say, api, age } = conversation(scope.projects, cwd, true, scope, {
    path: opens ? path : '',
    display: desktop ? ':42' : '',
    notify,
  });
  say('Fix the value in answer.cjs.');
  const { id, worktree } = await api.draft({ ...draft(project), route: 'here', risk });
  const branch = 'relais/' + project + '/integration';
  const finish = (change, review) => {
    writeFileSync(join(worktree, 'answer.cjs'), change);
    return api.manage({ id, action: 'finish', text: 'Returns 42.' }, review);
  };
  const untouched = async () => {
    assert.equal(git(cwd, 'branch', '--list', branch), '');
    assert.equal((await client.get(id)).ticket.state, 'approval');
    cli(cwd, 'retire', id);
  };
  return { api, say, age, cwd, id, worktree, branch, finish, path, untouched };
}

test('Finishing a one-line change can obtain explicit approval without another chat message', async () => {
  const { cwd, id, branch, finish, path } = await setup('form', { desktop: true });
  const done = await finish(line, async (message, field) => {
    assert.equal(field.default, false);
    assert.match(field.title, /^Integrate commit [a-f0-9]{12}$/);
    assert.equal(message.split('\n').length, 3);
    assert.match(message, /answer\.cjs:1.*node --test.*relais\/form\/integration/);
    assert.match(message, /-module.exports = 40\n\+module.exports = 42/);
    assert.equal(git(cwd, 'branch', '--list', branch), '');
    return 'approved';
  });
  assert.equal(done.state, 'delivered');
  assert.equal(done.delivery, branch);
  assert.equal(done.sha, git(cwd, 'rev-parse', branch));
  assert.equal((await client.get(id)).ticket.evidence.sha, done.sha);
  assert.equal(git(cwd, 'show', 'main:answer.cjs'), 'module.exports = 40');
  assert.equal(existsSync(path), false);
});

test('A longer change opens its complete local review before asking for the same commit', async () => {
  const { cwd, id, branch, finish, path } = await setup('sheet', { desktop: true });
  const done = await finish(many, async (message, field) => {
    const sha = (await client.get(id)).ticket.evidence.sha;
    assert.equal(field.default, false);
    assert.equal(field.title, 'I reviewed and approve ' + sha.slice(0, 12));
    assert.ok(message.includes(id) && message.includes(sha.slice(0, 12)) && message.includes(branch));
    assert.equal(message.split('\n').length, 3);
    const url = readFileSync(path, 'utf8').trim();
    assert.match(url, /^file:/);
    const html = readFileSync(fileURLToPath(url), 'utf8');
    assert.equal(html.match(/&lt;script&gt;quoted/g).length, 240);
    assert.doesNotMatch(html, /<script>/);
    for (const fact of [sha, branch, 'node --test', '+module.exports = 42', 'End of diff'])
      assert.ok(html.includes(fact), fact);
    return 'approved';
  });
  assert.equal(done.state, 'delivered');
  assert.equal(done.sha, git(cwd, 'rev-parse', branch));
  assert.equal(done.evidence, undefined);
});

test('Declining a full review leaves it pending and still requires explicit review in chat', async () => {
  const { api, say, age, id, finish } = await setup('later', { desktop: true });
  const pending = await finish(many, async () => 'later');
  assert.equal(pending.state, 'approval');
  assert.match(pending.reply, /pending/);
  say('yes');
  await assert.rejects(api.respond({ id }), /recognised/);
  await api.ticket({ id });
  age(45);
  say('I reviewed and approve');
  assert.equal((await api.respond({ id })).state, 'delivered');
});

test('A failed check, unavailable browser or unsupported client cannot approve anything', async () => {
  const fail = () => assert.fail('unexpected form');
  for (const [name, options] of [
    ['headless', {}],
    ['no-open', { desktop: true, opens: false }],
    ['private', { desktop: true, notify: 'off' }],
    ['terminal', { desktop: true, notify: 'terminal' }],
    ['no-form', { desktop: true }],
  ]) {
    const { finish, untouched, path } = await setup(name, options);
    const review = name === 'no-form' ? undefined : fail;
    if (name === 'headless') {
      const failed = await finish('module.exports = 41\n', review);
      assert.equal(failed.state, 'working');
      assert.ok(failed.failed);
    }
    const waiting = await finish(many, review);
    assert.equal(waiting.evidence.opened, false);
    assert.match(waiting.evidence.localReview, /^file:/);
    assert.match(waiting.reply, /I reviewed and approve/);
    assert.equal(existsSync(path), false);
    await untouched();
  }
});

test('A form expires if the message, ticket, worktree or delivery settings change', async () => {
  for (const [what, expected] of [
    ['message', /Stale review/],
    ['revision', /changed|revision/i],
    ['worktree', /Contents changed/],
    ['settings', /destination or criteria changed/],
    ['base', /base advanced/],
  ]) {
    const { say, id, cwd, worktree, finish, untouched } = await setup(what);
    let shown = false;
    await assert.rejects(
      finish(line, async () => {
        shown = true;
        if (what === 'message') say('Wait.');
        if (what === 'settings') cli(cwd, 'init', '--project', what, '--merge', 'push');
        if (what === 'base') {
          writeFileSync(join(cwd, 'new.cjs'), 'module.exports = true\n');
          git(cwd, 'add', '.');
          git(
            cwd,
            '-c',
            'user.name=Studio',
            '-c',
            'user.email=studio@example.invalid',
            'commit',
            '-qm',
            'New base',
          );
        }
        if (what === 'revision')
          await client.change((await client.get(id)).ticket, 'note', { text: 'Look again' });
        if (what === 'worktree') writeFileSync(join(worktree, 'answer.cjs'), 'module.exports = 43\n');
        return 'approved';
      }),
      expected,
    );
    assert.equal(shown, true);
    await untouched();
  }
});

test('A local form never approves publication or sensitive work', async () => {
  for (const [project, options] of [
    ['push', { push: true }],
    ['sensitive', { risk: 'high' }],
  ]) {
    const { finish, path, untouched } = await setup(project, { desktop: true, ...options });
    const waiting = await finish(line, () => assert.fail('unexpected form'));
    assert.equal(waiting.point.kind, 'delivery');
    if (options.push) assert.match(waiting.reply, /pushes to the remote base/);
    assert.equal(existsSync(path), false);
    await untouched();
  }
});
