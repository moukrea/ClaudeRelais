import { icon, esc } from './kit.mjs';

// The same mask pair as the app header in either theme. No second logo.
export const mark = '<span class="brandMark" aria-hidden="true"></span>';
export function machine(kind) {
  const letter = { database: 'layers', terminal: 'terminal', cloud: 'cloud' }[kind];
  return `<span class="machine tile-${kind}">${icon(letter, 34)}</span>`;
}

const stickers = `<svg viewBox="0 0 124 90" aria-hidden="true">
  <ellipse cx="62" cy="79" rx="43" ry="5" fill="#723121" opacity=".12"/>
  <g class="paper-star"><path fill="#fffdf3" stroke="#f4b96c" d="M37 1 43 14 57 7 55 21 70 22 61 34 71 46 56 48 59 63 45 57 39 71 30 59 17 67 18 51 3 49 12 37 2 25 17 23 14 8 29 14Z"/>
  <path fill="#ed633e" d="m37 10 5 10 10-5-2 10 11 1-7 8 7 9-11 1 2 11-10-5-4 11-6-9-10 6 1-11-11-1 6-9-7-9 12-1-2-10 10 4Z"/>
  <path d="M28 34q1-6 4-2m6-2q2-6 5-2m-13 12q12 8 16-5" fill="none" stroke="#502819" stroke-width="2.8" stroke-linecap="round"/></g>
  <g class="paper-oval"><rect x="45" y="24" width="72" height="51" rx="26" fill="#fffdf4" stroke="#fbac77"/>
  <rect x="49" y="28" width="64" height="43" rx="22" fill="#284c3c"/>
  <path d="M57 49q16-14 20-6t8 4 22-5M55 58q16-14 20-6t8 4 22-5M64 63q12-11 17-3t17-4" stroke="#bfe588" stroke-width="3.3" stroke-linecap="round" fill="none"/>
  <circle cx="91" cy="38" r="4" fill="#ffc85b"/></g></svg>`;
const tote = `<svg viewBox="0 0 124 90" aria-hidden="true">
  <ellipse cx="62" cy="82" rx="40" ry="4" fill="#432477" opacity=".16"/>
  <g class="paper-tote">
  <path d="M49 32V18c1-16 31-16 31 1v13" stroke="#995535" stroke-width="5" fill="none"/>
  <path d="M32 27h59l6 51q1 5-5 5H30q-5 0-4-5Z" fill="#bd7745"/>
  <path d="M32 27h54l4 55H29q-4 0-3-5Z" fill="#fff2cf"/>
  <path d="M32 32h53M31 77h54" stroke="#dbac6e" stroke-dasharray="2 2"/>
  <path d="M43 32V18c0-18 29-20 29 0v14" fill="none" stroke="#fef3d8" stroke-width="5"/>
  <path d="M45 32V18q0-12 11-13M74 32V18q0-10-8-13" stroke="#d3996a" stroke-width="1.5" fill="none"/>
  <path d="M40 56C60 28 78 35 74 53S50 80 43 67C37 56 72 51 66 44S34 71 48 68Q60 66 72 53" fill="none" stroke="#7254ce" stroke-width="5" stroke-linecap="round"/>
  <path d="m63 64 6-3 3-7 3 7 7 3-7 2-3 8-3-8Z" fill="#ff7145"/></g></svg>`;

export function assignment(k, kind) {
  const { l } = k;
  const message =
    kind === 'cross'
      ? l(
          'L’API renvoie un prix vide pour les articles gratuits. Corrige l’API et la boutique, puis teste-les ensemble.',
          'The API returns an empty price for free items. Fix the API and the shop, then test them together.',
        )
      : kind === 'express'
        ? l(
            'Dans prix.cjs, remplace « prix || null » par « prix ?? null » pour conserver les montants à zéro.',
            'In price.cjs, replace “price || null” with “price ?? null” to keep zero prices.',
          )
        : l(
            'Dans la boutique, les stickers gratuits ont le même tiret que les articles sans prix. Affiche 0,00 € pour les stickers et teste les deux cas.',
            'In my shop, free stickers show a dash just like items with no price. Show “$0.00” for free items and test both cases.',
          );
  return `<div class="assignment"><b>${l('Léa', 'Lea')}</b><span>${esc(message)}</span></div>`;
}
const row = (time, shape, text, note = '', type = '') =>
  `<div class="log-row ${type}" data-enter="${time}">${icon(shape, 15)}<span>${esc(text)}</span><b>${esc(note)}</b></div>`;
const code = (time, text, color = '', animate = false) =>
  `<div class="code-row ${color}" data-enter="${time}"><span>${color === 'added' ? '+' : color === 'removed' ? '−' : '›'}</span><code${animate ? ` data-type="${esc(text)}"` : ''}>${esc(text)}</code></div>`;
const copy = (time, text) => `<div class="log-copy" data-enter="${time}">${esc(text)}</div>`;
function shop(k, done) {
  const { l } = k;
  return `<div class="shop-sample ${done ? 'fixed' : ''}">${[
    [stickers, l('Stickers', 'Stickers'), l('0,00 €', '$0.00')],
    [tote, l('Sac sur mesure', 'Custom tote'), l('Sur demande', 'On request')],
  ]
    .map(
      (
        [art, name, value],
        i,
      ) => `<div data-enter="${i * 420 + 180}"><div class="art-product">${art}</div>
    <div class="merch-name">${name}</div><div class="value-roll" ${done ? `data-roll="${2150 + i * 950}"` : ''}><b>—</b>${done ? `<b>${value}</b>` : ''}</div></div>`,
    )
    .join('')}</div>`;
}
function transfer(shape, direction) {
  return `<div class="handoff ${direction}"><svg class="lane" viewBox="0 0 100 48" preserveAspectRatio="none" fill="none">
 <path d="M0 24C31 24 31 8 50 8S69 24 100 24" pathLength="100"/>
 <path d="M0 24C31 24 31 40 50 40S69 24 100 24" pathLength="100"/>
 </svg><i>${icon(shape, 16)}</i></div>`;
}
export function activity(k, kind, id) {
  const { l } = k,
    name = l('Léa', 'Lea'),
    price = l('prix', 'price'),
    file = price + '.cjs',
    test = price + '.test.cjs',
    project = l('Boutique', 'Shop'),
    free = l('0,00 €', '$0.00'),
    na = l('Sur demande', 'On request'),
    dev = l('Implémenteur', 'Implementer'),
    team = kind === 'team',
    request = kind === 'cross',
    ticket = 'R-8C47A02B1E';
  const msg = (ms, speaker, shape, text, style = '', typing = false) =>
    `<div class="voice ${style}" data-enter="${ms}"><strong>${shape === 'brand' ? mark : icon(shape, 16)}${speaker}</strong><div${typing ? ` data-type="${esc(text)}"` : ''}>${esc(text)}</div></div>`;
  const lead = (text, ms = 0) => msg(ms, l('Orchestrateur', 'Orchestrator'), 'brand', text);
  const agent = (text, ms = 0, who = dev) => msg(ms, who, 'terminal', text, 'agent-voice');
  const user = (text, ms = 3600) => msg(ms, name, 'chat', text, 'human-voice', true);
  const event = (ms, text, shape = 'check', type = '') =>
    `<div class="log-event ${type}" data-enter="${ms}">${icon(shape, 16)}<span>${esc(text)}</span></div>`;
  const pane = (shape, who, badge, body, style = '') =>
    `<div class="workspace-view ${style}"><div class="console-title">${icon(shape, 16)}<strong>${esc(who)}</strong><small>${esc(badge)}</small></div><div class="console-output">${body}</div></div>`;
  const pair = (left, right, shape = 'tickets', direction = 'outgoing') =>
    `<div class="work-scene" aria-hidden="true"><div class="conversation">${left}</div>${transfer(shape, direction)}${right}</div>`;
  const approve = user(
    l('J’ai relu le diff. Je valide a9c280b.', 'I read the diff. I approve a9c280b.'),
    4240,
  );
  const proof = (ms = 3370) => event(ms, l('3 tests réussis · a9c280b', '3 tests passed · a9c280b'));
  const question = l(
    'Quel texte afficher pour le sac si son prix manque ?',
    'What should the tote show if its price is missing?',
  );
  const answer = l('Affiche « Sur demande ».', 'Show “On request”.');
  const prompt = (accepted, reply = false) =>
    pane(
      'point',
      l('Fenêtre Questions', 'Questions window'),
      ticket,
      copy(560, question) +
        row(
          1350,
          accepted ? 'circle' : 'point',
          '1   ' + na,
          l('Conseil', 'Suggested'),
          accepted ? 'green' : 'suggested',
        ) +
        row(1700, 'point', l('2   Un tiret', '2   A dash'), '—') +
        (reply
          ? `<div class="answer-log" data-roll="5160">${event(2450, l('Agent en pause · 0 token', 'Agent paused · 0 tokens'), 'clock', 'neutral')}${event(5160, l('Réponse transmise · reprise', 'Reply sent · resuming'))}</div>`
          : event(
              accepted ? 4030 : 2450,
              accepted
                ? l('Réponse transmise', 'Reply sent')
                : l('Agent en pause · 0 token', 'Agent paused · 0 tokens'),
              accepted ? 'check' : 'clock',
              accepted ? '' : 'neutral',
            )),
      'answer-frame',
    );
  const issue = () =>
    pair(
      lead(
        l(
          'Je retrouve le projet Boutique. Dans le catalogue, ces deux articles ont des valeurs différentes.',
          'I found the Shop project. These items have different prices in the catalogue.',
        ),
      ) +
        event(1790, l('Stickers gratuits · prix = 0', 'Free stickers · price = 0'), 'box', 'neutral') +
        event(2450, l('Sac sur mesure · prix = null', 'Custom tote · price = null'), 'box', 'neutral'),
      pane('monitor', project, l('Avant correction', 'Before the fix'), shop(k, false), 'shop-window'),
      'search',
    );
  const brief = () =>
    pair(
      lead(
        l(
          'J’ouvre un ticket. L’agent reçoit les deux cas à tester et les fichiers utiles.',
          'I’ll open a ticket with both test cases and the relevant files.',
        ),
      ) +
        event(
          1060,
          l('Historique gardé dans le chat', 'History stays in this chat'),
          'lock',
          'neutral',
        ) +
        event(3360, l('Session de l’implémenteur ouverte', 'Implementer session started'), 'terminal'),
      pane(
        'tickets',
        l('Ticket transmis', 'Ticket sent'),
        ticket,
        copy(
          840,
          l('Distinguer un prix à zéro d’un prix absent', 'Distinguish zero from a missing price'),
        ) +
          row(1600, 'terminal', 'src/' + file, l('Modifier', 'Edit')) +
          row(2080, 'box', 'test/' + test, l('Tester', 'Test')) +
          row(2740, 'branch', l('Copie Git isolée', 'Isolated checkout'), 'main → relais', 'violet'),
      ),
      'tickets',
    );
  const diff = (express = false) =>
    pane(
      'terminal',
      express ? file : dev,
      express ? l('Édition exacte', 'Exact edit') : file,
      express
        ? code(510, 'return ' + price + ' || null', 'removed') +
            code(1450, 'return ' + price + ' ?? null', 'added', true) +
            event(3450, l('Une seule ligne modifiée', 'One line changed'))
        : code(320, 'return ' + price + ' ? money(' + price + ') : "—"', 'removed') +
            code(1030, 'if (' + price + ' == null) return "' + na + '"', 'added', true) +
            code(3030, 'return money(' + price + ')', 'added', true) +
            event(4650, l('2 ajouts · 1 suppression', '2 additions · 1 deletion'), 'branch', 'neutral'),
      'diff-view',
    );
  const tests = (broken = false) =>
    pane(
      'terminal',
      request ? l('Test commun', 'Joint test') : test,
      'node --test',
      row(500, 'check', l('T-shirt', 'T-shirt'), l('12,50 €', '$12.50'), 'green') +
        row(
          1350,
          broken ? 'close' : 'check',
          'Stickers',
          broken ? '—' : free,
          broken ? 'red' : 'green',
        ) +
        row(1930, 'check', l('Sac sur mesure', 'Custom tote'), na, 'green') +
        event(
          2850,
          broken
            ? l('Livraison bloquée', 'Delivery blocked')
            : l('3 tests réussis sur 3', '3 of 3 tests passed'),
          broken ? 'lock' : 'check',
          broken ? 'bad' : '',
        ),
    );
  const delivery = () =>
    pair(
      lead(
        l(
          'J’ai intégré le correctif validé. La branche main reste intacte.',
          'I integrated the approved fix. The main branch is unchanged.',
        ),
      ) +
        `<div class="git-split" data-enter="1060"><svg viewBox="0 0 74 64" fill="none" stroke-width="2.5">
 <path d="M7 14H66" stroke="var(--quiet)"/><circle cx="9" cy="14" r="5" fill="var(--quiet)"/>
 <path d="M28 14C42 14 29 50 53 50H67" stroke="var(--go)" pathLength="1" class="branch-path"/>
 <circle cx="28" cy="14" r="5" fill="var(--quiet)"/><circle cx="66" cy="14" r="5" fill="var(--quiet)"/><circle data-enter="2300" cx="66" cy="50" r="6" fill="var(--go)"/></svg>
 <div><code>main</code><code data-enter="2260">${l('relais/boutique/integration', 'relais/shop/integration')}</code></div></div>` +
        event(3990, l('Ticket livré · a9c280b', 'Ticket delivered · a9c280b')),
      pane('monitor', project, l('Après correction', 'After the fix'), shop(k, true), 'shop-window'),
      'branch',
    );
  const ask = () =>
    pair(
      agent(
        l(
          'Le test distingue bien 0 et null. Pour le sac, il me manque le libellé à afficher.',
          'The test distinguishes 0 and null. I need the wording for the tote.',
        ),
      ) +
        (kind === 'questions'
          ? event(
              2750,
              l('Notification reçue sur le poste', 'Notification received on this device'),
              'monitor',
            )
          : user(answer, 3400)),
      prompt(false, kind !== 'questions'),
      'point',
      kind === 'questions' ? 'incoming' : 'reply',
    );
  const steps = {
    launch: issue,
    request: issue,
    lead: () =>
      pair(
        lead(
          l(
            'Depuis ce dossier, je retrouve le projet, les droits et la commande de test.',
            'This folder tells me which project, permissions and tests to use.',
          ),
        ) +
          event(
            3100,
            l('Le calcul des prix est sensible', 'Pricing is marked sensitive'),
            'lock',
            'neutral',
          ),
        pane(
          'folder',
          'Studio',
          project,
          row(410, 'box', '~/Studio/' + l('boutique', 'shop'), l('Projet', 'Project')) +
            row(1060, 'people', name, l('Membre', 'Member')) +
            row(1770, 'terminal', 'node --test', l('Contrôle', 'Check')) +
            row(2480, 'lock', 'src/' + file, l('Sensible', 'Sensitive'), 'violet'),
        ),
        'search',
      ),
    brief,
    consult: () =>
      pair(
        lead(
          l(
            'Avant de modifier la boutique, vérifie la règle du catalogue dans le ticket précédent.',
            'Check the catalogue rule in the previous ticket before we change the shop.',
          ),
        ) +
          agent(
            l(
              'L’API distingue bien les deux. Seul l’affichage doit changer.',
              'The API is correct. Only the display needs a fix.',
            ),
            3380,
            'Consultant',
          ),
        pane(
          'search',
          l('Consultant', 'Consultant'),
          l('Lecture seule', 'Read-only'),
          code(470, 'GET /items') +
            code(1350, '{ "price": 0 }') +
            code(2130, '{ "price": null }') +
            event(2820, l('Deux valeurs distinctes', 'Two distinct values')),
        ),
        'search',
        'both',
      ),
    plan: () =>
      pair(
        lead(
          l(
            'Le projet exige ton accord pour modifier les prix. Voici le plan de l’agent.',
            'This project requires your approval for pricing changes. Here’s the agent’s plan.',
          ),
        ) + user(l('Oui, je valide ce plan.', 'Yes, I approve the plan.'), 3420),
        pane(
          'layers',
          l('Planificateur', 'Planner'),
          ticket,
          row(440, 'circle', l('Reproduire le défaut', 'Reproduce the bug'), test) +
            row(1220, 'circle', l('Corriger le formatage', 'Fix formatting'), file) +
            row(1900, 'circle', l('Vérifier le catalogue', 'Check catalogue'), 'node --test') +
            event(5320, l('Plan approuvé avant modification', 'Plan approved before editing')),
        ),
        'lock',
        'both',
      ),
    worker: () =>
      pair(
        agent(
          l(
            'J’ai ajouté un test dans la copie Git. Il échoue pour les stickers gratuits.',
            'I added a test in the isolated checkout. The free stickers fail it.',
          ),
        ) +
          agent(
            l(
              'La condition traite 0 comme un prix absent.',
              'The condition treats 0 as a missing price.',
            ),
            3410,
          ),
        pane(
          'terminal',
          dev,
          test,
          code(210, 'node --test', '', true) +
            code(1130, l('✕ prix des stickers', '✕ sticker price')) +
            code(1770, l('reçu     —', 'received   —'), 'removed') +
            code(2420, l('attendu  0,00 €', 'expected   $0.00'), 'added') +
            event(3190, l('Défaut reproduit', 'Bug reproduced'), 'close', 'bad'),
          'diff-view',
        ),
        'terminal',
      ),
    ask,
    answer: () =>
      pair(
        user(answer, 900) +
          lead(
            l(
              'Je transmets ton choix uniquement au poste qui détient le ticket.',
              'I’ll send your choice only to the device holding this ticket.',
            ),
            3400,
          ),
        prompt(true),
        'refresh',
      ),
    resume: () =>
      pair(
        lead(
          l(
            'Ta réponse réveille l’implémenteur sur le même ticket. Le budget restant suffit.',
            'Your reply restarts the implementer on this ticket, within the remaining budget.',
          ),
        ) +
          agent(
            l('Je ne traite que null comme un prix absent.', 'Only null counts as missing now.'),
            2350,
          ),
        diff(),
        'refresh',
      ),
    checks: () =>
      pair(
        lead(
          l(
            'Je relance les tests du dépôt sur le correctif.',
            'I’ll run the repository checks on the fix.',
          ),
        ) +
          agent(
            l(
              'Les trois prix sont corrects. Le commit est prêt à relire.',
              'All three prices are correct. The commit is ready for review.',
            ),
            3240,
          ),
        tests(),
        'check',
        'incoming',
      ),
    review: () =>
      pair(
        msg(
          0,
          l('Relecteur', 'Reviewer'),
          'eye',
          l(
            'J’ai relu le diff dans une session séparée. Les critères sont respectés.',
            'I reviewed the diff in a separate session. Both criteria are met.',
          ),
          'agent-voice',
        ) + (team ? proof() : approve),
        pane(
          'eye',
          l('Revue indépendante', 'Independent review'),
          'a9c280b',
          row(790, 'check', '0', free, 'green') +
            row(1470, 'check', 'null', na, 'green') +
            row(
              2100,
              'check',
              l('Prix positifs', 'Positive prices'),
              l('Inchangés', 'Unchanged'),
              'green',
            ) +
            event(3100, l('3 tests réussis · revue favorable', '3 tests passed · review accepted')),
        ),
        'eye',
        'incoming',
      ),
    approve: () =>
      pair(
        lead(
          l(
            'Les tests et la revue sont passés. Tu veux intégrer le commit a9c280b ?',
            'Checks and review passed. Integrate commit a9c280b?',
          ),
        ) + approve,
        diff(),
        'branch',
        'both',
      ),
    done: delivery,
  };
  if (kind === 'express')
    Object.assign(steps, {
      brief: () =>
        pair(
          lead(
            l(
              'Je crée le ticket et j’applique directement ta ligne dans une copie Git.',
              'I’ll open the ticket and apply that exact edit in an isolated checkout.',
            ),
          ) + event(2890, l('Aucune session supplémentaire', 'No extra session'), 'bolt'),
          diff(true),
          'bolt',
        ),
      checks: () =>
        pair(
          lead(
            l(
              'Je vérifie le changement avec les tests habituels du projet.',
              'I’ll verify the edit using the usual project tests.',
            ),
          ) + event(3140, l('Commit prêt · 8c7d67e', 'Commit ready · 8c7d67e')),
          pane(
            'terminal',
            test,
            'node --test',
            row(420, 'check', '12.5', '12.5', 'green') +
              row(1220, 'check', '0', '0', 'green') +
              row(2080, 'check', 'null', 'null', 'green') +
              event(2780, l('3 tests réussis sur 3', '3 of 3 tests passed')),
          ),
          'check',
          'incoming',
        ),
      done: () =>
        pair(
          user(l('J’ai relu la ligne. Intègre 8c7d67e.', 'I checked the edit. Integrate 8c7d67e.'), 0) +
            lead(
              l(
                'C’est fait. Le diff et les tests restent sur le ticket.',
                'Done. The ticket keeps the diff and checks.',
              ),
              2450,
            ),
          pane(
            'branch',
            l('Livraison locale', 'Local delivery'),
            '8c7d67e',
            row(1100, 'bolt', file, l('1 ligne', '1 line')) +
              row(2050, 'check', 'node --test', '3/3', 'green') +
              row(2690, 'branch', 'main', l('Intacte', 'Unchanged')) +
              event(3240, l('Ticket livré', 'Ticket delivered')),
          ),
          'branch',
        ),
    });
  if (request)
    Object.assign(steps, {
      lead: () =>
        pair(
          lead(
            l(
              'Un ticket par projet. La boutique attend la correction de l’API avant de démarrer.',
              'One ticket per project. The shop waits for the API fix before starting.',
            ),
          ) + user(l('Oui, lance ce plan.', 'Yes, start this plan.'), 2900),
          pane(
            'layers',
            'Studio',
            l('2 tickets', '2 tickets'),
            row(500, 'terminal', '01 · API', l('Renvoyer zéro', 'Return zero')) +
              row(1470, 'clock', '02 · ' + project, l('En attente', 'Waiting')) +
              event(4640, l('Le ticket API démarre', 'API work started'), 'pulse'),
          ),
          'layers',
        ),
      api: () =>
        pair(
          agent(
            l(
              'Les prix gratuits étaient convertis en null. J’ai corrigé la réponse.',
              'Free items were converted to null. I fixed the response.',
            ),
            0,
            'API',
          ) + user(l('Je valide le commit API f2ad3e6.', 'I approve API commit f2ad3e6.'), 3570),
          pane(
            'terminal',
            dev,
            'API',
            code(240, 'GET /items/stickers') +
              code(1060, '{ "price": null }', 'removed') +
              code(1770, '{ "price": 0 }', 'added', true) +
              event(2840, l('Tests API réussis', 'API tests passed')),
          ),
          'terminal',
          'both',
        ),
      contract: () =>
        pair(
          lead(
            l(
              'La boutique reçoit le contrat et la référence du commit API.',
              'The shop gets the contract and the API commit reference.',
            ),
          ) + event(3410, l('Le ticket boutique démarre', 'Shop work started'), 'pulse'),
          pane(
            'link',
            'API → ' + project,
            'f2ad3e6',
            row(580, 'circle', 'price: 0', l('Gratuit', 'Free')) +
              row(1450, 'circle', 'price: null', l('Inconnu', 'Unknown')) +
              event(
                2300,
                l('Historique API gardé privé', 'API history kept private'),
                'lock',
                'neutral',
              ),
          ),
          'link',
        ),
      worker: ask,
      fix: () =>
        pair(
          lead(
            l(
              'Je vérifie le résultat avec la version de l’API qui vient d’être livrée.',
              'I’ll test the result with the newly delivered API version.',
            ),
          ) +
            agent(
              l(
                'La boutique masque encore le zéro. Je corrige la condition.',
                'The shop still hides zero. I’ll fix the condition.',
              ),
              3340,
              project,
            ),
          tests(true),
          'refresh',
          'incoming',
        ),
      done: () =>
        pair(
          agent(
            l(
              'J’ai corrigé la condition et relancé le test commun. Les deux versions fonctionnent ensemble.',
              'I fixed the condition and reran the joint test. Both versions work together.',
            ),
          ) + user(l('Je valide la boutique.', 'I approve the shop.'), 3430),
          pane(
            'branch',
            l('Test commun', 'Joint test'),
            'Studio',
            row(680, 'check', 'API', 'f2ad3e6', 'green') +
              row(1320, 'check', project, 'a9c280b', 'green') +
              row(2070, 'check', 'Stickers', free, 'green') +
              event(4830, l('Les deux tickets sont livrés', 'Both tickets delivered')),
          ),
          'check',
          'both',
        ),
    });
  return steps[id]();
}
