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
    criteria: 'répond correctement',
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
test('Test rouge, preuve complète et intégration sans toucher au checkout', async () => {
  const { w, t, r, root, file } = fixture();
  const initial = at(root);
  writeFileSync(join(root, 'answer.js'), 'notes non commitées');
  await recordRed(w, t, r);
  writeFileSync(join(w.path, 'answer.js'), 'module.exports = 42');
  const { sha, gates } = await check(w, t, r, true);
  assert.deepEqual(gates, ['check', 'regression']);
  writeFileSync(file, 'process.exit(0)');
  await assert.rejects(check(w, t, r, true), /gelé/);
  assert.throws(() => assertClean(w, sha));
  assert.throws(() => integrate(w, sha));
  git(w.path, ['restore', 'tests/answer.js']);
  integrate(w, sha);
  integrate(w, sha);
  assert.equal(at(root, integration(t.project)), sha);
  assert.equal(at(root), initial);
  assert.equal(readFileSync(join(root, 'answer.js'), 'utf8'), 'notes non commitées');
});
test('Base avancée entre preuve et livraison', async () => {
  const { w, t, r, root } = fixture();
  await recordRed(w, t, r);
  writeFileSync(join(w.path, 'answer.js'), 'module.exports = 42');
  const { sha } = await check(w, t, r, true);
  git(root, ['commit', '--allow-empty', '-m', 'Modification simultanée']);
  assert.throws(() => integrate(w, sha), /avancé/);
  const fresh = prepareTree(t, r);
  const proof = await check(fresh, t, r, true);
  assert.notEqual(proof.sha, sha);
  integrate(fresh, proof.sha);
});
test('Un échec de démarrage et un test déjà vert ne sont pas un test rouge', async () => {
  const { w, t, r } = fixture();
  await assert.rejects(recordRed(w, t, { ...r, check: 'ceci-n-existe-pas' }), /indisponible/);
  await assert.rejects(recordRed(w, t, { ...r, check: 'true' }), /déjà vert/);
  writeFileSync(join(w.path, 'answer.js'), 'module.exports = 42');
  await assert.rejects(recordRed(w, t, r), /Seuls des tests/);
});
test(
  'Le bac à sable ne donne accès ni au magasin, ni aux variables, ni à Git',
  { skip: sandbox !== 'linux' },
  async () => {
    const { w, r } = fixture();
    process.env.RELAIS_CREDENTIAL_TEST = 'private';
    const result = await execute(
      w,
      r,
      `test ! -e "${process.env.RELAIS_HOME}" && ! printenv RELAIS_CREDENTIAL_TEST && test ! -s .git && test ! -e /home/other && touch ok`,
      'isolation',
    );
    assert.ok(result.ok, result.tail);
  },
);
test('Les conventions parentes parviennent à la correction, au dossier et à la revue, même avec des chemins littéraux', async () => {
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
