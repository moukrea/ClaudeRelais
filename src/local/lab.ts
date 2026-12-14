import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { git } from './git.js';
import { bin } from './model.js';
import type { Ticket } from '../core/types.js';

// Everything, including the review consent, is scoped to a disposable repository
// generated here. No user path, command, credential or model is accepted.
export function lab() {
  const tmp = mkdtempSync(join(tmpdir(), 'relais-lab-'));
  const checkout = join(tmp, 'synthetic');
  const env = {
    PATH: process.env.PATH,
    HOME: tmp,
    LANG: 'C.UTF-8',
    RELAIS_HOME: join(tmp, 'local'),
    RELAIS_DEVICE: 'Laboratoire',
    RELAIS_PROFILE: 'local',
    RELAIS_CLAUDE: join(tmp, 'unavailable'),
  };
  function cli<T = Ticket>(...args: string[]): T {
    return JSON.parse(
      execFileSync(process.execPath, [bin, ...args, '--json'], {
        encoding: 'utf8',
        env,
        cwd: checkout,
        timeout: 60000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
  }
  try {
    mkdirSync(checkout);
    git(checkout, ['init', '-q', '-b', 'main']);
    writeFileSync(join(checkout, 'first.cjs'), 'module.exports = xs => xs[0] || null\n');
    git(checkout, ['add', '.']);
    git(checkout, [
      '-c',
      'user.name=Atelier',
      '-c',
      'user.email=demo@localhost',
      'commit',
      '-qm',
      'Initial',
    ]);
    const initial = git(checkout, ['rev-parse', 'main']);
    cli(
      'init',
      '--project',
      'atelier',
      '--check',
      'node --test tests/*.test.cjs',
      '--regression',
      'node --check first.cjs',
      '--sensitive',
      'auth',
    );
    const t = cli(
      'ticket',
      'Conserver la valeur zéro',
      '--criteria',
      'first([0]) doit rendre 0. Une liste vide rend null.',
      '--scope',
      'first.cjs,tests',
      '--proof',
      'tests',
    );
    const job = cli<{ worktree: string }>('go', t.id, '--manual');
    cli('plan', t.id, 'Reproduire le défaut sur zéro puis contrôler la liste vide.');
    mkdirSync(join(job.worktree, 'tests'));
    writeFileSync(
      join(job.worktree, 'tests/first.test.cjs'),
      "const first=require('../first.cjs'),assert=require('node:assert/strict')\nassert.equal(first([]),null)\nassert.equal(first([0]),0)\n",
    );
    const red = cli<string>('red', t.id);
    assert.ok(red.startsWith('Test rouge'));
    writeFileSync(join(job.worktree, 'first.cjs'), 'module.exports = xs => xs[0] ?? null\n');
    const checked = cli('finish', t.id, 'Le zéro est conservé.');
    assert.equal(checked.point?.kind, 'delivery');
    assert.deepEqual(checked.evidence?.gates, ['check', 'regression']);
    assert.ok(checked.evidence.red);
    const diff = cli<string>('diff', t.id);
    assert.ok(diff.includes('?? null'));
    cli('approve', t.id, '--commit', checked.evidence.sha);
    const delivered = cli('land', t.id);
    assert.equal(delivered.state, 'delivered');
    assert.equal(git(checkout, ['rev-parse', 'main']), initial);
    assert.equal(git(checkout, ['rev-parse', 'relais/atelier/integration']), checked.evidence.sha);
    assert.equal(delivered.usage.requests, 0);
    return {
      ticketId: t.id,
      preuve: 'test rouge gelé, correction, test vert et non-régression',
      validation: 'accord simulé sur le SHA dans le dépôt fictif',
      livraison: delivered.delivery,
      branchePrincipale: 'intacte',
      requêtesClaude: delivered.usage.requests,
      nettoyage: 'dépôt et magasin de démonstration retirés',
    };
  } finally {
    rmSync(tmp, { force: true, recursive: true });
  }
}
