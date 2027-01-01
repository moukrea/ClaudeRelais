import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bin } from './fixtures/native.mjs';
function systemLanguage(locale) {
  const r = spawnSync(bin, ['--help'], {
    env: { ...process.env, RELAIS_LANG: '', LANG: '', LC_ALL: '', LC_MESSAGES: '', ...locale },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  if (r.stdout.includes('Parler à l’orchestrateur')) return 'fr';
  assert.match(r.stdout, /Talk to the orchestrator/);
  return 'en';
}
import { decisionText, eventText, stateLabelsFr } from '../dist/core/types.js';

test('System language, English fallback, explicit overrides and service messages', (t) => {
  for (const locale of ['fr', 'fr_CA.UTF-8', 'fr-FR', 'FR_BE@euro'])
    assert.equal(systemLanguage({ LANG: locale }), 'fr');
  for (const locale of [undefined, 'C.UTF-8', 'fruity', 'de_DE', 'es', 'ja-JP'])
    assert.equal(systemLanguage({ LANG: locale }), 'en');
  assert.equal(systemLanguage({ LANG: 'fr', LC_MESSAGES: 'it', LC_ALL: 'fr' }), 'fr');
  assert.equal(systemLanguage({ LANG: 'fr', LC_MESSAGES: 'es' }), 'en');
  const root = mkdtempSync(join(tmpdir(), 'relais-language-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (locale, ...args) =>
    spawnSync(bin, args, {
      cwd: root,
      env: {
        ...process.env,
        LC_ALL: locale,
        RELAIS_HOME: join(root, 'state'),
        RELAIS_LANG: '',
        RELAIS_PROFILE: 'local',
      },
      encoding: 'utf8',
    });
  assert.match(run('fr_CA', '--help').stdout, /Parler à l’orchestrateur/);
  assert.match(run('de_DE', '--help').stdout, /Talk to the orchestrator/);
  assert.match(run('fr_FR', '--lang', 'en', '--help').stdout, /Talk to the orchestrator/);
  assert.match(run('en_US', '--help', '--lang=fr').stdout, /Parler à l’orchestrateur/);
  assert.match(run('en_US', 'guide', '--lang=fr').stdout, /ClaudeRelais\/fr\//);
  assert.match(run('fr_FR', 'show', 'invalid').stderr, /Numéro de ticket invalide/);
  assert.match(run('fr_FR', 'show', 'R-1234567890').stderr, /Ticket introuvable/);
  assert.match(run('de_DE', 'show', 'invalid').stderr, /Invalid ticket ID/);
  assert.match(run('fr_FR', 'where', '--lang=system').stdout, /Dossier non lié/);
  assert.match(run('it_IT', 'where').stdout, /Unlinked folder/);
  assert.match(run('fr_FR', 'whoami').stdout, /compte · /);
  assert.match(run('fr_FR', 'whoami').stdout, /administrateur · oui/);
  assert.equal(JSON.parse(run('fr_FR', 'whoami', '--json').stdout).admin, true);
  assert.notEqual(run('en', '--lang', 'unknown', '--help').status, 0);
  assert.notEqual(run('fr', '--lang=fr', '--lang=en', '--help').status, 0);
});
test('Only built-in prompts are localised, never a user question or an option', () => {
  const question = { kind: 'question', text: 'Approved?', choices: ['Approve', 'Correct'] };
  assert.deepEqual(decisionText(question, 'fr'), question);
  const delivery = {
    kind: 'delivery',
    text: 'Approve commit 1234abcd1234 after reading the diff and the evidence.',
    choices: ['Approve', 'Correct'],
  };
  const fr = decisionText(delivery, 'fr');
  assert.match(fr.text, /Valider le commit 1234abcd1234/);
  assert.equal(fr.choices[0], 'Approuver');
  assert.deepEqual(decisionText(fr, 'en'), delivery);
  // The same words say what goes on, then what to look at once it is overdue.
  const merged = { kind: 'forge', text: 'Merged. Deployment under way.', choices: ['Check'] };
  const live = { ...merged, until: Date.now() + 60_000 };
  assert.deepEqual(
    [decisionText(live, 'en'), decisionText(live, 'fr'), decisionText(merged, 'fr')].map((p) => p.text),
    [merged.text, 'Fusionné. Déploiement en cours.', 'Fusionné. Vérifier le déploiement.'],
  );
  assert.equal(eventText('note', merged.text, 'fr').detail, 'Fusionné. Déploiement en cours.');
  assert.equal(stateLabelsFr.retired, 'Retiré');
  assert.deepEqual(eventText('claim', 'Claimed on Desktop', 'fr'), {
    name: 'Prise',
    detail: 'Pris sur Desktop',
  });
  assert.equal(eventText('note', 'Claimed on Desktop', 'fr').detail, 'Claimed on Desktop');
  const advanced = 'The base advanced: it is merged here and the checks run again.';
  assert.match(eventText('refresh', advanced, 'fr').detail, /^La base a avancé/);
  const noted = 'A note was added: the session reads it before the delivery.';
  assert.match(eventText('refresh', noted, 'fr').detail, /^Une note a été ajoutée/);
});
