import { icon } from './kit.mjs';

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
        l('Sur un poste', 'One computer'),
        `<div class="network">${post(l('Mon poste', 'My computer'))}${join}${box('SQLite', 'database', l('Tickets locaux', 'Local tickets'))}</div>`,
        list(
          [
            l('Accès', 'Access'),
            l(
              'Rien à créer. Ton profil local est prêt dès le premier lancement.',
              'Nothing to create. Your local profile is ready on first launch.',
            ),
          ],
          [
            l('Tableau de bord', 'Dashboard'),
            l(
              'Sur cet ordinateur uniquement, à `http://127.0.0.1:8788`.',
              'On this computer only, at `http://127.0.0.1:8788`.',
            ),
          ],
          [l('Mode autonome', 'Autonomous mode'), l('Oui, sur ce poste.', 'Yes, on this computer.')],
        ),
        link('#local', l('Rester sur un seul poste', 'Stay on one computer'), 'monitor'),
      ],
      [
        l('Plusieurs postes', 'Several computers'),
        `<div class="network group">${post(l('Maison', 'Home'))}${join}${box('Worker + D1', 'cloud', l('Tickets et droits', 'Tickets and roles'))}${join}${post(l('Bureau', 'Work'))}</div>`,
        list(
          [
            l('Partagé', 'Shared'),
            l(
              'Tickets, questions, réponses, résultats, coûts, comptes et droits par projet.',
              'Tickets, questions, answers, results, costs, accounts and roles per project.',
            ),
          ],
          [
            l('Sur chaque poste', 'On each computer'),
            l(
              'Code, tests, réglages du projet, sessions Claude et notes. Le code passe par ton hébergeur Git.',
              'Code, tests, project settings, Claude sessions and notes. Code goes through your Git host.',
            ),
          ],
          [
            l('Mode autonome', 'Autonomous mode'),
            l(
              'Oui, et plusieurs postes peuvent se partager une liste.',
              'Yes, and several computers can share a list.',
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
