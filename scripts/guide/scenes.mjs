import { icon, esc } from './kit.mjs';
export function tree({ l, copy }) {
  const folders = [
    [
      'Studio',
      '',
      l('Espace Studio', 'Studio workspace'),
      l('boutique · api', 'shop · api'),
      l('Compare les tickets de la boutique et de l’API.', 'Compare the shop and API tickets.'),
    ],
    [
      l('boutique', 'shop'),
      l('/boutique', '/shop'),
      l('Projet boutique', 'Project shop'),
      l('Ce dépôt uniquement', 'This repository only'),
      l('Corrige le prix nul dans src/prix.cjs.', 'Fix the zero price in src/price.cjs.'),
    ],
    [
      'src',
      l('/boutique/src', '/shop/src'),
      l('Projet boutique', 'Project shop'),
      l('Même projet, mêmes sujets', 'Same project, same topics'),
      l('Où en est la correction du prix ?', 'How is the price fix going?'),
    ],
    [
      'api',
      '/api',
      l('Projet api', 'Project api'),
      l('Ce dépôt uniquement', 'This repository only'),
      l('Quels changements attendent ma réponse ?', 'Which changes need my input?'),
    ],
  ];
  return `<section class="treeScene" data-switch>
 <div class="tree" role="group" aria-label="${l('Choisir un dossier', 'Pick a directory')}"><div class="cap">${icon('folder', 15)} ~/Code</div>
 ${folders.map(([name], i) => `<button data-index="${i}" aria-pressed="${i === 0}" class="dir depth${[0, 1, 2, 1][i]}">${icon(i === 0 ? 'layers' : i === 2 ? 'folder' : 'box', 17)}<strong>${name}</strong>${i === 0 ? '<span class="dot"></span>' : ''}</button>`).join('')}
 </div>
 <div class="stage">${folders
   .map(
     ([, path, title, summary, example], i) => `<div data-view="${i}">
 <div class="term"><div class="termPath">${icon('terminal', 16)}<span>~/Code/Studio${path}</span>${copy(l('Copier la commande', 'Copy command'))}</div>
 <div class="command"><span aria-hidden="true">❯</span><code>claude-relais</code><span class="caret" aria-hidden="true"></span></div></div>
 <div class="actor"><span class="brandMark"></span><div><strong>${title}</strong><small>${summary}</small></div></div>
 <div class="example"><span aria-hidden="true">›</span> ${example}</div>
 </div>`,
   )
   .join('')}</div>
 </section>`;
}
export function tour({ l, say, chip, link }) {
  const stages = [
    [
      l('Demande', 'Request'),
      'chat',
      l('Tu décris le résultat', 'Describe the outcome'),
      say(
        l(
          'Corrige le prix dans src/prix.cjs pour garder zéro et renvoyer null si le prix est absent. Vérifie avec les tests existants sans les modifier.',
          'Fix src/price.cjs so it preserves zero and returns null for a missing price. Run the existing tests without changing them.',
        ),
      ),
      l(
        'Tu es dans le projet boutique. Tu parles normalement à l’orchestrateur.',
        'You are in the shop project. Speak to the orchestrator in your own words.',
      ),
    ],
    [
      l('Ticket', 'Ticket'),
      'tickets',
      l('Relais délimite la correction', 'Relais scopes the change'),
      `<div class="sampleTicket">${chip('Express')}<strong>${l('Conserver un prix nul', 'Keep a zero price')}</strong><code>${l('src/prix.cjs', 'src/price.cjs')}</code><small>${l('Projet boutique · Tests en lecture seule', 'Project shop · Tests are read-only')}</small></div>`,
      l(
        'Le ticket garde le fichier et le résultat attendu. Ici, l’orchestrateur donne la correction avec le ticket. Relais l’applique dans une copie Git séparée.',
        'The ticket records the file and expected result. Here the orchestrator supplies the fix with the ticket. Relais applies it in a separate Git checkout.',
      ),
    ],
    [
      l('Tests', 'Tests'),
      'circle',
      l('La commande du projet tranche', 'The project check runs'),
      `<div class="checks"><code>node --test</code>${['0 → 0', '5 → 5', l('absent → null', 'missing → null')].map((v) => `<span>${icon('check')}${v}</span>`).join('')}</div>`,
      l(
        'Le lanceur exécute les tests. Si la correction express ne suffit pas, un implémenteur avec outils peut reprendre le même ticket avec le budget restant.',
        'Relais runs the checks. If the express patch falls short, an implementer with tools can take over the same ticket using the remaining budget.',
      ),
    ],
    [
      l('Accord', 'Approval'),
      'eye',
      l('Tu vérifies avant de répondre', 'Review before replying'),
      `<div class="diff"><small>${l('src/prix.cjs', 'src/price.cjs')}:1 · ✓ node --test → relais/${l('boutique', 'shop')}/integration</small><code>− product.price || null</code><code>+ product.price ?? null</code><span>${icon('check', 16)} ${l('Intégrer le commit', 'Integrate commit')} 8c7d67e · Yes</span></div>`,
      l(
        'Lis la modification et la destination. Pour cette ligne, passe de No à Yes avec Espace et valide. Si Relais te pose la question dans le chat, réponds « oui ».',
        'Review the change and target. For this one line, press Space to change No to Yes and accept. If Relais asks in chat, reply “yes”.',
      ),
    ],
    [
      l('Livraison', 'Delivery'),
      'branch',
      l('La modification est prête', 'The change is ready'),
      `<div class="branches"><div>${icon('branch')}<code>main</code>${chip(l('Intacte', 'Unchanged'), 'muted')}</div><div>${icon('branch')}<code>relais/${l('boutique', 'shop')}/integration</code>${chip(l('Livré', 'Delivered'), 'ok')}</div></div>`,
      l(
        'Tu retrouves la preuve et le commit dans le ticket. Tu choisis quand fusionner la branche d’intégration.',
        'The ticket retains the evidence and commit. You choose when to merge the integration branch.',
      ),
    ],
  ];
  return `<div class="tour" data-switch data-tour>
 <div class="flow" role="group" aria-label="${l('Étapes du ticket', 'Ticket stages')}">${stages.map(([label, img], i) => `<button data-index="${i}" aria-pressed="${!i}"><span>${icon(img, 22)}</span>${label}</button>`).join('')}</div>
 ${stages.map(([, , title, body, caption], i) => `<div data-view="${i}" class="slide"><small>0${i + 1} / 05</small><h2>${title}</h2><p>${caption}</p>${body}</div>`).join('')}
 <div class="player"><button data-play class="action">${icon('play')} ${l('Lire', 'Play')}</button><span class="grow"></span>
 <button data-prev class="iconBtn" aria-label="${l('Étape précédente', 'Previous step')}">${icon('left')}</button>
 <button data-next class="secondary">${l('Suite', 'Next')}${icon('right', 16)}</button></div>
 </div>
 <div class="after">${link('#chat', l('Essayer dans mon projet', 'Try it in my project'))}${link('#review', l('Comprendre les accords', 'Understand approvals'))}</div>`;
}
export function topology({ l, choices, list, link }) {
  const box = (label, img, small) =>
    `<div class="node"><span class="glyph">${icon(img, 22)}</span><strong>${label}</strong><small>${small}</small></div>`;
  const join = `<span class="wire" aria-hidden="true"><i></i></span>`;
  const post = (name) => box(name, 'monitor', l('Code et tests', 'Code and tests'));
  return choices(
    l('Mode de stockage', 'Storage mode'),
    [
      [
        l('Sur un poste', 'One machine'),
        `<div class="network">${post(l('Mon poste', 'My machine'))}${join}${box('SQLite', 'layers', l('Tickets locaux', 'Local tickets'))}</div>`,
        list(
          [
            l('Accès', 'Access'),
            l(
              'Ton profil local est prêt dès le premier lancement.',
              'Your local profile is ready on first launch.',
            ),
          ],
          [
            l('Navigateur', 'Browser'),
            l(
              'Le serveur local s’arrête avec Ctrl+C dans le terminal.',
              'Press Ctrl+C in the terminal to stop the local server.',
            ),
          ],
        ),
        link('#space', l('Lier mes dépôts', 'Link repositories')),
      ],
      [
        l('Plusieurs postes', 'Multiple machines'),
        `<div class="network group">${post(l('Maison', 'Home'))}${join}${box('Worker + D1', 'cloud', l('Tickets et droits', 'Tickets and roles'))}${join}${post(l('Bureau', 'Work'))}</div>`,
        list(
          [
            l('Partagé', 'Shared'),
            l(
              'Comptes, droits par projet, tickets, états, preuves et journal.',
              'Accounts, project roles, tickets, status, evidence and history.',
            ),
          ],
          [
            l('Sur chaque poste', 'On each machine'),
            l(
              'Clone Git, tests, recettes, sessions Claude et notes. Partage le code via ta forge.',
              'Git clone, tests, checks, Claude sessions and notes. Share code via your Git host.',
            ),
          ],
        ),
        link('#cloud', l('Déployer le service', 'Deploy the service')),
      ],
    ],
    'map',
  );
}
export function graph({ l, choices }, chat = false) {
  const metrics = chat
    ? [
        ['Tokens', '35,50', '64.50', 'chat-tokens'],
        [l('Coût API', 'API cost'), '15,14', '84.86', 'chat-cost'],
      ]
    : [
        ['Tokens', '84,76', '15.24', 'tokens'],
        [l('Coût API', 'API cost'), '64,07', '35.93', 'cost'],
        [l('Durée', 'Time'), '44,52', '55.48', 'time'],
      ];
  return choices(
    chat
      ? l('Mesure avec la conversation', 'Chat comparison')
      : l('Choisir une mesure', 'Choose a metric'),
    metrics.map(([label, gain, left, id]) => [
      label,
      `<div class="chart ${id}"><strong>−${l(gain, gain.replace(',', '.'))} %</strong>
 <p>${chat ? l('Écart médian sur 3 paires · conversation et accord inclus', 'Median difference across 3 pairs · chat and approval included') : l('Écart médian sur 9 paires · exécution seule', 'Median difference across 9 pairs · execution only')}</p>
 <div class="barLabel">${chat ? l('Claude Code seul', 'Claude Code alone') : l('Implémenteur avec outils', 'Implementer with tools')}<b>100</b></div><div class="bar"><span></span></div>
 <div class="barLabel">${chat ? 'Claude Relais' : 'Express'}<b>${esc(l(left.replace('.', ','), left))}</b></div><div class="bar express"><span></span></div>
 </div>`,
    ]),
    'metrics',
  );
}
