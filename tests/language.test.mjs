import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { systemLanguage } from '../dist/local/i18n.js';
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
    spawnSync(resolve('bin/claude-relais.mjs'), args, {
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
  assert.equal(stateLabelsFr.retired, 'Retiré');
  assert.deepEqual(eventText('claim', 'Claimed on Desktop', 'fr'), {
    name: 'Prise',
    detail: 'Pris sur Desktop',
  });
  assert.equal(eventText('note', 'Claimed on Desktop', 'fr').detail, 'Claimed on Desktop');
});
