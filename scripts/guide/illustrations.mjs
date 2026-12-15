import { icon, esc } from './kit.mjs';

// The same mask pair as the app header in either theme. No second logo.
export const mark = '<span class="brandMark" aria-hidden="true"></span>';
export function machine(kind) {
  const letter = { database: 'layers', terminal: 'terminal', cloud: 'cloud' }[kind];
  return `<span class="machine tile-${kind}">${icon(letter, 34)}</span>`;
}
const glyph = (name) =>
  name === 'relais'
    ? mark
    : name === 'user'
      ? '<span class="portrait">L</span>'
      : `<span class="work-role">${icon(name, 17)}</span>`;
function message(speaker, img, text, at, typing = false) {
  const words = esc(text);
  return `<div class="turn ${img === 'user' ? 'human' : ''}" data-enter="${at}">${glyph(img)}
 <div class="bubble"><b>${esc(speaker)}</b><span ${typing ? `data-type="${words}"` : ''}>${words}</span></div></div>`;
}
const title = (name, shape, badge = '') =>
  `<div class="work-title">${icon(shape, 15)}<strong>${esc(name)}</strong>${badge ? `<span>${esc(badge)}</span>` : ''}</div>`;
function shell(head, body, at = 800, style = '') {
  return `<div class="work-paper ${style}" data-enter="${at}">${head}<div class="work-body">${body}</div></div>`;
}
function code(text, time, color = '') {
  return `<div class="code-row ${color}" data-enter="${time}"><span>${color === 'added' ? '+' : color === 'removed' ? '−' : '›'}</span><code>${esc(text)}</code></div>`;
}
function line(name, value, at, shape = 'check', color = '') {
  return `<div class="work-line ${color}" data-enter="${at}">${icon(shape, 15)}<span>${esc(name)}</span><b>${esc(value)}</b></div>`;
}
const wave = (text, time, shape = 'check') =>
  `<div class="receipt" data-enter="${time}">${icon(shape, 15)}<span>${esc(text)}</span></div>`;
function store(l, done) {
  const products = [
    [
      l('Échantillon', 'Sample'),
      done ? l('0,00 €', '$0.00') : '—',
      'M7 6H21L25 12 20 19 7 19 3 12Z M7 6 12 12 21 6 M12 12V19',
    ],
    [
      l('Sur mesure', 'Custom piece'),
      done ? l('Sur demande', 'On request') : '—',
      'M3 19V9L14 3 25 9V19L14 25Z M3 9 14 15 25 9M14 15V25',
    ],
  ];
  return `<div class="shop-sample ${done ? 'fixed' : ''}">${products
    .map(
      ([name, price, path], n) => `<div data-enter="${1300 + n * 440}">
   <svg viewBox="0 0 28 28" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>
   <span>${esc(name)}</span><b>${esc(price)}</b></div>`,
    )
    .join('')}</div>`;
}
function branch(l, sha) {
  return shell(
    title(l('Livraison locale', 'Local delivery'), 'branch', sha),
    `<div class="commit-flow"><svg viewBox="0 0 118 68" fill="none" stroke-width="2.5"><path d="M7 12H107" stroke="var(--quiet)"/>
    ${[12, 42, 72, 102].map((x) => `<circle cx="${x}" cy="12" r="5" fill="var(--quiet)"/>`).join('')}
    <path d="M42 12C62 12 52 54 80 54H102" pathLength="1" class="branch-path" stroke="var(--go)"/>
    <g data-enter="1900"><circle cx="103" cy="54" r="12" fill="var(--go-soft)"/><path d="m97 54 4 4 8-9" stroke="var(--go-ink)" stroke-linecap="round"/></g></svg>
    <div><code>main</code><code data-enter="1560">${l('relais/boutique/integration', 'relais/shop/integration')}</code></div></div>`,
    450,
  );
}
export function activity(k, kind, id) {
  const { l } = k,
    lea = l('Léa', 'Lea'),
    worker = l('Implémenteur', 'Implementer');
  const project = l('Boutique', 'Shop'),
    price = l('prix', 'price'),
    file = price + '.cjs';
  const say = (text, at = 0, typing = false) => message(lea, 'user', text, at, typing);
  const lead = (text, at = 0) => message('Relais', 'relais', text, at);
  const role = (name, glyph, text, at = 0) => message(name, glyph, text, at);
  const agent = (text, at) => role(worker, 'terminal', text, at);
  const request = l(
    'Garde les prix à zéro. Un prix absent, c’est différent.',
    'Show zero prices. A missing price is a different case.',
  );
  const result = l('Sur demande', 'On request');
  const reply = l('Oui, affiche « Sur demande ».', 'Yes, show “On request”.');
  const first = l(
    'Je garde ton contexte ici. L’agent recevra le ticket et les fichiers utiles.',
    'I’ll keep your context here and send just the ticket and relevant files.',
  );
  const diff = (express = false) =>
    shell(
      title(file, 'terminal', express ? '8c7d67e' : 'a9c280b'),
      express
        ? code('return ' + price + ' || null', 1050, 'removed') +
            code('return ' + price + ' ?? null', 1700, 'added')
        : code('return ' + price + ' ? money(' + price + ') : "—"', 1000, 'removed') +
            code('if (' + price + ' == null) return "' + result + '"', 1600, 'added') +
            code('return money(' + price + ')', 2100, 'added'),
      650,
      'work-code',
    );
  const checks = (broken = false) =>
    shell(
      title(l('Contrôles du projet', 'Project checks'), 'terminal', 'node --test'),
      line(l('Montant positif', 'Positive price'), '12.50', 1200, 'check', 'green') +
        line(
          l('Prix nul', 'Zero price'),
          broken ? '—' : l('0,00 €', '$0.00'),
          1860,
          broken ? 'close' : 'check',
          broken ? 'red' : 'green',
        ) +
        line(l('Prix absent', 'Missing price'), result, 2480, 'check', 'green'),
      760,
    );
  const question = (choice) =>
    shell(
      title('Questions', 'point', project),
      `<strong class="fiction">${l('Que faut-il afficher si le prix manque ?', 'What should an item with no price show?')}</strong>` +
        line('1   ' + result, l('Recommandé', 'Suggested'), 1000, 'point', choice ? 'green' : '') +
        line(l('2   Un tiret', '2   A dash'), '—', 1380, 'point'),
      440,
      'question-sample',
    );
  const answer = (time = 2510) => say(reply, time, true);
  const team = {
    request: () =>
      say(request, 0, true) +
      store(l, false) +
      lead(
        l('Je vois le problème. Les deux cas affichent un tiret.', 'I see it. Both cases show a dash.'),
        2600,
      ),
    lead: () =>
      say(request) +
      lead(first, 720) +
      shell(
        title('Studio', 'layers', project),
        line('src/' + file, l('Affichage', 'Display'), 1860, 'box') +
          line('test/' + price + '.test.cjs', 'Tests', 2390, 'check'),
        1480,
      ),
    brief: () =>
      lead(first) +
      shell(
        title('R-8C47A02B1E', 'tickets', project),
        `<strong class="fiction" data-enter="1130">${l('Distinguer prix nul et prix absent', 'Distinguish zero and missing prices')}</strong>` +
          line(
            l('Zéro reste visible', 'Zero stays visible'),
            l('Critère 1', 'Criterion 1'),
            1610,
            'circle',
          ) +
          line(
            l('Le prix absent a un libellé', 'Missing prices get a label'),
            l('Critère 2', 'Criterion 2'),
            2080,
            'circle',
          ),
        770,
      ) +
      wave(
        l('2 fichiers ciblés · historique du chat exclu', '2 relevant files · no chat history'),
        3100,
        'tickets',
      ),
    consult: () =>
      lead(l('Quelle règle utilisait déjà le catalogue ?', 'How did the catalogue handle this?')) +
      shell(
        title(l('Consultation', 'Consultation'), 'search', l('Lecture seule', 'Read-only')),
        code('GET /items', 1180) +
          code('price: 0      →  ' + l('gratuit', 'free'), 1590) +
          code('price: null   →  ' + l('inconnu', 'unknown'), 2040),
        700,
        'work-code',
      ) +
      role(
        l('Consultant', 'Consultant'),
        'search',
        l(
          'L’API distingue déjà ces valeurs. Seule la boutique doit changer.',
          'The API distinguishes these values. Only the shop needs a change.',
        ),
        2950,
      ),
    plan: () =>
      role(
        l('Planificateur', 'Planner'),
        'lock',
        l(
          'Ce calcul est sensible. Voici le plan avant toute modification.',
          'Pricing is sensitive. Here is the plan before any edits.',
        ),
      ) +
      shell(
        title(l('Plan proposé', 'Proposed plan'), 'layers'),
        line(l('Reproduire les deux cas', 'Reproduce both cases'), price + '.test.cjs', 1230, 'circle') +
          line(l('Corriger l’affichage', 'Fix the display'), file, 1810, 'circle'),
        760,
      ) +
      say(l('Oui pour ce plan.', 'I approve this plan.'), 2640, true),
    worker: () =>
      agent(
        l(
          'J’ai reproduit le défaut dans la copie de travail.',
          'I reproduced the issue in the isolated checkout.',
        ),
      ) +
      shell(
        title(price + '.test.cjs', 'terminal'),
        code('node --test', 920) +
          code('expected: ' + l('0,00 €', '$0.00'), 1510, 'added') +
          code('received: —', 1920, 'removed'),
        620,
        'work-code',
      ) +
      agent(l('Il reste une règle produit à préciser.', 'I need one product decision.'), 2800),
    ask: () =>
      agent(l('Je sauvegarde mes changements sur ce ticket.', 'I’m saving my changes on this ticket.')) +
      question(false) +
      answer(2730),
    resume: () =>
      say(reply) +
      diff() +
      wave(
        l('Reprise sur le même ticket · 2 lignes ajoutées', 'Same ticket resumed · 2 added lines'),
        3000,
        'refresh',
      ),
    checks: () =>
      agent(l('Je vérifie les deux cas et le prix normal.', 'Checking both cases and a normal price.')) +
      checks() +
      wave(l('3 tests réussis · commit a9c280b', '3 tests passed · commit a9c280b'), 3420),
    review: () =>
      role(
        l('Relecteur', 'Reviewer'),
        'eye',
        l('Je compare le changement aux deux critères.', 'Checking the change against both criteria.'),
      ) +
      diff() +
      wave(l('Revue indépendante réussie', 'Independent review passed'), 3070),
    approve: () =>
      lead(
        l(
          'Tout est vert. J’intègre ce commit dans la boutique ?',
          'All checks passed. Integrate this commit into the shop?',
        ),
      ) +
      diff() +
      say(l('J’ai relu et je valide a9c280b.', 'I reviewed and approve a9c280b.'), 2980, true),
    done: () =>
      lead(
        l(
          'Livré. Le ticket conserve le diff et les tests.',
          'Delivered. The ticket keeps the diff and tests.',
        ),
      ) +
      branch(l, 'a9c280b') +
      store(l, true),
  };
  let scenes = team;
  if (kind === 'express')
    scenes = {
      brief: () =>
        say(
          l('Garde zéro et conserve null pour le reste.', 'Keep zero and preserve null otherwise.'),
          0,
          true,
        ) +
        diff(true) +
        lead(
          l(
            'L’édition est exacte. Je la teste sur le ticket.',
            'This is an exact edit. I’ll test it on the ticket.',
          ),
          2870,
        ),
      checks: () =>
        lead(l('Les contrôles du projet restent les mêmes.', 'The same project checks still apply.')) +
        shell(
          title(price + '.test.cjs', 'terminal', 'node --test'),
          line('12.5', '12.5', 1220, 'check', 'green') +
            line('0', '0', 1820, 'check', 'green') +
            line('null', 'null', 2420, 'check', 'green'),
        ) +
        wave(l('3/3 réussis · aucun appel d’implémenteur', '3/3 passed · no implementer call'), 3210),
      done: () =>
        say(l('Oui, intègre 8c7d67e.', 'Yes, integrate 8c7d67e.'), 0, true) +
        branch(l, '8c7d67e') +
        wave(
          l(
            'Ticket livré. La branche main reste intacte.',
            'Ticket delivered. The main branch is unchanged.',
          ),
          2920,
        ),
    };
  if (kind === 'questions')
    scenes = {
      ask: () =>
        agent(
          l(
            'Il me manque une règle pour les articles sans prix.',
            'I need one rule for items with a missing price.',
          ),
        ) +
        question(false) +
        wave(
          l('Agent arrêté · 0 token pendant l’attente', 'Agent stopped · 0 tokens while waiting'),
          2620,
          'clock',
        ),
      answer: () =>
        question(true) +
        answer(1960) +
        wave(l('Réponse enregistrée sur le ticket', 'Answer saved on the ticket'), 3610),
      resume: () =>
        say(reply) +
        shell(
          title(l('Poste d’origine', 'Original device'), 'monitor'),
          line(
            l('Fichiers et contrôles', 'Files and checks'),
            l('Identiques', 'Unchanged'),
            1260,
            'check',
            'green',
          ) +
            line(
              l('Budget restant', 'Remaining budget'),
              l('Suffisant', 'Sufficient'),
              1800,
              'check',
              'green',
            ),
        ) +
        agent(l('Je reprends sur le ticket de la boutique.', 'Resuming work on the shop ticket.'), 2900),
    };
  if (kind === 'cross')
    scenes = {
      lead: () =>
        say(
          l(
            'Corrige l’API, puis la boutique. Teste les deux ensemble.',
            'Fix the API, then the shop. Check them together.',
          ),
          0,
          true,
        ) +
        shell(
          title('Studio', 'layers', l('2 tickets', '2 tickets')),
          line('01    API', l('En cours', 'Running'), 1340, 'pulse') +
            line('02    ' + project, l('Attend l’API', 'Waiting for API'), 2020, 'clock'),
        ) +
        lead(
          l(
            'Tu as confirmé ce plan. L’API passe en premier.',
            'You approved this plan. The API goes first.',
          ),
          2830,
        ),
      api: () =>
        role('API', 'terminal', l('Zéro est maintenant un prix valide.', 'Zero is now a valid price.')) +
        shell(
          title('GET /items', 'link'),
          code('{ "price": null }', 1220, 'removed') + code('{ "price": 0 }', 1840, 'added'),
        ) +
        say(l('Je valide le commit API f2ad3e6.', 'I approve API commit f2ad3e6.'), 2730, true),
      contract: () =>
        lead(
          l('Le contrat publié suffit à la boutique.', 'The published contract is enough for the shop.'),
        ) +
        shell(
          title('API    →    ' + project, 'link', 'f2ad3e6'),
          code('price: 0     → ' + l('gratuit', 'free'), 1210) +
            code('price: null  → ' + l('inconnu', 'unknown'), 1740),
        ) +
        wave(l('Boutique débloquée · ticket 02', 'Shop unblocked · ticket 02'), 2900, 'branch'),
      worker: () =>
        role(project, 'terminal', l('J’ai reçu le contrat de l’API.', 'I have the API contract.')) +
        question(false) +
        answer(),
      fix: () =>
        lead(l('Je teste les deux versions ensemble.', 'I’ll check the two versions together.')) +
        checks(true) +
        role(
          project,
          'refresh',
          l(
            'Zéro est masqué. Je corrige avant livraison.',
            'Zero is hidden. I’ll fix it before delivery.',
          ),
          2970,
        ),
      done: () =>
        agent(
          l(
            'J’ai corrigé la condition et relancé le test commun.',
            'I fixed the condition and reran the joint check.',
          ),
        ) +
        shell(
          title('Studio', 'branch'),
          line('API', 'f2ad3e6', 1160, 'check', 'green') +
            line(project, 'a9c280b', 1750, 'check', 'green'),
        ) +
        say(l('Test réussi. Je valide la boutique.', 'It passed. I approve the shop.'), 2510, true) +
        wave(
          l('Les deux versions ont été vérifiées ensemble.', 'Both revisions checked together.'),
          4280,
        ),
    };
  if (kind === 'overview')
    scenes = {
      launch: () =>
        shell(
          title('~/Studio/' + l('boutique', 'shop') + '/src', 'folder'),
          `<div class="prompt-sample">❯ <span data-type="claude-relais">claude-relais</span></div>` +
            line(
              l('Projet boutique', 'Shop project'),
              l('Espace Studio', 'Studio workspace'),
              1610,
              'box',
              'green',
            ),
          0,
          'terminal-sample',
        ) + say(request, 2200, true),
      request: () =>
        say(request) +
        lead(first, 750) +
        shell(
          title(l('Ticket boutique', 'Shop ticket'), 'tickets', 'R-8C47A02B1E'),
          line(file, price + '.test.cjs', 2020, 'terminal') +
            line('node --test', l('En cours', 'Running'), 2590, 'pulse'),
          1450,
        ),
      done: () =>
        lead(
          l(
            'Les deux prix sont corrigés. Voici le résultat des tests.',
            'Both prices are fixed. Here are the test results.',
          ),
        ) +
        store(l, true) +
        say(l('Je valide ce changement.', 'I approve this change.'), 2470, true) +
        wave(l('Livraison locale · tests réussis', 'Local delivery · checks passed'), 4080),
    };
  return `<div class="work-scene" aria-hidden="true">${scenes[id]()}</div>`;
}
