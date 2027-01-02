import { walk } from './walk.mjs';
export function cross(k, page) {
  const { l, say, details, section, link, p, list, terminal } = k;
  page(
    'cross-project',
    1,
    'branch',
    l('Entre projets', 'Across projects'),
    l('Un sujet, deux dépôts', 'One topic, two repositories'),
    l(
      'Ouvre `claude-relais` à la racine de l’espace. Décris le résultat voulu et les projets concernés. Relais demande ton accord avant de partager le travail. Le dernier projet doit avoir un test commun, sinon Relais refuse le plan.',
      'Open `claude-relais` at the workspace root. Describe the outcome and name the projects involved. Relais asks before sharing work. The last project needs a joint test, otherwise Relais refuses the plan.',
    ),
    walk(k, 'cross'),
    `<div class="after">${link('#shared-contract', l('Ce qui passe entre projets', 'What crosses projects'), 'people')}${link('#joint-check', l('Préparer le test commun', 'Set up the joint test'), 'branch')}</div>`,
    section(
      l('Que dire à Relais ?', 'What do I say?'),
      say(
        l(
          'Offre la livraison dès 50 € dans l’API, puis affiche-la dans la boutique. Utilise la fiche de l’API et teste les deux versions ensemble. Attends mon accord pour démarrer.',
          'Make shipping free from $50 in the API, then display it in the shop. Use the API contract and test both revisions together. Wait for my approval to start.',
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
        [
          l('Signalement', 'Report'),
          l(
            'Un agent qui voit qu’un autre projet doit changer aussi le dit à la fin. Après la livraison, Relais en fait un ticket proposé dans ce projet, ou une note sur celui qui en parle déjà, s’il n’a pas commencé. Rien ne démarre sans toi.',
            'An agent that sees that another project must change too says so at the end. After the delivery, Relais makes it a proposed ticket there, or a note on the one that already deals with it, if it has not begun. Nothing starts without you.',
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
    `<span id="joint-check" data-guide-anchor></span>`,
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
    `<span id="shared-contract" data-guide-anchor></span>`,
    details(
      l('Qu’est-ce qui est partagé ?', 'What is shared?'),
      p(
        l(
          'Le sujet et la note commune sont visibles dans chaque projet du chantier. Chaque projet reçoit son ticket. Une demande partage le compte, le projet source et le bref descriptif confirmé. Un signalement partage la phrase de l’agent, le projet source et le numéro de son ticket. Un membre limité au projet client voit l’état du blocage sans lire le ticket privé de l’API.',
          'Every project in the plan sees the topic and design note. Each receives its own ticket. A request shares the account, source project and confirmed brief. A report shares the agent’s sentence, the source project and its ticket number. A member limited to the client project can see the blocker’s status without reading the private API ticket.',
        ),
      ),
    ),
    `<div class="after">${link('#questions', l('Recevoir les alertes', 'Receive alerts'))}${link('#team', l('Collaborer', 'Collaborate'))}${link('#space', l('Créer un espace', 'Create a workspace'))}</div>`,
  );
}
