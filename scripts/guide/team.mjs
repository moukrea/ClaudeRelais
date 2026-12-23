import { topology } from './scenes.mjs';
import { walk } from './walk.mjs';
export function team(k, page) {
  const { l, section, p, link, docs, terminal: sh, note, steps, choices, details, say, list } = k;
  page(
    'storage',
    2,
    'layers',
    l('Local ou partagé', 'Local or shared'),
    l('Où vivent tes tickets ?', 'Where do your tickets live?'),
    l(
      'Commence en local. Pour retrouver les mêmes tickets sur plusieurs ordinateurs ou avec une équipe, connecte les postes à une instance commune.',
      'Start locally. To share tickets between computers or with a team, connect the machines to one instance.',
    ),
    topology(k),
    section(
      l('Changer de profil avec le dossier', 'Switch profiles by folder'),
      p(
        l(
          'Tu utilises SQLite pour tes projets personnels et un serveur pour le travail ? Dans chaque espace déjà lié, ouvre `claude-relais` avec le bon profil une première fois.',
          'Using SQLite for personal projects and a server at work? Once in each linked workspace, open `claude-relais` with the right profile.',
        ),
      ),
      say(l('Retiens ce profil pour ce dossier.', 'Remember this profile for this folder.')),
      p(
        l(
          'Vérifie le dossier et la destination. Réponds **Je confirme ce profil**. Désormais, lance simplement `claude-relais`. Le choix reste sur ce poste et s’applique aux sous-dossiers. Un projet peut avoir son propre choix.',
          'Check the path and destination. Reply **Confirm this profile**. From now on, just run `claude-relais`. This device remembers the choice for all subfolders. A project can have its own preference.',
        ),
      ),
      list(
        ['~/Code/Studio', l('Profil équipe · tickets partagés', 'Team profile · shared tickets')],
        [
          '~/Code/Studio/api/src',
          l('Même profil, projet api uniquement', 'Same profile, api project only'),
        ],
        [
          '~/Code/Perso',
          l('Profil local · tickets sur ce poste', 'Local profile · tickets on this device'),
        ],
      ),
      details(
        l('Retirer le choix ou passer outre', 'Remove or override a preference'),
        p(
          l(
            'Demande « Oublie le profil épinglé à ce dossier ». Si le profil est déconnecté, reconnecte-le ou retire le choix à la racine concernée. Relais ne bascule pas silencieusement sur un autre serveur.',
            'Ask “Forget the pinned profile for this folder.” If you signed out, sign in again or remove the preference from that root. Relais never silently falls back to another server.',
          ),
        ),
        sh('claude-relais profile unpin', l('Retirer le choix local', 'Remove the folder preference')),
        sh(
          'claude-relais --profile local',
          l('Choisir SQLite pour cette fois', 'Choose SQLite just this time'),
        ),
      ),
    ),
    section(
      l('Vérifier le profil actif', 'Check the active profile'),
      sh('claude-relais profiles\nclaude-relais whoami\nclaude-relais where'),
      p(
        l(
          'Le profil par défaut sert aux dossiers sans préférence. Les chemins et les contrôles sont propres à chaque profil. Les sessions ouvertes gardent le leur.',
          'The default profile applies to folders without a preference. Paths and checks belong to each profile. Running sessions keep their own.',
        ),
      ),
      sh(
        'claude-relais profile use equipe',
        l('Équipe déjà connectée par défaut', 'Default to an existing team connection'),
      ),
      sh('claude-relais profile use local', l('SQLite par défaut', 'Default to SQLite')),
    ),
    details(
      l('Copier les tickets locaux vers une équipe', 'Copy local tickets to a team'),
      p(
        l(
          'Une migration est une copie ponctuelle. Termine les traitements et libère les prises. Depuis le poste source, utilise le profil administrateur de destination.',
          'Migration is a one-time copy. Finish work and release claims. On the source machine, use the destination administrator profile.',
        ),
      ),
      sh(
        'claude-relais store backup "$HOME/relais-local.sqlite" --profile local\nclaude-relais store migrate --profile equipe --project boutique',
        l('Sauvegarde et aperçu', 'Backup and preview'),
      ),
      p(
        l(
          'Vérifie la destination et les données à partager. Les tickets nominatifs sont réaffectés au compte importateur. Pour des dépendances entre projets, étudie la migration complète avant de continuer.',
          'Check the target and data to be shared. Named assignees are remapped to the importing account. For dependencies across projects, review a full migration before continuing.',
        ),
      ),
      sh(
        'claude-relais store migrate --profile equipe --project boutique --apply\nclaude-relais status --profile equipe --project boutique --all',
        l('Après vérification', 'After verification'),
      ),
      docs(
        l(
          'cloudflare.md#4-lier-les-clones-et-copier-le-magasin-local',
          'cloudflare.md#4-link-clones-and-copy-local-tickets',
        ),
        l('Limites et reprise de migration', 'Migration limits and recovery'),
      ),
    ),
    note(
      l(
        'Le présent guide est un site public. Le tableau privé s’ouvre avec `claude-relais dashboard --open`. N’envoie jamais de code de connexion dans un ticket.',
        'This guide is public. Use `claude-relais dashboard --open` to access the private dashboard. Never paste sign-in codes into tickets.',
      ),
    ),
  );

  page(
    'cloud',
    2,
    'cloud',
    l('Déployer sur Cloudflare', 'Deploy on Cloudflare'),
    l('Créer une instance partagée', 'Set up a shared instance'),
    l(
      'Une seule personne déploie le Worker, la base D1 et le tableau. Un Durable Object transmet les changements en direct. Les autres membres rejoignent le service sur invitation.',
      'One person deploys the Worker, dashboard and D1 database. A Durable Object delivers live updates. Everyone else joins by invitation.',
    ),
    link('#access', l('J’ai déjà une invitation', 'I have an invitation')),
    steps(
      [
        l('Simule depuis le dépôt ClaudeRelais', 'Preview from the ClaudeRelais repository'),
        p(
          l(
            'Pour cette étape, installe Node.js 22.19 ou plus récent et npm. Depuis le dépôt ClaudeRelais, prépare Wrangler et vérifie le paquet.',
            'Use Node.js 22.19 or later and npm for this step. From the ClaudeRelais checkout, prepare Wrangler and check the package.',
          ),
        ),
        sh('npm ci --include=dev\nnpm run deploy -- --dry-run'),
        p(
          l(
            'Ce contrôle prépare le paquet sans publier. Décide du compte Cloudflare, de la localisation et des données autorisées avant de continuer.',
            'This checks the bundle without publishing. Choose the Cloudflare account, data location and permitted content before continuing.',
          ),
        ),
        docs(
          l('cloudflare.md#2-créer-une-instance-partagée', 'cloudflare.md#2-create-a-shared-instance'),
          l('Options de déploiement et emplacement D1', 'Deployment options and D1 location'),
        ),
      ],
      [
        l('Vérifie ton compte et publie', 'Verify your account and deploy'),
        sh('npx wrangler login\nnpx wrangler whoami'),
        note(
          l(
            'La prochaine commande crée de vraies ressources Cloudflare. Vérifie le compte et les coûts. Un nom unique est généré pour ton instance.',
            'The next command creates real Cloudflare resources. Check the target account and costs. Relais generates a unique instance name.',
          ),
          true,
        ),
        sh('npm run deploy'),
        p(
          l(
            'Conserve l’URL HTTPS affichée et une copie privée de `wrangler.production.json`. Réutilise ce fichier pour les mises à jour.',
            'Keep the HTTPS URL and a private copy of `wrangler.production.json`. Reuse this file for updates.',
          ),
        ),
      ],
      [
        l('Connecte le premier poste', 'Connect the first machine'),
        p(
          l(
            'Le script affiche la commande avec le chemin du secret. Utilise celle du terminal. Remplace `URL` par l’adresse du Worker et `camille` par ton identifiant en minuscules.',
            'The script prints the command with the actual secret file path. Use the command from your terminal. Replace `URL` with the Worker address and `camille` with your lowercase username.',
          ),
        ),
        sh(
          'claude-relais login URL --profile equipe --bootstrap --account camille < CHEMIN_DU_SECRET',
          l('Modèle à adapter · première connexion seulement', 'Template · first sign-in only'),
        ),
        sh('claude-relais whoami\nclaude-relais admin devices'),
        p(
          l(
            'Tu dois voir le compte administrateur. Déclare un projet pour tes collègues, ou utilise `init` sur ton propre clone.',
            'You should see your administrator account. Define a project for teammates or use `init` in your own clone.',
          ),
        ),
        sh('claude-relais admin project boutique --name Boutique --space Studio'),
      ],
      [
        l('Garde un accès de secours', 'Keep a backup device'),
        p(
          l(
            'Invite un deuxième poste sur ce même compte. Vérifie sa connexion. Retire ensuite le secret d’amorçage du Worker et supprime uniquement le fichier de secret indiqué au déploiement.',
            'Invite a second device for this same account and verify it works. Then remove the bootstrap secret from the Worker and delete only the matching secret file shown during deployment.',
          ),
        ),
        link('#access', l('Connecter un autre poste', 'Connect another device')),
        sh(
          'npx wrangler secret delete RELAIS_BOOTSTRAP --config wrangler.production.json',
          l('Une fois les deux postes connectés', 'After both devices are connected'),
        ),
      ],
    ),
    details(
      l('Sauvegarder et mettre à jour', 'Back up and update'),
      p(
        l(
          'Avant une mise à jour, sauvegarde le fichier de configuration et note le repère Time Travel de D1 : il permet de rétablir la base telle qu’elle était. Le script ajoute la liaison `LIVE` et sa migration au déploiement. Le contrôle à blanc conserve ta configuration.',
          'Before updating, save the configuration file and note the D1 Time Travel bookmark: it can restore the database as it was. The deployment script adds the `LIVE` binding and migration. A dry run leaves the configuration intact.',
        ),
      ),
      sh('npx wrangler d1 time-travel info DB --config wrangler.production.json'),
      sh(
        'git pull --ff-only\nnpm ci --include=dev\nnpm run deploy -- --dry-run\nnpm run deploy',
        l(
          'Depuis l’installation qui possède la configuration',
          'From the installation holding the configuration',
        ),
      ),
    ),
    `<div class="after">${link('https://developers.cloudflare.com/d1/platform/pricing/', l('Tarifs D1', 'D1 pricing'), 'external')}${link('https://developers.cloudflare.com/workers/platform/pricing/', l('Tarifs Workers', 'Workers pricing'), 'external')}${link('https://developers.cloudflare.com/durable-objects/platform/pricing/', l('Tarifs Durable Objects', 'Durable Objects pricing'), 'external')}${docs('cloudflare.md', l('Guide d’exploitation', 'Operations guide'))}</div>`,
  );

  page(
    'access',
    2,
    'people',
    l('Comptes et accès', 'Accounts and access'),
    l('Rejoindre ou inviter', 'Join or invite'),
    l(
      'Une personne a un compte. Chaque poste reçoit sa propre invitation. Les droits se donnent par projet, même si plusieurs projets partagent un espace.',
      'One account per person, one invitation per device. Roles belong to projects even when several projects share a workspace.',
    ),
    choices(l('Type d’accès', 'Access type'), [
      [
        l('Je rejoins', 'Join'),
        p(
          l(
            'Obtiens en privé l’URL du Worker et un code d’invitation valable 15 minutes. Remplace `URL` et saisis le code quand le terminal le demande.',
            'Privately obtain the Worker URL and a 15-minute invitation code. Replace `URL` and enter the code when prompted.',
          ),
        ),
        sh('claude-relais login URL --profile equipe\nclaude-relais whoami\nclaude-relais projects'),
        p(
          l(
            'Après connexion, le profil est actif. Si tu ne vois aucun projet, demande un rôle. Lie ensuite ton clone local à l’identifiant affiché.',
            'The profile is now active. If no projects appear, ask for a project role. Link your local clone to the displayed ID.',
          ),
        ),
        link('#space', l('Lier le projet sur mon poste', 'Link the project on this machine')),
      ],
      [
        l('J’invite', 'Invite'),
        say(
          l(
            'Invite lea comme membre de la boutique. Crée son compte si besoin.',
            'Invite lea as a member of shop. Create the account if needed.',
          ),
        ),
        p(
          l(
            'En tant qu’administrateur, vérifie le compte, le projet et le rôle. Réponds **Je confirme pour lea**. Une page privée affiche l’adresse et le code pendant que tu les copies. Transmets-les à Léa hors du chat. Le code expire dans 15 minutes.',
            'As an administrator, check the account, project and role. Reply **Confirm for lea**. A private page shows the address and code for you to copy. Send both to Lea privately outside the chat. The code expires in 15 minutes.',
          ),
        ),
        note(
          l(
            'Un poste ajouté à un compte existant reçoit tous ses accès. Pour changer le rôle sans créer de code, demande simplement « Passe lea en lecture seule sur boutique ».',
            'A new device gets all existing permissions on that account. To change only the role, say “Make lea a reader on shop.”',
          ),
        ),
        details(
          l('Commandes facultatives', 'Optional commands'),
          sh(
            'claude-relais admin account lea\nclaude-relais admin grant lea boutique member\nclaude-relais admin invite lea',
          ),
          p(
            l(
              'Pour une personne déjà inscrite, saute la première commande. Pour changer le rôle, relance `grant` avec le nouveau rôle.',
              'For an existing account, skip the first command. Change a role by running `grant` again with the new role.',
            ),
          ),
        ),
      ],
      [
        l('Web uniquement', 'Browser only'),
        say(
          l(
            'Prépare un accès au tableau de bord pour sam, en lecture seule sur boutique, sans inviter de poste.',
            'Give sam browser-only access as a reader on shop. No device invitation.',
          ),
        ),
        p(
          l(
            'Comme administrateur, vérifie les accès puis réponds **Je confirme pour sam**. Le tableau montre tous les projets du compte. Sam peut l’ouvrir sans installer la CLI.',
            'As the administrator, check the permissions and reply **Confirm for sam**. The dashboard shows all projects on the account. Sam can open it without installing the CLI.',
          ),
        ),
        details(
          l('Commandes facultatives', 'Optional commands'),
          sh(
            'claude-relais admin account sam\nclaude-relais admin grant sam boutique reader\nclaude-relais admin web-code sam',
          ),
        ),
        p(
          l(
            'Transmets l’adresse du tableau et le code en privé. Le code est utilisable une fois pendant 5 minutes. La session dure au maximum 8 heures. Génère ensuite un nouveau code.',
            'Send the dashboard URL and code privately. The code works once within 5 minutes. The session lasts up to 8 hours. Issue a new code afterwards.',
          ),
        ),
      ],
      [
        l('Second poste', 'Second device'),
        say(
          l(
            'Prépare une invitation pour mon deuxième poste, avec mon compte actuel.',
            'Prepare an invitation for my second device under my own account.',
          ),
        ),
        details(
          l('Commande facultative sur le premier poste', 'Optional first-device command'),
          sh(
            'claude-relais admin invite camille',
            l('Premier poste · ton propre identifiant', 'First device · your own username'),
          ),
        ),
        sh(
          'claude-relais login URL --profile equipe\nclaude-relais whoami',
          l('Second poste · remplace URL', 'Second device · replace URL'),
        ),
        p(
          l(
            'Utilise une nouvelle invitation pour chaque machine. Ne copie jamais le jeton du premier poste. Recrée les liaisons et les contrôles locaux.',
            'Use a fresh invitation for each device. Never copy a token between devices. Set up local links and checks on each one.',
          ),
        ),
      ],
    ]),
    section(
      l('Quel rôle donner ?', 'Which role?'),
      list(
        ['`reader`', l('Consulte les tickets et leurs preuves.', 'Reads tickets and evidence.')],
        [
          '`member`',
          l('Peut aussi créer et traiter ses tickets.', 'Can also create and work on tickets.'),
        ],
        [
          '`manager`',
          l(
            'Peut aussi affecter les tickets et gérer les membres du projet.',
            'Can also assign tickets and manage project membership.',
          ),
        ],
        [
          l('Administrateur', 'Administrator'),
          l(
            'Crée les comptes et projets. Voit tous les projets du magasin.',
            'Creates accounts and projects. Sees every project in the store.',
          ),
        ],
      ),
      sh(
        'claude-relais admin members boutique',
        l('Responsable du projet ou administrateur', 'Project manager or administrator'),
      ),
    ),
    details(
      l('Retirer un projet ou un poste', 'Revoke one project or device'),
      say(
        l(
          'Retire à lea l’accès à boutique. Conserve ses autres projets.',
          'Revoke access to shop for lea. Keep the other projects.',
        ),
      ),
      say(
        l(
          'Montre-moi les postes de lea. Je veux révoquer son ancien portable.',
          'Show me the devices for lea. I want to revoke the old laptop.',
        ),
      ),
      p(
        l(
          'Vérifie la cible puis réponds **Je confirme pour lea**. Les commandes équivalentes restent disponibles.',
          'Check the target and reply **Confirm for lea**. The equivalent commands are available too.',
        ),
      ),
      sh('claude-relais admin revoke lea boutique', l('Uniquement le projet', 'One project only')),
      sh(
        'claude-relais admin devices\nclaude-relais admin revoke-device IDENTIFIANT',
        l('Uniquement le poste sélectionné', 'One device only'),
      ),
    ),
    details(
      l('Supprimer un compte de l’équipe', 'Remove a team account'),
      say(
        l(
          'Prépare le retrait définitif de lea et montre-moi les conséquences.',
          'Prepare to remove lea permanently. Show me what this affects.',
        ),
      ),
      p(
        l(
          'Compte administrateur requis. Vérifie les postes, projets et tickets de Léa. Transfère les modifications en cours. Pour confirmer après l’aperçu, réponds **Supprime le compte lea**.',
          'Administrator required. Check Lea’s devices, projects and tickets. Transfer unfinished changes. To confirm after the preview, reply **Delete account lea**.',
        ),
      ),
      sh(
        'claude-relais admin accounts\nclaude-relais admin remove-account lea',
        l('Aperçu sans modification', 'Read-only preview'),
      ),
      note(
        l(
          'Une fois confirmé, le retrait révoque tous les rôles, invitations et sessions du compte. Son identifiant reste réservé pour conserver l’historique. Les fichiers déjà présents sur ses machines restent sur place.',
          'After confirmation, all roles, invitations and sessions for this account are revoked. Its ID stays reserved for history. Files already on its devices remain there.',
        ),
        true,
      ),
      sh(
        'claude-relais admin remove-account lea --apply\nclaude-relais admin log',
        l('Retrait définitif de ce compte', 'Permanently remove this account'),
      ),
      p(
        l(
          'Réaffecte les tickets ouverts. Le compte administrateur est protégé. Pour un retrait temporaire, utilise `revoke` sur les projets concernés.',
          'Reassign open tickets. The administrator account is protected. For temporary removal use `revoke` on each affected project.',
        ),
      ),
    ),
  );

  page(
    'team',
    2,
    'branch',
    l('Collaborer', 'Collaborate'),
    l('À plusieurs sur un projet', 'Work together on one project'),
    l(
      'Les postes se coordonnent par le ticket partagé. Git transporte les modifications. Les recettes et les conversations restent propres à chaque poste.',
      'Devices coordinate through the shared ticket. Git carries code changes. Checks and conversations remain local to each device.',
    ),
    walk(k, 'team'),
    steps(
      [
        l('Attribuer le travail', 'Assign the work'),
        p(
          l(
            'Dans le projet, un responsable peut attribuer un ticket avant sa prise.',
            'In the project, a manager can assign a ticket before it is claimed.',
          ),
        ),
        say(
          l(
            'Prépare un ticket pour que src/prix.cjs conserve un prix de zéro. Attribue-le à Léa, son compte est lea.',
            'Prepare a ticket for keeping zero prices in src/price.cjs. Assign it to Lea, account lea.',
          ),
        ),
      ],
      [
        l('Sur le poste de Léa', 'On Lea’s device'),
        p(
          l(
            'Léa ouvre `claude-relais` dans son clone. Le ticket indique qui travaille dessus et sur quel poste.',
            'Lea opens `claude-relais` in her clone. The ticket shows the owner and working device.',
          ),
        ),
        say(
          l(
            'Retrouve le ticket qui m’est attribué sur les prix à zéro. Lance-le et montre-moi le résultat après les tests.',
            'Find the ticket assigned to me about zero prices. Start it and show me the result after the checks.',
          ),
        ),
      ],
      [
        l('Préparer la suite', 'Prepare the next change'),
        say(
          l(
            'Prépare un ticket pour afficher 0 € sur les produits gratuits. Fais-le dépendre de la correction du prix de Léa.',
            'Prepare a ticket to show €0 for free items. Make it depend on Lea’s price fix.',
          ),
        ),
        p(
          l(
            'Le ticket attend la livraison du premier. Pour une demande qui traverse plusieurs dépôts, ouvre la conversation depuis leur espace.',
            'The ticket waits for the first delivery. For work across repositories, start the conversation in their workspace.',
          ),
        ),
        link('#cross-project', l('Relier deux projets', 'Connect two projects'), 'branch'),
      ],
      [
        l('Partager le code', 'Share the code'),
        p(
          l(
            'Une fois la forge configurée, examine la modification et réponds « publie » pour ouvrir la demande de fusion. Une personne la fusionne sur la forge. Sur le poste détenteur, demande ensuite à Relais de vérifier son état.',
            'With a Git host configured, review the change and reply “publish” to open the request. A person merges it on the Git host. Then ask Relais to check it on the working device.',
          ),
        ),
        say(
          l(
            'Vérifie si la correction du prix a été fusionnée et mets le ticket à jour.',
            'Check whether the price fix was merged and update the ticket.',
          ),
        ),
      ],
    ),
    details(
      l('Avancer sans personne au clavier', 'Go on with nobody at the keyboard'),
      p(
        l(
          'Les tickets dont tu demandes le départ partent chacun à leur tour, selon leur priorité et ce qu’ils attendent. Deux tickets qui changent les mêmes fichiers passent l’un après l’autre.',
          'The tickets you launch start in turn, by priority and by what they wait for. Two tickets that change the same files go one after the other.',
        ),
      ),
      say(
        l(
          'Propose ces trois tickets à tous et lance-les.',
          'Offer these three tickets to everyone and launch them.',
        ),
      ),
      p(
        l(
          'Le premier poste libre prend un ticket proposé et y met son nom. Règle une fois chaque clone qui participe : `--take-offered` y exécute, avec tes accès, ce que d’autres ont écrit.',
          'The first free device takes an offered ticket and puts its name on it. Set up each clone that takes part once: `--take-offered` runs what others wrote there, with your own access.',
        ),
      ),
      sh(
        'claude-relais init --auto-start --day-budget 20 --merge push --take-offered --accept\nclaude-relais service install',
      ),
      say(l('Qu’est-ce qu’il y a dans la file ?', 'What is in the queue?')),
      docs(
        l('guide.md#une-liste-pour-plusieurs-personnes', 'guide.md#one-list-for-several-people'),
        l('Une liste pour plusieurs personnes', 'One list for several people'),
      ),
    ),
    details(
      l('Configurer la forge une fois par clone', 'Set up the Git host once per clone'),
      p(
        l(
          'Pour GitHub, connecte la CLI `gh` et configure chaque clone avant le travail. Avec GitLab, utilise `glab` et `--delivery gitlab`.',
          'For GitHub, sign in with `gh` and configure each clone before working. For GitLab, use `glab` and `--delivery gitlab`.',
        ),
      ),
      sh('claude-relais init --delivery github'),
    ),
    details(
      l('Passer la main ou récupérer un travail interrompu', 'Hand off or recover an interrupted job'),
      p(
        l(
          'Vérifie que le processus est arrêté sur le poste détenteur. S’il a été interrompu, demande à Relais de récupérer le travail. Préserve les changements Git avant toute réaffectation.',
          'Check that the process has stopped on the working device. If it crashed, ask Relais to recover the work. Save Git changes before reassignment.',
        ),
      ),
      say(
        l(
          'Mets en pause le travail sur les prix et montre-moi les changements à préserver.',
          'Pause work on prices and show me the changes to save.',
        ),
      ),
      say(
        l(
          'Les changements ont été transférés. Libère la prise et réaffecte le ticket à Sam.',
          'The changes have been transferred. Release the claim and reassign the ticket to Sam.',
        ),
      ),
      note(
        l(
          'La libération invalide les preuves. Un nouveau poste ne reçoit jamais automatiquement le worktree précédent.',
          'Releasing a claim invalidates previous evidence. The new device does not automatically receive the old worktree.',
        ),
        true,
      ),
    ),
    docs('guide.md', l('Dépendances, chantiers et livraison', 'Dependencies, bundles and delivery')),
  );
}
