import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
const tmp = mkdtempSync(join(tmpdir(), 'relais-git-'));
process.env.RELAIS_HOME = join(tmp, 'home');
process.env.RELAIS_PROFILE = 'local';
const { bind, defaults } = await import('../dist/local/config.js');
const { git, prepareTree, at, assertClean, integrate, integration } = await import(
  '../dist/local/git.js'
);
const { check, recordRed, execute, sandboxAvailable } = await import('../dist/local/gates.js');
test.after(() => rmSync(tmp, { recursive: true, force: true }));
const sandbox = sandboxAvailable() ? 'linux' : 'trusted';
function fixture() {
  const id = randomBytes(6).toString('hex');
  const root = join(tmp, 'repo ' + id);
  mkdirSync(root);
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 'test@localhost']);
  git(root, ['config', 'user.name', 'Claude Relais Test']);
  writeFileSync(join(root, 'answer.js'), 'module.exports = 40');
  git(root, ['add', '.']);
  git(root, ['commit', '-m', 'Initial']);
  bind(id, root);
  const t = {
    id: 'R-' + randomBytes(5).toString('hex').toUpperCase(),
    project: id,
    proof: 'tests',
    criteria: 'responds correctly',
    scope: ['answer.js', 'tests'],
  };
  const r = {
    ...defaults,
    base: 'main',
    check: 'node tests/answer.js',
    regression: 'node --check answer.js',
    sandbox,
  };
  const w = prepareTree(t, r);
  mkdirSync(join(w.path, 'tests'));
  const file = join(w.path, 'tests', 'answer.js');
  writeFileSync(file, "require('assert').equal(require('../answer'),42)");
  return { w, t, r, file, root };
}
test('Red test, complete evidence and integration leave the checkout untouched', async () => {
  const { w, t, r, root, file } = fixture();
  const initial = at(root);
  writeFileSync(join(root, 'answer.js'), 'uncommitted notes');
  await recordRed(w, t, r);
  writeFileSync(join(w.path, 'answer.js'), 'module.exports = 42');
  const { sha, gates } = await check(w, t, r, true);
  assert.deepEqual(gates, ['check', 'regression']);
  writeFileSync(file, 'process.exit(0)');
  await assert.rejects(check(w, t, r, true), /frozen/);
  assert.throws(() => assertClean(w, sha));
  assert.throws(() => integrate(w, sha));
  git(w.path, ['restore', 'tests/answer.js']);
  integrate(w, sha);
  integrate(w, sha);
  assert.equal(at(root, integration(t.project)), sha);
  assert.equal(at(root), initial);
  assert.equal(readFileSync(join(root, 'answer.js'), 'utf8'), 'uncommitted notes');
});
test('Base advanced between verification and delivery', async () => {
  const { w, t, r, root } = fixture();
  await recordRed(w, t, r);
  writeFileSync(join(w.path, 'answer.js'), 'module.exports = 42');
  const { sha } = await check(w, t, r, true);
  git(root, ['commit', '--allow-empty', '-m', 'Simultaneous change']);
  assert.throws(() => integrate(w, sha), /advanced/);
  const fresh = prepareTree(t, r);
  const proof = await check(fresh, t, r, true);
  assert.notEqual(proof.sha, sha);
  integrate(fresh, proof.sha);
});
test('Startup errors and passing tests do not count as failures', async () => {
  const { w, t, r } = fixture();
  await assert.rejects(recordRed(w, t, { ...r, check: 'this-command-does-not-exist' }), /unavailable/);
  await assert.rejects(recordRed(w, t, { ...r, check: 'true' }), /already passes/);
  writeFileSync(join(w.path, 'answer.js'), 'module.exports = 42');
  await assert.rejects(recordRed(w, t, r), /Only test changes/);
});
test('The sandbox excludes the store, environment and Git', { skip: sandbox !== 'linux' }, async () => {
  const { w, r } = fixture();
  process.env.RELAIS_CREDENTIAL_TEST = 'private';
  const result = await execute(
    w,
    r,
    `test ! -e "${process.env.RELAIS_HOME}" && ! printenv RELAIS_CREDENTIAL_TEST && test ! -s .git && test ! -e /home/other && touch ok`,
    'isolation',
  );
  assert.ok(result.ok, result.tail);
});
test('Parent conventions reach the patch, handoff and review, including literal paths', async () => {
  const { w, t, r } = fixture();
  const { dossier } = await import('../dist/local/dossier.js');
  const { packet, likelyPatch } = await import('../dist/local/express.js');
  const path = 'ui/[id]/label.js';
  mkdirSync(join(w.path, 'ui', '[id]'), { recursive: true });
  mkdirSync(join(w.path, 'unrelated'));
  for (const [file, text] of [
    ['AGENTS.md', 'root-rule'],
    ['ui/AGENTS.md', 'ui-rule'],
    ['ui/[id]/CLAUDE.md', 'nested-rule'],
    ['unrelated/AGENTS.md', 'other-rule'],
    [path, 'const label = 5'],
  ]) {
    writeFileSync(join(w.path, file), text);
  }
  git(w.path, ['add', '.']);
  git(w.path, ['commit', '-m', 'Conventions']);
  w.base = at(w.path);
  const ticket = {
    ...t,
    route: 'express',
    scope: [path],
    risk: 'low',
    proof: 'command',
    attempts: 1,
    depends: [],
  };
  const fast = packet(ticket, w, r);
  assert.ok(likelyPatch({ ...ticket, attempts: 0 }, r, w.path, w.base));
  assert.ok(fast);
  for (const body of [
    fast.prompt,
    dossier({ ticket, events: [] }, w, r).content,
    dossier({ ticket: { ...ticket, scope: ['ui/[id]'] }, events: [] }, w, r, [], true).content,
  ]) {
    assert.match(body, /root-rule/);
    assert.match(body, /ui-rule/);
    assert.match(body, /nested-rule/);
    assert.doesNotMatch(body, /other-rule/);
  }
});
test(
  'Local dependencies are mounted read-only and rejected if lock files differ',
  { skip: sandbox !== 'linux' },
  async () => {
    const { w, r, root } = fixture();
    const names = ['package.json', 'package-lock.json', 'composer.json', 'composer.lock'];
    for (const name of names) writeFileSync(join(w.path, name), '{}\n');
    writeFileSync(join(w.path, '.gitignore'), 'node_modules/\nvendor/\n');
    git(w.path, ['add', '.']);
    git(w.path, ['commit', '-m', 'Manifests']);
    git(root, ['merge', '--ff-only', w.branch]);
    mkdirSync(join(root, 'node_modules', 'mini'), { recursive: true });
    const lib = join(root, 'node_modules', 'mini', 'index.js');
    writeFileSync(lib, 'module.exports = 2');
    mkdirSync(join(root, 'vendor'));
    writeFileSync(join(root, 'vendor', 'test.txt'), 'test');
    const invisible = await execute(
      w,
      r,
      'test ! -e node_modules/mini/index.js && test ! -e vendor/test.txt',
      'private',
    );
    assert.ok(invisible.ok);
    const recipe = { ...r, deps: ['node_modules', 'vendor'] };
    const control = await execute(
      w,
      recipe,
      `node -e "require('assert').equal(require('mini')+require('./answer'),42)"
    test "$(cat vendor/test.txt)" = test
    ! touch vendor/unexpected
    ! touch node_modules/mini/index.js`,
      'deps',
    );
    assert.ok(control.ok, control.tail);
    assert.equal(readFileSync(lib, 'utf8'), 'module.exports = 2');
    assert.equal(git(root, ['status', '--porcelain']), '');
    writeFileSync(join(w.path, 'package-lock.json'), 'changed\n');
    await assert.rejects(execute(w, recipe, 'true', 'deps'), /do not match/);
    writeFileSync(join(w.path, 'package-lock.json'), '{}\n');
    mkdirSync(join(w.path, 'vendor'), { recursive: true });
    writeFileSync(join(w.path, 'vendor', 'local.txt'), 'do not hide');
    await assert.rejects(execute(w, recipe, 'true', 'deps'), /empty or absent/);
  },
);
test('Review chunks contain the whole diff, including long lines and deletions', async () => {
  const { reviewDiff } = await import('../dist/local/dossier.js');
  const diff = '-ancienne\n+nouvelle\n'.repeat(700) + '📂'.repeat(10000) + '\n-fin\n';
  for (const room of [0, 1, 152, 8150, 15555, 70000]) {
    const { inline, pages } = reviewDiff(diff, room);
    assert.ok(
      pages.every(
        (page) => page.length <= 5500 && page.length > 0 && Buffer.from(page).toString() === page,
      ),
    );
    assert.equal(inline + pages.join(''), diff);
    assert.ok(inline.length <= room);
  }
});
