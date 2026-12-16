import { icon, esc } from './kit.mjs';

function machine(kind) {
  const shape = { database: 'layers', terminal: 'terminal', cloud: 'cloud' }[kind];
  return `<span class="machine tile-${kind}">${icon(shape, 34)}</span>`;
}

export function tree({ l, terminal }) {
  const shop = l('boutique', 'shop');
  const row = (dir, name, shape) =>
    `<div>${icon(shape, 16)}<code>${dir}</code>${icon('arrow', 15)}<span>${name}</span></div>`;
  return (
    terminal('claude-relais', l('Dans ton terminal', 'In your terminal')) +
    `<div class="directories">
 ${row('Studio/', l('Espace · boutique et api', 'Workspace · shop and api'), 'layers')}
 ${row('Studio/' + shop + '/', l('Projet boutique', 'Shop project'), 'box')}
 ${row('Studio/' + shop + '/src/', l('Même projet', 'Same project'), 'folder')}
 ${row('Studio/api/', l('Projet api', 'API project'), 'box')}</div>`
  );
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
 <p>${chat ? l('Version 0.1 · Médiane de 3 paires · conversation et accord inclus', 'Version 0.1 · Median of 3 pairs · chat and approval included') : l('Version 0.1 · Médiane de 9 paires · exécution seule', 'Version 0.1 · Median of 9 pairs · execution only')}</p>
 <div class="barLabel">${chat ? l('Claude Code seul', 'Claude Code alone') : l('Implémenteur avec outils', 'Implementer with tools')}<b>100</b></div><div class="bar"><span></span></div>
 <div class="barLabel">${chat ? 'Claude Relais' : 'Express'}<b>${esc(l(left.replace('.', ','), left))}</b></div><div class="bar express"><span></span></div>
 </div>`,
    ]),
    'metrics',
  );
}
