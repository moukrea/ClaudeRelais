import { icon, esc } from './kit.mjs';
import { machine } from './illustrations.mjs';

function launch({ l }, folder) {
  const project = (name, enabled) =>
    `<span class="destination ${enabled ? 'connected' : ''}">${icon('box', 14)}${name}</span>`;
  return `<div class="launch" aria-hidden="true">
    ${machine('relais')}
    <svg class="split" viewBox="0 0 90 60" preserveAspectRatio="none">
      <path d="M0 30H23C46 30 38 11 62 11H90" pathLength="1" class="${folder !== 3 ? 'connected' : ''}"/>
      <path d="M0 30H23C46 30 38 49 62 49H90" pathLength="1" class="${!folder || folder === 3 ? 'connected' : ''}"/>
    </svg>
    <div>${project(l('boutique', 'shop'), folder !== 3)}${project('api', !folder || folder === 3)}</div>
  </div>`;
}
export function tree(k) {
  const { l, copy } = k;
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
 <div class="tree" data-rail role="group" aria-label="${l('Choisir un dossier', 'Pick a directory')}"><div class="cap">${icon('folder', 15)} ~/Code</div>
 ${folders.map(([name], i) => `<button data-index="${i}" aria-pressed="${i === 0}" class="dir depth${[0, 1, 2, 1][i]}">${icon(i === 0 ? 'layers' : i === 2 ? 'folder' : 'box', 17)}<strong>${name}</strong>${i === 0 ? '<span class="dot"></span>' : ''}</button>`).join('')}
 </div>
 <div class="stage">${folders
   .map(
     ([, path, title, summary, example], i) => `<div data-view="${i}">
 <div class="term"><div class="termPath">${icon('terminal', 16)}<span>~/Code/Studio${path}</span>${copy(l('Copier la commande', 'Copy command'))}</div>
 <div class="start-route"><div class="command"><span aria-hidden="true">❯</span><code>claude-relais</code><span class="caret" aria-hidden="true"></span></div>
 ${launch(k, i)}</div></div>
 <div class="actor"><span class="scope-glyph">${icon(i === 0 ? 'layers' : 'box', 19)}</span><div><strong>${title}</strong><small>${summary}</small></div></div>
 <div class="example"><span aria-hidden="true">›</span> ${example}</div>
 </div>`,
   )
   .join('')}</div>
 </section>`;
}
export function topology({ l, choices, list, link }) {
  const box = (label, img, small) =>
    `<div class="node">${machine(img)}<strong>${label}</strong><small>${small}</small></div>`;
  const join = `<span class="wire" aria-hidden="true"><i>${icon('tickets', 16)}</i></span>`;
  const post = (name) => box(name, 'terminal', l('Code et tests', 'Code and tests'));
  return choices(
    l('Mode de stockage', 'Storage mode'),
    [
      [
        l('Sur un poste', 'One machine'),
        `<div class="network">${post(l('Mon poste', 'My machine'))}${join}${box('SQLite', 'database', l('Tickets locaux', 'Local tickets'))}</div>`,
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
        link('#question-device', l('Répondre depuis un autre poste', 'Answer from another device')),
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
