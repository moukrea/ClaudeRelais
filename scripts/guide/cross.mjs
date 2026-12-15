import { reel } from './film.mjs';

function example(k) {
  const { l } = k;
  return reel(
    k,
    'cross',
    l('Espace Studio', 'Studio workspace'),
    l('2 projets · 1 sujet', '2 projects · 1 topic'),
    [
      [
        'lead',
        'relais',
        'layers',
        l('Orchestrateur', 'Orchestrator'),
        null,
        l(
          'Léa confirme le plan commun. Relais crée deux tickets et lie leur livraison.',
          'Lea confirms the shared plan. Relais creates two tickets and links their deliveries.',
        ),
        l('**01** API   →   **02** Boutique', '**01** API   →   **02** Shop'),
      ],
      [
        'api',
        'agent',
        'terminal',
        'API',
        null,
        l(
          'L’implémenteur corrige la réponse API. Léa valide la livraison après les tests.',
          'The implementer fixes the API response. Lea approves delivery after the tests.',
        ),
        l('`price: 0`  ·  **livré**   `f2ad3e6`', '`price: 0`  ·  **delivered**   `f2ad3e6`'),
      ],
      [
        'contract',
        'inbox',
        'link',
        l('Contrat', 'Contract'),
        null,
        l(
          'La boutique reçoit le contrat et une note de livraison. L’historique API reste dans son projet.',
          'The shop receives the contract and a delivery note. The API history stays in its project.',
        ),
        l('`0`  →  gratuit   ·   `null`  →  inconnu', '`0`  →  free   ·   `null`  →  unknown'),
      ],
      [
        'worker',
        'agent',
        'point',
        l('Boutique', 'Shop'),
        null,
        l(
          'Le second agent demande comment afficher un prix absent. La réponse de Léa réveille ce ticket.',
          'The second agent asks how to show a missing price. Lea’s answer wakes this ticket.',
        ),
        l('**Léa**  →  « Sur demande »', '**Lea**  →  “On request”'),
      ],
      [
        'fix',
        'checks',
        'refresh',
        l('Test commun', 'Joint test'),
        null,
        l(
          'Le test commun détecte que zéro reste masqué. La livraison de la boutique est bloquée.',
          'The joint test finds that zero is still hidden. Delivery of the shop is blocked.',
        ),
        l('`0` → `—`  ·  **retour à l’implémenteur**', '`0` → `—`  ·  **back to the implementer**'),
      ],
      [
        'done',
        'delivery',
        'branch',
        l('Livraison', 'Delivery'),
        null,
        l(
          'Après correction, le test réussit sur les deux versions. Léa valide la boutique.',
          'The fix passes the checks across both revisions. Lea approves the shop.',
        ),
        l(
          'API `f2ad3e6`  +  boutique `a9c280b`   ·   **test réussi**',
          'API `f2ad3e6`  +  shop `a9c280b`   ·   **passed**',
        ),
      ],
    ],
  );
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
