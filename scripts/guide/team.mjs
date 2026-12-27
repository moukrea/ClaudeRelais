import { gh } from './kit.mjs';
import { topology } from './scenes.mjs';
import { script, walk } from './walk.mjs';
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
      'Start locally. To share tickets between computers or with a team, connect the computers to one instance.',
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
          'Migration is a one-time copy. Finish work and release claims. On the source computer, use the destination administrator profile.',
        ),
      ),
      sh(
        'claude-relais store backup "$HOME/relais-local.sqlite" --profile local\nclaude-relais store migrate --profile equipe --project boutique',
        l('Sauvegarde et aperçu', 'Backup and preview'),
      ),
      p(
        l(
          'Vérifie la destination et les données à partager. Les tickets attribués passent au compte qui importe. Les images, les départs demandés, les notes de sujet et les réglages du projet, comme le nombre de places, ne sont pas copiés. Des tickets liés entre projets demandent `--all`.',
          'Check the target and the data to be shared. Assigned tickets move to the importing account. Images, requested starts, topic notes and project settings, such as the number of places, are not copied. Tickets linked across projects need `--all`.',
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
    l('Créer un service partagé', 'Set up a shared service'),
    l(
      'Une seule personne le déploie, sur son compte Cloudflare. Les autres le rejoignent sur invitation. Le code reste sur les postes et chez ton hébergeur Git.',
      'One person deploys it, on their Cloudflare account. The others join by invitation. The code stays on the computers and with your Git host.',
    ),
    link('#access', l('J’ai déjà une invitation', 'I have an invitation')),
    section(
      l('Ce qu’il te faut', 'What you need'),
      list(
        [
          l('Sur ton poste', 'On your computer'),
          l(
            'Relais, Git, Node.js 22.19 ou plus récent et npm. Rust est inutile.',
            'Relais, Git, Node.js 22.19 or later and npm. Rust is not needed.',
          ),
        ],
        [
          l('Chez Cloudflare', 'On Cloudflare'),
          l(
            'Un compte. Relais y crée un Worker, une base D1 et un Durable Object.',
            'An account. Relais creates a Worker, a D1 database and a Durable Object there.',
          ),
        ],
        [
          l('Le prix', 'The price'),
          l(
            'L’offre gratuite couvre ces trois services : fin 2026, 100 000 requêtes, 5 millions de lignes lues et 100 000 écrites par jour, 500 Mo de données. Au-delà, le service renvoie des erreurs jusqu’à minuit UTC. L’offre payante commence à 5 $ par mois. On n’a pas mesuré la taille d’équipe que l’offre gratuite supporte.',
            'The free plan covers these three services: at the end of 2026, 100,000 requests, 5 million rows read and 100,000 written a day, 500 MB of data. Past a limit, the service answers with errors until midnight UTC. The paid plan starts at $5 a month. How large a team fits in the free plan has not been measured.',
          ),
        ],
      ),
    ),
    steps(
      [
        l('Prépare le dépôt', 'Prepare the repository'),
        sh(`git clone ${gh}.git\ncd ClaudeRelais\nnpm ci --include=dev\nnpm run deploy -- --dry-run`),
        p(
          l(
            'La dernière commande vérifie le paquet. Elle ne demande aucun compte et ne crée rien.',
            'The last command checks the package. It needs no account and creates nothing.',
          ),
        ),
        details(
          l('Choisir le nom ou la région', 'Choose the name or the region'),
          p(
            l(
              'À faire avant le premier déploiement, dans le même terminal. Sans cela, Relais génère un nom et Cloudflare choisit la région.',
              'Do this before the first deployment, in the same terminal. Without it, Relais generates a name and Cloudflare picks the region.',
            ),
          ),
          sh('export RELAIS_WORKER=relais-studio\nexport RELAIS_JURISDICTION=eu'),
          docs(
            l('cloudflare.md#2-créer-une-instance-partagée', 'cloudflare.md#2-create-a-shared-instance'),
            l('Toutes les options', 'All the options'),
          ),
        ),
      ],
      [
        l('Connecte ton compte et publie', 'Sign in and publish'),
        sh('npx wrangler login\nnpx wrangler whoami'),
        note(
          l(
            'La prochaine commande crée de vraies ressources. Vérifie que `whoami` montre le bon compte Cloudflare.',
            'The next command creates real resources. Check that `whoami` shows the right Cloudflare account.',
          ),
          true,
        ),
        sh('npm run deploy'),
        p(
          l(
            'Réponds oui à ses questions : appliquer les migrations, qui créent les tables, et choisir une adresse workers.dev si ton compte est neuf.',
            'Answer yes to its questions: apply the migrations, which create the tables, and pick a workers.dev address if your account is new.',
          ),
        ),
        p(
          l(
            'Garde l’adresse HTTPS affichée et une copie privée de `wrangler.production.json`. Sans ce fichier, le prochain déploiement créerait un second service, vide.',
            'Keep the HTTPS address it shows and a private copy of `wrangler.production.json`. Without this file, the next deployment would create a second, empty service.',
          ),
        ),
      ],
      [
        l('Connecte ton poste', 'Connect your computer'),
        p(
          l(
            'Le script affiche la commande à copier. Mets-y l’adresse du service et ton identifiant en minuscules. `equipe` est le nom du service sur ce poste : ce guide l’utilise partout.',
            'The script shows the command to copy. Put in the address of the service and your username in lower case. `team` is the name of the service on this computer: this guide uses it everywhere.',
          ),
        ),
        sh(
          'claude-relais login URL --profile equipe --bootstrap --account camille < CHEMIN_DU_SECRET\nclaude-relais whoami',
          l('Première connexion seulement', 'First sign-in only'),
        ),
        p(
          l(
            'Dès que `whoami` répond `administrateur · oui`, supprime le secret. Il n’ouvre plus rien, mais chaque déploiement le renverrait.',
            'As soon as `whoami` says `admin · yes`, delete the secret. It opens nothing any more, but each deployment would send it again.',
          ),
        ),
        sh(
          'npx wrangler secret delete RELAIS_BOOTSTRAP --config wrangler.production.json\nrm CHEMIN_DU_SECRET',
        ),
      ],
      [
        l('Garde un accès de secours', 'Keep a way back in'),
        p(
          l(
            'Il n’y a qu’un compte administrateur. Relie-lui tout de suite un second poste. Un accès dure un an : invite un nouveau poste avant. Sans aucun poste relié, plus personne ne peut administrer le service. Pour passer la main, relie à ce compte un poste de la personne suivante, qui retire ensuite les tiens.',
            'There is a single administrator account. Link a second computer to it now. Access lasts a year: invite a new device before that. Without any linked device, nobody can administer the service again. To hand over, link a computer of the next person to this account, who then removes yours.',
          ),
        ),
        sh('claude-relais admin invite camille'),
        link('#access', l('Connecter le second poste', 'Connect the second computer')),
      ],
      [
        l('Déclare le projet et invite', 'Add the project and invite'),
        sh('claude-relais admin project boutique --name Boutique --space Studio'),
        p(
          l(
            'Chaque personne lie ensuite son propre clone à cet identifiant.',
            'Each person then links their own clone to that ID.',
          ),
        ),
        `<div class="after">${link('#access', l('Inviter l’équipe', 'Invite the team'), 'people')}${link('#space', l('Lier un clone', 'Link a clone'), 'layers')}${link('#storage', l('Copier mes tickets locaux', 'Copy my local tickets'))}</div>`,
      ],
    ),
    details(
      l('Mettre à jour', 'Update'),
      p(
        l(
          'Le service d’abord, les postes ensuite. Pars du dossier qui contient `wrangler.production.json`.',
          'The service first, then the computers. Start in the folder that holds `wrangler.production.json`.',
        ),
      ),
      sh(
        'npx wrangler d1 time-travel info DB --config wrangler.production.json\ngit pull --ff-only\nnpm ci --include=dev\nnpm run deploy',
        l('Le service', 'The service'),
      ),
      sh('claude-relais update --apply', l('Chaque poste', 'Each computer')),
      p(
        l(
          'La première commande affiche un repère de la base. Note-le : il permet d’y revenir.',
          'The first command shows a bookmark of the database. Write it down: it lets you go back to it.',
        ),
      ),
    ),
    details(
      l('Sauvegarder et restaurer', 'Back up and restore'),
      p(
        l(
          'Cloudflare garde l’historique de la base pendant 7 jours avec l’offre gratuite, 30 avec l’offre payante. Pour y revenir, mets les lancements en pause puis donne le repère noté.',
          'Cloudflare keeps the history of the database for 7 days on the free plan, 30 on the paid plan. To go back, pause the launches, then give the bookmark you wrote down.',
        ),
      ),
      sh(
        `claude-relais admin pause\nnpx wrangler d1 time-travel restore DB --config wrangler.production.json --bookmark=${l('REPERE', 'BOOKMARK')}\nclaude-relais admin pause\nclaude-relais admin devices\nclaude-relais admin pause --off`,
      ),
      p(
        l(
          'Toute la base revient à cet instant, pause et accès compris. Il faut donc remettre la pause, puis vérifier la liste des postes avant de la lever : un accès retiré depuis peut être revenu.',
          'The whole database returns to that moment, pause and access included. So pause again, then check the list of devices before you end the pause: access removed since then may be back.',
        ),
      ),
    ),
    details(
      l('Ce que le service reçoit', 'What the service receives'),
      list(
        [
          l('Toujours', 'Always'),
          l(
            'Titres, critères, notes, questions et réponses, plans, relectures, rapports, résumés, noms des fichiers changés, numéros de commit, coûts, noms des postes.',
            'Titles, criteria, notes, questions and answers, plans, reviews, reports, summaries, names of changed files, commit numbers, costs, device names.',
          ),
        ],
        [
          l('Jamais', 'Never'),
          l(
            'Le dépôt, le diff complet, les conversations, les commandes et réglages des projets, les chemins de tes dossiers.',
            'The repository, the full diff, the conversations, the commands and settings of the projects, the paths of your folders.',
          ),
        ],
        [
          l('À surveiller', 'Watch out'),
          l(
            'Un texte libre peut citer du code. Ne mets aucun secret dans un ticket.',
            'Free text can quote code. Never put a secret in a ticket.',
          ),
        ],
      ),
    ),
    `<div class="after">${link('https://developers.cloudflare.com/workers/platform/pricing/', l('Tarifs Workers', 'Workers pricing'), 'external')}${link('https://developers.cloudflare.com/d1/platform/pricing/', l('Tarifs D1', 'D1 pricing'), 'external')}${link('https://developers.cloudflare.com/durable-objects/platform/pricing/', l('Tarifs Durable Objects', 'Durable Objects pricing'), 'external')}${docs('cloudflare.md', l('Guide d’exploitation', 'Operations guide'))}</div>`,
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
        link('#space', l('Lier le projet sur mon poste', 'Link the project on this computer')),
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
          l(
            'En ligne de commande, ou sans bureau graphique',
            'On the command line, or without a desktop',
          ),
          sh(
            'claude-relais admin invite lea --profile equipe\nclaude-relais admin grant lea boutique member --profile equipe',
          ),
          p(
            l(
              '`invite` crée le compte s’il manque et affiche le code. Pour changer le rôle, relance `grant` avec le nouveau.',
              '`invite` creates the account if it is missing and prints the code. Change a role by running `grant` again with the new one.',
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
            'Transmets l’adresse du tableau et le code en privé. Le code est utilisable une fois pendant 5 minutes. La session dure au maximum 8 heures, puis il faut un nouveau code. Pour un usage régulier, invite plutôt un poste.',
            'Send the dashboard URL and code privately. The code works once within 5 minutes. The session lasts up to 8 hours, then it takes a new code. For regular use, invite a device instead.',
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
        [
          '`reader`',
          l(
            'Lit les tickets, leurs résultats et leurs coûts.',
            'Reads the tickets, their results and costs.',
          ),
        ],
        [
          '`member`',
          l(
            'Crée aussi des tickets pour soi, prend ceux qui lui sont attribués ou proposés à tous, et valide les siens.',
            'Also creates tickets for themselves, takes those assigned to them or offered to everyone, and approves their own.',
          ),
        ],
        [
          '`manager`',
          l(
            'Attribue, propose et lance aussi n’importe quel ticket, répond et valide pour les autres, gère les membres du projet.',
            'Also assigns, offers and launches any ticket, answers and approves for others, manages the members of the project.',
          ),
        ],
        [
          l('Administrateur', 'Administrator'),
          l(
            'Crée les comptes et les projets, invite, met tout en pause. Voit tous les projets.',
            'Creates accounts and projects, invites, pauses everything. Sees every project.',
          ),
        ],
      ),
      p(
        l(
          'Relais ne demande pas l’accord d’une seconde personne : qui a fait le travail peut le valider. Pour l’exiger, protège la branche chez ton hébergeur Git.',
          'Relais does not ask for a second person: whoever did the work can approve it. To require one, protect the branch with your Git host.',
        ),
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
          'Compte administrateur requis. Récupère d’abord les modifications en cours : elles sont sur le poste de Léa. Pour confirmer après l’aperçu, réponds **Supprime le compte lea**.',
          'Administrator required. First collect the unfinished changes: they are on Lea’s computer. To confirm after the preview, reply **Delete account lea**.',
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
          'Les tickets que Léa tenait ne se libèrent pas seuls : un responsable les arrête, les libère avec `claude-relais release ID`, puis les réattribue. Le compte administrateur est protégé. Pour un retrait temporaire, utilise `revoke` sur les projets concernés.',
          'The tickets Lea held do not free themselves: a manager stops them, frees them with `claude-relais release ID`, then reassigns them. The administrator account is protected. For temporary removal use `revoke` on each affected project.',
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
      'Tout le monde voit les mêmes tickets. Le code passe par votre dépôt Git. Les commandes de test et les conversations restent sur chaque poste.',
      'Everyone sees the same tickets. Code goes through your Git repository. Check commands and conversations stay on each computer.',
    ),
    section(
      l('Avant de commencer', 'Before you start'),
      list(
        [
          l('Un service partagé', 'A shared service'),
          l(
            'Une personne le déploie une fois sur Cloudflare.',
            'One person deploys it once on Cloudflare.',
          ),
        ],
        [
          l('Un accès par personne', 'Access for each person'),
          l(
            'Chacun se connecte avec son compte et lie son propre clone.',
            'Everyone signs in with their account and links their own clone.',
          ),
        ],
        [
          l('Un dépôt Git commun', 'A common Git repository'),
          l(
            'GitHub, GitLab ou autre. Relais n’y donne aucun droit : chacun garde les siens.',
            'GitHub, GitLab or another. Relais grants no rights there: everyone keeps their own.',
          ),
        ],
      ),
      `<div class="after">${link('#cloud', l('Déployer le service', 'Deploy the service'), 'cloud')}${link('#access', l('Inviter ou rejoindre', 'Invite or join'), 'people')}</div>`,
    ),
    walk(k, 'team'),
    steps(
      [
        l('Attribuer le travail', 'Assign the work'),
        p(
          l(
            'Un responsable du projet peut attribuer un ticket tant que personne ne l’a pris.',
            'A manager of the project can assign a ticket until someone takes it.',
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
            'Lea opens `claude-relais` in their clone. The ticket shows the owner and working device.',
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
            'Relis la modification, puis réponds « publie » : Relais ouvre la demande de fusion. Une personne la fusionne chez votre hébergeur Git. Demande ensuite à Relais de vérifier, sur le poste qui a fait le travail.',
            'Review the change, then reply “publish”: Relais opens the merge request. A person merges it with your Git host. Then ask Relais to check, on the computer that did the work.',
          ),
        ),
        say(
          l(
            'Vérifie si la correction du prix a été fusionnée et mets le ticket à jour.',
            'Check whether the price fix was merged and update the ticket.',
          ),
        ),
        details(
          l('À régler une fois dans chaque clone', 'To set up once in each clone'),
          p(
            l(
              'Pour GitHub, connecte d’abord la commande `gh`. Pour GitLab, connecte `glab` et choisis `--delivery gitlab`.',
              'For GitHub, sign in with the `gh` command first. For GitLab, sign in with `glab` and use `--delivery gitlab`.',
            ),
          ),
          sh('claude-relais init --delivery github'),
        ),
      ],
    ),
    walk(k, 'list', 'list'),
    steps(
      [
        l('Règle le projet, une fois', 'Set up the project, once'),
        p(
          l(
            'Sur un poste administrateur. Les tests valident alors les livraisons, et trois tickets avancent en même temps pour toute l’équipe.',
            'On an administrator’s computer. The checks then approve deliveries, and three tickets move at the same time for the whole team.',
          ),
        ),
        sh('claude-relais admin update-project boutique --approval checks --parallel 3'),
      ],
      [
        l('Règle chaque poste qui participe', 'Set up each computer that takes part'),
        sh(
          'claude-relais setup --dedicated --accept\nclaude-relais init --auto-start --day-budget 20 --merge push --take-offered --accept\nclaude-relais service install\nloginctl enable-linger',
          l('Dans le clone du projet', 'In the clone of the project'),
        ),
        note(
          l(
            'Le poste exécute alors ce que d’autres ont écrit, avec tes accès et sans demander d’autorisation. Réserve ce réglage à une machine dédiée et à une équipe de confiance.',
            'The computer then runs what others wrote, with your access and without asking for permission. Keep this for a dedicated computer and a team you trust.',
          ),
          true,
        ),
      ],
      [
        l('Lance la liste', 'Launch the list'),
        p(
          l(
            'Seul un responsable du projet peut proposer un ticket à tous.',
            'Only a manager of the project can offer a ticket to everyone.',
          ),
        ),
        say(script(k.lang).offer),
        say(l('Qu’est-ce qu’il y a dans la file ?', 'What is in the queue?')),
      ],
    ),
    `<div class="after">${link('#auto', l('Budget, attentes et arrêt', 'Budget, waits and stopping'), 'play')}${docs(
      l('guide.md#une-liste-pour-plusieurs-personnes', 'guide.md#one-list-for-several-people'),
      l('Toutes les règles de la liste', 'All the rules of the list'),
    )}</div>`,
    section(
      l('Qui fait quoi, et quand', 'Who does what, and when'),
      list(
        [
          l('Un ticket, un poste', 'One ticket, one computer'),
          l(
            'Le poste qui prend un ticket le garde jusqu’au bout : le code est chez lui. Une réponse donnée ailleurs lui revient.',
            'The computer that takes a ticket keeps it to the end: the code is there. An answer given elsewhere reaches it.',
          ),
        ],
        [
          l('Mêmes fichiers', 'Same files'),
          l(
            'Deux tickets qui changent les mêmes fichiers passent l’un après l’autre.',
            'Two tickets that change the same files go one after the other.',
          ),
        ],
        [
          l('Un poste muet', 'A silent computer'),
          l(
            'Après dix minutes sans nouvelles, sa place va à un autre ticket. Le sien reste à son nom jusqu’à ce qu’un responsable le libère.',
            'After ten minutes without news, its place goes to another ticket. Its own stays in its name until a manager releases it.',
          ),
        ],
        [
          l('Les alertes', 'Alerts'),
          l(
            'Chacun reçoit celles de ses tickets. Un responsable reçoit aussi les questions et les arrêts du projet, pas les livraisons.',
            'Everyone gets those of their own tickets. A manager also gets the questions and stops of the project, not the deliveries.',
          ),
        ],
      ),
    ),
    details(
      l('Passer la main ou récupérer un travail interrompu', 'Hand off or recover an interrupted job'),
      p(
        l(
          'Les changements en cours sont sur le poste qui tient le ticket. Récupère-les d’abord, par exemple dans une branche poussée. Vérifie aussi que l’agent est bien arrêté.',
          'Unfinished changes are on the computer that holds the ticket. Get them first, for example in a pushed branch. Check too that the agent has stopped.',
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
          'Le nouveau poste repart de la branche commune : il ne reçoit pas la copie du précédent, et les tests sont à refaire.',
          'The new computer starts from the common branch: it does not get the previous copy, and the checks must run again.',
        ),
        true,
      ),
    ),
    docs('guide.md', l('Dépendances, chantiers et livraison', 'Dependencies, bundles and delivery')),
  );
}
