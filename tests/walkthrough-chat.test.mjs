import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kit } from '../scripts/guide/kit.mjs';
import { script, walk } from '../scripts/guide/walk.mjs';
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

// Follow the guide's two edits through the native checks. Only the chat and
// the form response are scripted. The review sheet is the one Relais writes.
for (const lang of ['fr', 'en'])
  test(`The ${lang} in-chat demo fixes a failed check before approval`, async () => {
    const request = script(lang).price;
    const demo = walk(kit(lang, ''), 'here');
    const project = lang === 'fr' ? 'boutique' : 'shop';
    const file = lang === 'fr' ? 'prix.js' : 'price.js';
    const suite = file.replace('.js', '.test.js');
    const branch = 'relais/' + project + '/integration';
    for (const word of [request, file, branch, 'p || 0', 'p ?? null', 'No → Yes'])
      assert.ok(demo.includes(word), word);
    const cwd = join(home, project);
    repo(cwd);
    const initial = 'module.exports = p => p || null\n';
    const existing = `const price = require('./${file}')\nconst assert = require('node:assert/strict')\nassert.equal(price(), null)\n`;
    writeFileSync(join(cwd, file), initial);
    writeFileSync(join(cwd, suite), existing);
    git(cwd, 'add', file, suite);
    git(
      cwd,
      '-c',
      'user.name=Studio',
      '-c',
      'user.email=studio@example.invalid',
      'commit',
      '-qm',
      'Initial price',
    );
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
    );
    const scope = await resolveScope(client, cwd);
    const path = join(home, project + '.opened');
    const { say, api } = conversation(scope.projects, cwd, true, scope, {
      display: ':42',
      notify: 'auto',
      path,
    });
    say(request);
    const { id, worktree } = await api.draft({
      ...draft(project),
      route: 'here',
      scope: [file, suite],
      title: 'Keep zero',
      criteria: request,
    });
    const finish = (form) => api.manage({ id, action: 'finish', text: 'Keep zero prices.' }, form);
    writeFileSync(join(worktree, file), 'module.exports = p => p || 0\n');
    writeFileSync(join(worktree, suite), existing + 'assert.equal(price(0), 0)\n');
    const failed = await finish(() => assert.fail('form before checks passed'));
    assert.equal(failed.state, 'working');
    assert.equal(failed.worktree, worktree);
    assert.match(failed.failed, /null/);
    writeFileSync(join(worktree, file), 'module.exports = p => p ?? null\n');
    const delivered = await finish((message, field) => {
      assert.equal(field.default, false);
      assert.ok(message.includes(branch));
      const sheet = readFileSync(fileURLToPath(readFileSync(path, 'utf8').trim()), 'utf8');
      for (const item of [file, suite, 'p ?? null', 'node --test'])
        assert.ok(sheet.includes(item), item);
      return 'approved';
    });
    assert.equal(delivered.state, 'delivered');
    assert.equal(delivered.sha, git(cwd, 'rev-parse', branch));
    assert.equal(git(cwd, 'show', branch + ':' + file), 'module.exports = p => p ?? null');
    assert.equal(git(cwd, 'show', 'main:' + file), initial.trim());
    assert.deepEqual(cli(cwd, 'runs', id), []);
  });
