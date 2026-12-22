import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import {
  home,
  client,
  checks,
  cli,
  git,
  conversation,
  draft,
  repo,
  resolveScope,
  saveScope,
} from './fixtures/chat.mjs';

test('Only fresh, writable local scopes can skip an empty duplicate search', async () => {
  const cwd = join(home, 'vacant');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const scope = await resolveScope(client, cwd);
  const { api, say, folder } = conversation(scope.projects, cwd, true, scope);
  const request = 'Fix the displayed price and check the totals.';
  const hint = /No active tickets/;
  assert.doesNotMatch(say(request).toString(), hint);
  saveScope(folder, 'Tests', scope.projects, client.profile.device);
  assert.match(say(request).toString(), hint);
  for (const msg of ['Why is it wrong?', 'Yes.', 'I reviewed and approve.', 'Fix R-0123456789.'])
    assert.doesNotMatch(say(msg).toString(), hint);
  assert.doesNotMatch(conversation(scope.projects, cwd, false, scope).say(request).toString(), hint);
  saveScope(folder, 'Tests', scope.projects, 'another-device');
  assert.doesNotMatch(say(request).toString(), hint);
  saveScope(
    folder,
    'Tests',
    scope.projects.map((p) => ({ ...p, role: 'reader' })),
    client.profile.device,
  );
  assert.doesNotMatch(say(request).toString(), hint);
  saveScope(folder, 'Tests', scope.projects, client.profile.device);
  say(request);
  const saved = await api.draft({ ...draft('vacant'), title: 'Private draft', start: false });
  assert.doesNotMatch(say(request).toString(), /No active tickets|Private draft/);
  cli(cwd, 'retire', saved.split(' ')[0]);
  assert.match(say(request).toString(), hint);
});

test('A foreground ticket names each safe automatic check once and keeps custom commands private', async () => {
  for (const [name, check, regression, expected] of [
    ['same-suite', 'npm test', 'npm test', ['npm test']],
    ['two-suites', 'node --test', 'npm test', ['node --test', 'npm test']],
    ['custom-suite', 'echo private-command', 'npm test', ['npm test']],
    ['private-suite', 'echo private-command', '', undefined],
  ]) {
    const cwd = join(home, name);
    repo(cwd);
    cli(
      cwd,
      'init',
      '--check',
      check,
      ...(regression ? ['--regression', regression] : []),
      ...checks.slice(4),
    );
    const { projects } = await resolveScope(client, cwd);
    const { api, say } = conversation(projects, cwd);
    say('Fix the value.');
    const job = await api.draft({ ...draft(name), route: 'here' });
    assert.equal(job.base, git(job.worktree, 'rev-parse', 'HEAD'));
    assert.deepEqual(job.automaticChecks, expected);
    assert.doesNotMatch(JSON.stringify(job), /private-command/);
    assert.match(job.instruction, /manage finish/);
    assert.equal(job.state, 'working');
  }
});

test('A tiny fix can reuse the chat result while preserving the proof, ticket, and explicit approval', async () => {
  const cwd = join(home, 'tiny');
  repo(cwd);
  writeFileSync(
    join(cwd, 'answer.test.cjs'),
    "require('node:assert').equal(require('./answer.cjs'),42)\n",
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
  cli(cwd, 'init', ...checks, '--regression', 'node --test');
  const { projects } = await resolveScope(client, cwd);
  const { api, say, folder, session } = conversation(projects, cwd);
  const prompt =
    'Corrige answer.cjs pour renvoyer 42. Vérifie avec les tests existants sans les modifier (node --test).';
  assert.equal(say(prompt, 'tiny').length, 0);
  const flag = join(process.env.RELAIS_HOME, 'machine.json');
  writeFileSync(flag, '{"dedicated":true}');
  try {
    assert.equal(say(prompt).length, 0);
    assert.equal(say(prompt, 'other').length, 0);
    for (const input of [
      'Fix answer.cjs and more.cjs',
      'Fix the issue in answer.test.cjs',
      'Fix answer.cjs but do not start yet',
      'Explain answer.cjs',
      'Fix ../answer.cjs',
      'Fix the bug in R-0123456789 in answer.cjs',
    ])
      assert.equal(say(input, 'tiny').length, 0, input);
    const file = join(cwd, 'answer.cjs');
    writeFileSync(file, 'module.exports = 39\n');
    assert.equal(say(prompt, 'tiny').length, 0);
    git(cwd, 'restore', 'answer.cjs');
    writeFileSync(join(cwd, 'AGENTS.md'), 'Local rules');
    assert.equal(say(prompt, 'tiny').length, 0);
    rmSync(join(cwd, 'AGENTS.md'));
    const hint = say(prompt, 'tiny').toString();
    assert.match(hint, /clean source/);
    assert.match(hint, /module.exports = 40/);
    assert.doesNotMatch(
      readFileSync(join(folder, 'messages.jsonl'), 'utf8'),
      /module.exports|answer\.cjs/,
    );
    const { promptFile } = await import('./fixtures/chat.mjs');
    assert.doesNotMatch(readFileSync(promptFile(folder, session), 'utf8'), /module.exports/);
    const result = await api.draft({ ...draft('tiny'), before: '40', after: '42' });
    assert.equal(result.point?.kind, 'delivery', JSON.stringify(result));
    assert.equal(result.verified.testsUnchanged, true);
    assert.deepEqual(result.verified.commands, ['node --test']);
    assert.match(result.implementation, /From chat/);
    const detail = await client.get(result.id);
    assert.equal(detail.ticket.evidence.inline, true);
    assert.equal(detail.ticket.usage.requests, 0);
    const stats = await api.workspace({ action: 'stats', project: 'tiny' });
    assert.equal(stats.rows[0].inline, 1);
    assert.equal(stats.rows[0].single, 0);
    assert.doesNotMatch(JSON.stringify(detail), /module\.exports|node -e/);
    assert.equal(git(cwd, 'branch', '--list', 'relais/tiny/integration'), '');
    say('Oui.');
    assert.equal((await api.respond({ id: result.id })).state, 'delivered');
    assert.equal(git(cwd, 'show', 'relais/tiny/integration:answer.cjs'), 'module.exports = 42');
    assert.equal(git(cwd, 'diff', 'main', 'relais/tiny/integration', '--', 'answer.test.cjs'), '');
    assert.equal(git(cwd, 'show', 'main:answer.cjs'), 'module.exports = 40');
    assert.equal(say(prompt, 'tiny').toString().includes('clean source'), false);
  } finally {
    rmSync(flag);
  }
});

test('A delivery says its regression check ran the whole suite and what failed before the change', async () => {
  const cwd = join(home, 'known');
  repo(cwd);
  // The whole suite: one test already fails on the base.
  writeFileSync(
    join(cwd, 'suite.cjs'),
    "console.log('\\u2716 an old defect (1ms)');\nconsole.log('1 failed');\nprocess.exit(1);\n",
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
    'Suite',
  );
  cli(cwd, 'init', ...checks, '--regression', 'node suite.cjs');
  const { projects } = await resolveScope(client, cwd);
  const { api, say } = conversation(projects, cwd);
  const flag = join(process.env.RELAIS_HOME, 'machine.json');
  writeFileSync(flag, '{"dedicated":true}');
  try {
    assert.match(say('Corrige answer.cjs pour renvoyer 42.', 'known').toString(), /clean source/);
    const result = await api.draft({ ...draft('known'), before: '40', after: '42' });
    assert.equal(result.point?.kind, 'delivery', JSON.stringify(result));
    assert.deepEqual(result.verified.passed, ['check', 'regression']);
    assert.deepEqual(result.verified.known, ['an old defect']);
    assert.match(result.instruction, /regression check ran the whole suite/);
    assert.match(result.instruction, /failed before the change too/);
    // The approval does not hand the summary shown just before over again.
    say('Oui.');
    const landed = await api.respond({ id: result.id });
    assert.equal(landed.state, 'delivered');
    assert.deepEqual([landed.summary, landed.verified], [undefined, undefined]);
    assert.match(landed.instruction, /^One short sentence.*main unchanged, nothing pushed/);
  } finally {
    rmSync(flag);
  }
});

test('A ticket done in the conversation is checked, committed and delivered from its worktree', async () => {
  const cwd = join(home, 'here');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { api, say } = conversation(projects, cwd);
  say('Modifie answer.cjs pour qu’il renvoie 42, je regarde.', 'here');
  const started = await api.draft({ ...draft('here'), route: 'here' });
  assert.equal(started.state, 'working', JSON.stringify(started));
  assert.match(started.instruction, /manage finish/);
  const tree = started.worktree;
  assert.ok(tree && tree !== cwd, JSON.stringify(started));
  // A failed check hands the work back with its output.
  writeFileSync(join(tree, 'answer.cjs'), 'module.exports = 41\n');
  const failed = await api.manage({ action: 'finish', id: started.id, text: 'Returns 41.' });
  assert.ok(failed.failed, JSON.stringify(failed));
  assert.equal(failed.state, 'working');
  assert.equal(failed.worktree, tree);
  writeFileSync(join(tree, 'answer.cjs'), 'module.exports = 42\n');
  const done = await api.manage({ action: 'finish', id: started.id, text: 'Returns 42.' });
  assert.equal(done.point?.kind, 'delivery', JSON.stringify(done));
  assert.deepEqual(done.verified.passed, ['check', 'regression']);
  assert.equal(done.summary, undefined);
  const again = await api.ticket({ id: started.id });
  assert.equal(again.summary, 'Returns 42.');
  assert.deepEqual(again.verified, done.verified);
  assert.deepEqual(again.evidence, done.evidence);
  assert.equal((await client.get(started.id)).ticket.state, 'approval');
  // The project folder itself is left as it was.
  assert.equal(readFileSync(join(cwd, 'answer.cjs'), 'utf8'), 'module.exports = 40\n');
});

test('An outdated, inapplicable or failing chat patch falls back on the same ticket', async () => {
  const flag = join(process.env.RELAIS_HOME, 'machine.json');
  writeFileSync(flag, '{"dedicated":true}');
  try {
    for (const kind of ['stale', 'wrong', 'missing']) {
      const cwd = join(home, kind);
      repo(cwd);
      cli(cwd, 'init', ...checks);
      const { projects } = await resolveScope(client, cwd);
      const { api, say } = conversation(projects, cwd);
      const prompt = 'Fix ./answer.cjs so it returns 42.';
      assert.match(say(prompt, kind).toString(), /clean source/);
      if (kind === 'stale')
        git(
          cwd,
          '-c',
          'user.name=Studio',
          '-c',
          'user.email=studio@example.invalid',
          'commit',
          '--allow-empty',
          '-qm',
          'New base',
        );
      const result = await api.draft({
        ...draft(kind),
        before: kind === 'missing' ? 'not present' : '40',
        after: '41',
      });
      assert.equal(result.point?.kind, 'delivery', JSON.stringify(result));
      const { ticket } = await client.get(result.id);
      assert.equal(ticket.evidence.inline, undefined);
      assert.equal(ticket.evidence.commands, undefined);
      assert.equal(ticket.calls.patch, Number(kind === 'stale'));
      assert.equal(ticket.calls.worker, Number(kind !== 'stale'));
      assert.equal((await client.list({ project: kind })).total, 1);
      assert.doesNotMatch(say(prompt, kind).toString(), /clean source/);
      await api.ticket({ id: result.id });
      say('Yes');
      assert.equal((await api.respond({ id: result.id })).state, 'delivered');
      assert.equal(
        git(cwd, 'show', 'relais/' + kind + '/integration:answer.cjs'),
        'module.exports = 42',
      );
    }
  } finally {
    rmSync(flag);
  }
});

test('A workspace can use a named child path. A changed proposal cannot be integrated by a stale form', async () => {
  const flag = join(process.env.RELAIS_HOME, 'machine.json');
  writeFileSync(flag, '{"dedicated":true}');
  try {
    const root = join(home, 'Kit');
    const path = join(root, 'math');
    repo(path);
    repo(join(root, 'other-sample'));
    cli(root, 'init', '--space', 'Kit', '--discover', '--apply', ...checks);
    const scope = await resolveScope(client, root);
    const { api, say, folder } = conversation(scope.projects, root, true, scope);
    const prompt = 'Fix math/answer.cjs to return 42.';
    const { saveScope } = await import('./fixtures/chat.mjs');
    saveScope(
      folder,
      'Tests',
      scope.projects.map((x) => ({ ...x, role: 'reader' })),
    );
    assert.equal(say(prompt, '@folder').length, 0);
    saveScope(folder, 'Tests', scope.projects);
    assert.match(say(prompt, '@folder').toString(), /"project":"math","file":"answer\.cjs"/);
    let presented = false;
    await assert.rejects(
      api.draft(
        { ...draft('math'), project: undefined, scope: ['math/answer.cjs'], before: '40', after: '42' },
        async (text) => {
          assert.match(text, /answer.cjs:1/);
          presented = true;
          say('Do not integrate yet.');
          return 'approved';
        },
      ),
      /Stale review/,
    );
    assert.ok(presented);
    assert.equal(git(path, 'branch', '--list', 'relais/math/integration'), '');
    const t = (await client.list({ project: 'math' })).tickets[0];
    assert.deepEqual(t.scope, ['answer.cjs']);
    assert.equal(t.state, 'approval');
    say('Show me the changes again.');
    await api.ticket({ id: t.id });
    say('Yes');
    assert.equal((await api.respond({ id: t.id })).state, 'delivered');
    assert.equal(git(path, 'show', 'relais/math/integration:answer.cjs'), 'module.exports = 42');
    assert.equal((await client.list({ project: 'other-sample' })).tickets.length, 0);
  } finally {
    rmSync(flag);
  }
});

test('Small-file hints never include probable credentials, tests, reader-only projects or ambiguous relative paths', async () => {
  const flag = join(process.env.RELAIS_HOME, 'machine.json');
  writeFileSync(flag, '{"dedicated":true}');
  try {
    const cwd = join(home, 'hints'),
      src = join(cwd, 'src');
    repo(cwd);
    for (const [file, body] of [
      ['src/sample.js', 'let n = 1'],
      ['src/answer.cjs', 'let b = 99'],
      ['src/other.js', 'const apiKey = "sample"'],
      ['src/big.js', 'x '.repeat(1000)],
      ['src/number.test.js', 'module.exports = 40'],
      ['secret/code.js', 'let n = 1'],
    ]) {
      mkdirSync(join(cwd, file, '..'), { recursive: true });
      writeFileSync(join(cwd, file), body + '\n');
    }
    symlinkSync(join(src, 'sample.js'), join(src, 'alias.js'));
    git(cwd, 'add', '.');
    git(
      cwd,
      '-c',
      'user.name=Studio',
      '-c',
      'user.email=studio@example.invalid',
      'commit',
      '-qm',
      'Sources',
    );
    cli(cwd, 'init', ...checks);
    const { projects } = await resolveScope(client, cwd);
    const { say } = conversation(projects, cwd);
    for (const file of [
      'other.js',
      'answer.cjs',
      'number.test.js',
      'big.js',
      'alias.js',
      'secret/code.js',
    ])
      assert.equal(say('Fix ' + file, 'hints', src).length, 0, file);
    assert.match(say('Fix sample.js', 'hints', src).toString(), /"file":"src\/sample.js"/);
    cli(cwd, 'init', '--no-patch');
    assert.equal(say('Fix sample.js', 'hints', src).length, 0);
  } finally {
    rmSync(flag);
  }
});
