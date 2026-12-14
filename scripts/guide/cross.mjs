import { icon } from './kit.mjs';
import { machine } from './illustrations.mjs';

function example({ l }) {
  const steps = [
    [
      l('Une consigne', 'One brief'),
      l(
        'Après ton accord, Relais crée deux tickets sur le même sujet. L’API passe en premier.',
        'After you confirm, Relais creates two tickets on the same topic. The API goes first.',
      ),
    ],
    [
      l('Le contrat passe à la boutique', 'The shop receives the contract'),
      l(
        'La boutique reçoit deux lignes avec le contrat de l’API et sa note de livraison.',
        'The shop receives two lines with the published API contract and delivery note.',
      ),
    ],
    [
      l('Une décision à prendre', 'Your decision'),
      l(
        'L’agent sauvegarde sa branche et s’arrête. Le responsable reçoit l’alerte. Que montrer si le prix manque ?',
        'The agent saves its branch and stops. A manager gets the alert. What should the shop show for a missing price?',
      ),
    ],
    [
      l('La réponse reprend le ticket', 'The reply resumes the ticket'),
      l(
        'Le même ticket reprend dans la boutique. L’API reste au commit livré.',
        'Work resumes on the same shop ticket. The API stays at its delivered commit.',
      ),
    ],
    [
      l('Les deux versions passent le test', 'Both revisions pass together'),
      l(
        'Le test de la boutique lit une copie du commit de l’API. Il vérifie zéro et le prix absent. Tu peux examiner la livraison.',
        'The shop test reads a snapshot of the API commit. It checks zero and missing prices. You can now review delivery.',
      ),
    ],
    [
      l('Le test bloque la livraison', 'The test blocks delivery'),
      l(
        'Avec une ancienne boutique, zéro et le prix absent sont confondus. Chaque projet passe seul. Ensemble, ils échouent.',
        'An older shop treats zero like a missing price. Each project passes alone. Together, they fail.',
      ),
    ],
  ];
  const shop = l('Boutique', 'Shop'),
    free = l('Gratuit', 'Free'),
    onRequest = l('Sur demande', 'On request');
  const wire = (id, path) =>
    `<path d="${path}" class="track"/><path id="lane-${id}" class="trace" pathLength="1" d="${path}"/>`;
  const lane = (id, label, pill) =>
    `<div class="repo-label ${id}">${icon('branch', 16)} <strong>${label}</strong><small>${pill}</small></div>`;
  const play = l('Lire', 'Play');
  return `<section class="cross-demo" data-cross data-step="0" aria-label="${l('Simulation d’un chantier d’espace', 'Workspace plan simulation')}">
    <div class="x-header"><span>${icon('layers', 16)} Studio <i>/</i> ${l('Prix', 'Prices')}</span><span class="simulation">${l('Simulation', 'Simulation')}</span></div>
    <div class="x-art">
      <div class="x-lanes" aria-hidden="true">
        <svg viewBox="0 0 600 164" preserveAspectRatio="none">
          ${wire(0, 'M62 43H255')}
          ${wire(1, 'M255 43H275Q301 43 314 74L325 95Q338 121 366 121H390')}
          ${wire(2, 'M62 121H390')}
          ${wire(3, 'M390 121H460Q481 121 497 100L510 82H548')}
          ${wire(4, 'M255 43H460Q481 43 497 64L510 82H548')}
        </svg>
        ${lane('api', 'API', '01')}${lane('shop', shop, '02')}
        <span class="commit first">${icon('check', 14)}<span>a31d7e</span></span>
        <span class="commit second">${icon('check', 14)}<span>ce92b1</span></span>
        <span class="x-packet" data-cargo="0">${icon('tickets', 16)}</span>
        <span class="x-packet" data-cargo="1">${icon('branch', 16)}</span>
        <div class="x-gate"><span>${icon('circle', 26)}${icon('close', 24)}</span><b>${l('Test', 'Test')}</b></div>
      </div>
      <div class="x-fold">
        <div class="x-sample x-brief">${machine('terminal')}<span><small>~/Studio $ claude-relais</small>${l('« Distingue un prix à 0 € d’un prix absent dans l’API et la boutique. »', '“Distinguish €0 from a missing price in the API and the shop.”')}</span></div>
        <div class="x-sample x-brief" hidden>${machine('relais')}<span><small>API · a31d7e</small><span class="wire-type">price: number | null</span><br>${l('Zéro est conservé.', 'Zero is preserved.')}</span></div>
        <div class="x-sample x-hold" hidden><span class="sim-icon">${icon('point', 19)}</span><span><b>Claude Relais · ${shop}</b><small>${l('Question · Prix manquant', 'Question · Missing price')}</small></span><i>1</i></div>
        <div class="x-sample x-brief" hidden>${machine('agent')}<span><small>${shop} · 02</small>${l('Réponse reçue', 'Reply received')} · <strong data-picked>${onRequest}</strong></span></div>
        ${[false, true]
          .map(
            (fail) => `<div class="x-sample x-result" hidden>
          <div><code>0</code>${icon('right', 13)} <b ${fail ? 'data-picked' : ''}>${fail ? onRequest : free}</b> ${icon(fail ? 'close' : 'check', 17)}</div>
          <div><code>null</code>${icon('right', 13)} <b data-picked>${onRequest}</b> ${icon('check', 17)}</div>
        </div>`,
          )
          .join('')}
      </div>
    </div>
    <div class="x-copy">
      <div class="x-steps" aria-live="polite">
        ${steps.map(([title, text], i) => `<div data-cross-text="${i}" ${i ? 'hidden' : ''}><b>${title}</b><p>${text}</p></div>`).join('')}
      </div>
      <div class="x-reply" hidden><button data-cross-choice="1"><kbd>1</kbd> ${onRequest}</button><button data-cross-choice="2"><kbd>2</kbd> ${l('Un tiret', 'A dash')}</button><span>${l('Pause · 0 appel à Claude', 'Paused · 0 Claude calls')}</span></div>
      <div class="x-outcome" hidden><button data-toggle-fail>${icon('branch', 15)}<span></span></button></div>
      <div class="x-transport">
        <button data-x-play aria-label="${play}" data-tip="${play}">${icon('play', 16)}</button>
        <div class="x-progress" aria-hidden="true">${steps
          .slice(0, 5)
          .map(() => '<span><i></i></span>')
          .join('')}</div>
        <small><span data-x-count>1</span> / 5</small>
        <button data-x-prev aria-label="${l('Étape précédente', 'Previous step')}" data-tip="${l('Étape précédente', 'Previous step')}">${icon('left')}</button>
        <button data-x-next aria-label="${l('Étape suivante', 'Next step')}" data-tip="${l('Étape suivante', 'Next step')}">${icon('right')}</button>
      </div>
    </div>
  </section>`;
}

export function cross(k, page) {
  const { l, say, details, section, link, p, list, terminal } = k;
  page(
    'cross-project',
    1,
    'branch',
    l('Entre projets', 'Across projects'),
    l('Un sujet, deux dépôts', 'One topic, two repositories'),
    l(
      'Ouvre `claude-relais` à la racine de l’espace. Décris le résultat voulu et les projets concernés. Relais demande ton accord avant de partager le travail.',
      'Open `claude-relais` at the workspace root. Describe the outcome and name the projects involved. Relais asks before sharing work.',
    ),
    example(k),
    section(
      l('Que dire à Relais ?', 'What do I say?'),
      say(
        l(
          'Gère les prix à zéro dans l’API puis dans la boutique. Utilise la fiche de l’API, vérifie les deux versions ensemble et lance le chantier après mon accord.',
          'Handle zero prices in the API, then the shop. Use the API contract, check both revisions together and start the plan after I confirm.',
        ),
      ),
      p(
        l(
          'Vérifie la note commune, les fichiers de chaque projet et le plafond cumulé. Réponds **oui**. Relais suit l’ordre convenu. Les validations de livraison restent séparées.',
          'Review the shared note, each project’s files and the total cap. Reply **yes**. Relais follows that order. Delivery approvals are separate.',
        ),
      ),
    ),
    section(
      l('Quand un seul lien suffit', 'When a single link is enough'),
      list(
        [
          l('Dépendance', 'Dependency'),
          l(
            '« Attends la livraison du correctif API avant la boutique. » Précise si tu exiges plutôt une fusion, une publication de version ou un déploiement.',
            '“Wait for the API fix before starting the shop.” Specify a merge, release or deployment if you need that exact milestone.',
          ),
        ],
        [
          l('Demande', 'Request'),
          l(
            '« Pour ce ticket, demande à l’API de renvoyer le prix en centimes. » Vérifie le texte partagé. Un responsable de l’API accepte ou refuse. Accepter crée du travail à planifier, sans lancer de modèle.',
            '“For this ticket, ask the API to return prices in cents.” Review the shared text. An API manager accepts or declines. Accepting puts the work in the backlog without calling a model.',
          ),
        ],
        [
          l('Fiche d’interface', 'Interface card'),
          l(
            '« Utilise la fiche de l’API. » Seuls le contrat publié et les résumés des dépendances accessibles rejoignent le dossier du ticket.',
            '“Use the API contract.” Only the published contract and summaries of accessible dependencies enter the ticket brief.',
          ),
        ],
      ),
    ),
    details(
      l('Attendre une version déployée', 'Wait for a deployment'),
      p(
        l(
          'Par défaut, la livraison locale ou la fusion confirmée suffit. Pour une condition de déploiement, un responsable de l’API confirme le commit et la référence dans le chat. Cette attestation ne déploie rien.',
          'Local delivery or a verified merge is normally enough. For a deployment condition, an API manager confirms the commit and reference in chat. Recording the receipt runs no deployment.',
        ),
      ),
      say(
        l(
          'Atteste le déploiement du ticket API avec la référence prod-142.',
          'Attest deployment of the API ticket with reference prod-142.',
        ),
      ),
    ),
    details(
      l('Publier une fiche pour un projet consommateur', 'Publish an interface for another project'),
      p(
        l(
          'Depuis l’espace, un responsable de l’API choisit le projet destinataire. Une fiche est limitée à 1 200 caractères. Aucun droit sur les autres tickets ou sur Git n’est accordé.',
          'From the workspace, an API manager chooses the receiving project. Limit the card to 1,200 characters. Sharing grants no permissions on other tickets or Git.',
        ),
      ),
      say(
        l(
          'Publie cette fiche de l’API pour la boutique et autorise ses demandes. GET /items renvoie price en centimes. Zéro est valide. null signifie prix inconnu.',
          'Publish this API card for the shop and allow requests from it. GET /items returns price in cents. Zero is valid. null means unknown.',
        ),
      ),
      p(
        l(
          'Confirme le destinataire et le contenu. Pour arrêter le partage, demande « Retire la fiche de l’API partagée avec la boutique ». Si un des projets quitte l’espace, le partage cesse aussi. Les tickets qui demandent la fiche attendent sa republication.',
          'Confirm the recipient and contents. To stop sharing, ask “Withdraw the API card shared with the shop.” Sharing also stops if either project leaves the workspace. Tickets requiring the card wait for it to be republished.',
        ),
      ),
    ),
    details(
      l('Préparer le test d’ensemble une fois', 'Set up the joint test once'),
      p(
        l(
          'Le dernier projet doit avoir un test de non-régression qui utilise `RELAIS_PROJECTS`. Exemple dans la boutique si tu as un test `test/contract.cjs` qui lit les fichiers de l’API.',
          'The final project needs a regression command using `RELAIS_PROJECTS`. In the shop, for example, use a test such as `test/contract.cjs` that reads the API files.',
        ),
      ),
      terminal(
        'claude-relais init --regression \'npm test && if [ -n "${RELAIS_PROJECTS:-}" ]; then node test/contract.cjs "$RELAIS_PROJECTS/api"; fi\'',
      ),
      p(
        l(
          'Pendant ce test seulement, Relais fournit une copie temporaire des fichiers suivis aux commits livrés. Les fichiers sensibles reconnus, les liens symboliques, les sous-modules et les données Git sont exclus. Sous Bubblewrap, les copies sont montées en lecture seule.',
          'Only during that test, Relais provides temporary copies of tracked files at the delivered commits. Recognised sensitive files, symlinks, submodules and Git metadata are excluded. Bubblewrap mounts these copies read-only.',
        ),
      ),
      p(
        l(
          'Le poste final doit avoir accès à tous les projets et disposer des commits. Un test rouge bloque la dernière livraison. Les projets déjà livrés le restent.',
          'The final device needs access to all projects and the commits locally. A failing test blocks the final delivery. Earlier deliveries remain in place.',
        ),
      ),
    ),
    details(
      l('Qu’est-ce qui est partagé ?', 'What is shared?'),
      p(
        l(
          'Le sujet et la note commune sont visibles dans chaque projet du chantier. Chaque projet reçoit son ticket. Une demande partage le compte, le projet source et le bref descriptif confirmé. Un membre limité au projet client voit l’état du blocage sans lire le ticket privé de l’API.',
          'Every project in the plan sees the topic and design note. Each receives its own ticket. A request shares the account, source project and confirmed brief. A member limited to the client project can see the blocker’s status without reading the private API ticket.',
        ),
      ),
    ),
    `<div class="after">${link('#questions', l('Recevoir les alertes', 'Receive alerts'))}${link('#team', l('Collaborer', 'Collaborate'))}${link('#space', l('Créer un espace', 'Create a workspace'))}</div>`,
  );
}
