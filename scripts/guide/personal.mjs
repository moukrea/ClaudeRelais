import { gh } from './kit.mjs';
import { auto } from './auto.mjs';
import { cross } from './cross.mjs';
import { local } from './local.mjs';
import { questions } from './questions.mjs';
import { savings } from './savings.mjs';
import { tree } from './scenes.mjs';
import { usageSummary } from './usages.mjs';
import { compare, script, walk } from './walk.mjs';
export function personal(k, page) {
  const { l, section, p, link, docs, terminal: sh, note, steps, choices, cards, details, say, list } = k;
  page(
    'start',
    0,
    'book',
    l('Premiers pas', 'Start here'),
    l('Qu’ajoute Relais à Claude Code ?', 'What does Relais add to Claude Code?'),
    l(
      'Lance `claude-relais` à la place de `claude` : c’est le même chat. Chaque changement que tu demandes devient un ticket. Il est fait dans une copie du projet, testé, puis livré avec ton accord.',
      'Run `claude-relais` instead of `claude`: it is the same chat. Each change you ask for becomes a ticket. It is made in a copy of the project, tested, then delivered with your approval.',
    ),
    walk(k, 'fix'),
    `<div class="after">${link('#install', l('Installer Relais', 'Install Relais'), 'download')}${link('#demo', l('Voir les autres parcours', 'See the other walkthroughs'), 'play')}${link('#savings', l('Voir les économies', 'See the savings'), 'chart')}</div>`,
    section(
      l('À quoi ça sert ?', 'What does it help with?'),
      list(
        [
          l('Petit correctif', 'Small fix'),
          l(
            'Le terminal montre la ligne avant et après. Choisis **Yes** et c’est livré.',
            'The terminal shows the line before and after. Choose **Yes** and it is delivered.',
          ),
        ],
        [
          l('Tickets liés', 'Related tickets'),
          l(
            'Une seule conversation les enchaîne et garde ce qu’elle a déjà lu. Chaque changement est testé et livré à part.',
            'One conversation does them in a row and keeps what it has already read. Each change is tested and delivered on its own.',
          ),
        ],
        [
          l('Travail de fond', 'Background work'),
          l(
            'Un agent séparé s’en charge pendant que tu continues. S’il manque un choix, il te pose la question et attend.',
            'A separate agent does it while you go on. If a choice is missing, it asks you and waits.',
          ),
        ],
        [
          l('Liste sans toi', 'A list without you'),
          l(
            'Lance tes tickets et pars. Une fois le projet réglé pour ça, ils avancent dans l’ordre, avec un budget par jour.',
            'Launch your tickets and leave. Once the project is set up for it, they go on in order, with a daily budget.',
          ),
        ],
        [
          l('À plusieurs', 'Several people'),
          l(
            'Chacun travaille sur son ordinateur, avec ses accès. Les tickets, les réponses et les résultats sont partagés. Le code passe par Git.',
            'Everyone works on their own computer, with their own access. Tickets, answers and results are shared. Code goes through Git.',
          ),
        ],
      ),
      link(
        '#checkout',
        l('Voir comment protéger un brouillon Git', 'See how to protect a Git draft'),
        'branch',
      ),
    ),
    section(
      l('Est-ce que ça coûte moins cher ?', 'Does it cost less?'),
      p(usageSummary(k)),
      link('#savings', l('Voir chaque situation', 'See each situation'), 'chart'),
    ),
    section(
      l('Tu commences par où ?', 'Where do I start?'),
      cards(
        [
          'install',
          'download',
          l('Installer Relais', 'Install Relais'),
          l('Linux · Premier lancement', 'Linux · First launch'),
        ],
        [
          'space',
          'layers',
          l('Lier mes projets', 'Link my projects'),
          l('Un dépôt ou un espace', 'One repository or a workspace'),
        ],
        [
          'local',
          'monitor',
          l('Rester sur un poste', 'Stay on one computer'),
          l('Sans compte ni serveur', 'No account, no server'),
        ],
        [
          'cloud',
          'cloud',
          l('Partager les tickets', 'Share the tickets'),
          l('Déployer sur Cloudflare', 'Deploy on Cloudflare'),
        ],
        [
          'access',
          'people',
          l('Rejoindre une équipe', 'Join a team'),
          l('Accepter une invitation', 'Accept an invitation'),
        ],
        [
          'auto',
          'play',
          l('Laisser avancer une liste', 'Let a list go on'),
          l('Le mode autonome', 'The autonomous mode'),
        ],
      ),
    ),
    section(l('Une commande, quel que soit le dossier', 'One command in every folder'), tree(k)),
    `<span id="native-tools" data-guide-anchor></span>`,
    section(
      l('Ce que Claude Code fait déjà', 'What Claude Code already does'),
      p(
        l(
          'Claude Code sait déléguer à des sous-agents, reprendre une session et travailler sur des copies Git séparées. Relais garde tout cela : il ouvre de vraies sessions Claude Code, avec leurs outils, ton modèle et ton effort.',
          'Claude Code can delegate to subagents, resume a session and work in separate Git checkouts. Relais keeps all of that: it opens real Claude Code sessions, with their tools, your model and your effort.',
        ),
      ),
      p(
        l(
          'Relais ajoute le ticket. La demande, tes réponses, les tests et ton accord y restent, même quand le chat se ferme. Ton poste gère les tests, le commit, l’ordre des tickets et les alertes sans appeler de modèle.',
          'Relais adds the ticket. The request, your answers, the tests and your approval stay on it, even when the chat closes. Your computer handles the tests, the commit, the order of the tickets and the alerts without calling a model.',
        ),
      ),
      link(
        'https://code.claude.com/docs/en/agent-teams',
        l('Équipes natives Claude Code', 'Native Claude Code teams'),
        'external',
      ),
    ),
  );
  page(
    'checkout',
    -2,
    'branch',
    l('Brouillon local', 'Local draft'),
    l('Tester sans toucher au brouillon', 'Test without touching a draft'),
    l(
      'Léa travaille sur l’accueil quand on lui signale un bug dans le panier. Son brouillon casse un test. Avec `claude-relais`, elle peut demander le correctif dans le même chat et le tester à part.',
      'Léa is working on the home page when a cart bug comes in. Her draft breaks a test. With `claude-relais`, she can ask for the fix in the same chat and have it tested separately.',
    ),
    compare(k),
    `<div class="after">${link('#start', l('Voir le parcours complet', 'See the whole walkthrough'), 'play')}${link('#install', l('Installer Relais', 'Install Relais'), 'download')}</div>`,
    section(
      l('Pourquoi le résultat change ?', 'Why do the results differ?'),
      p(
        l(
          'Claude Code sait aussi utiliser des worktrees et des sous-agents. Ici, on compare une correction sur place à un ticket Relais. Le code est identique. Le test de l’accueil échoue uniquement dans le dossier où Léa a laissé le titre vide.',
          'Claude Code also supports worktrees and subagents. This example compares an in-place edit to a Relais ticket. The patch is identical. The home page test fails only in the checkout where Léa left the title blank.',
        ),
      ),
      list(
        [
          l('Dans le dossier', 'In the folder'),
          l(
            'Pour retrouver une suite verte, il reste à séparer les deux changements et à retester le panier. Tu peux demander ce travail à Claude.',
            'To get a clean test run, the two changes still need to be separated and the cart retested. You can ask Claude to do this.',
          ),
        ],
        [
          l('Avec le ticket', 'With a ticket'),
          l(
            'Relais fait cette séparation dès le départ. La réponse sur les remises, les tests et le commit restent ensemble, même si tu changes de conversation.',
            'Relais separates the work at the start. Your coupon decision, tests and commit stay together even when you move to another conversation.',
          ),
        ],
        [
          l('Coût en tokens', 'Token use'),
          l(
            'La conversation fait le travail avec ce qu’elle a déjà lu. Un agent séparé part du ticket seul et peut coûter plus cher sur une petite tâche.',
            'The conversation does the work with what it has already read. A separate agent starts from the ticket alone and can cost more on a small task.',
          ),
        ],
      ),
      link('#savings', l('Voir les mesures', 'See measurements'), 'chart'),
      link(
        'https://code.claude.com/docs/en/common-workflows',
        l('Fonctions natives de Claude Code', 'Built-in Claude Code workflows'),
        'external',
      ),
    ),
  );

  page(
    'install',
    0,
    'download',
    l('Installation', 'Installation'),
    l('Installer sur Linux', 'Install on Linux'),
    l(
      'Installe Claude Code et connecte-toi. Installe ensuite Relais une seule fois sur ce poste.',
      'Install Claude Code and sign in. Then install Relais once on this computer.',
    ),
    steps(
      [
        l('Vérifie les prérequis', 'Check what you need'),
        p(
          l(
            'Il faut Linux x86_64, Git, curl et Claude Code. Bubblewrap isole les tests de chaque ticket. tmux sert aux agents en arrière-plan et aux relectures, sauf si tu utilises Jaunt.',
            'You need Linux x86_64, Git, curl and Claude Code. Bubblewrap isolates the tests of each ticket. tmux is for background agents and reviews, unless you use Jaunt.',
          ),
        ),
        sh('git --version\nclaude --version\nbwrap --version\ntmux -V'),
        p(l('S’il manque Bubblewrap ou tmux :', 'If Bubblewrap or tmux is missing:')),
        sh('sudo apt install bubblewrap tmux', 'Debian, Ubuntu'),
        sh('sudo dnf install bubblewrap tmux', 'Fedora'),
      ],
      [
        l('Installe le programme', 'Install the program'),
        sh(
          `curl -fsSL ${gh}/releases/latest/download/install.sh | bash\nexport PATH="$HOME/.local/bin:$PATH"\nclaude-relais doctor`,
        ),
        p(
          l(
            '`doctor` doit afficher `compatible · oui` et `isolation · oui`. La ligne `export` ne vaut que pour ce terminal. Si la commande est introuvable la fois suivante, ajoute cette ligne à ton `~/.bashrc` ou `~/.zshrc`.',
            '`doctor` must show `compatible · yes` and `sandbox · yes`. The `export` line is for this terminal only. If the command is not found next time, add that line to your `~/.bashrc` or `~/.zshrc`.',
          ),
        ),
        note(
          l(
            'Claude Code continue de demander ses autorisations. Le mode dédié, activé avec `claude-relais setup --dedicated`, les accorde toutes dans les sessions Relais. Réserve-le à un poste isolé de confiance.',
            'Claude Code keeps asking for permissions. Dedicated mode, enabled with `claude-relais setup --dedicated`, grants them all in Relais sessions. Reserve it for an isolated, trusted computer.',
          ),
          true,
        ),
      ],
      [
        l('Ouvre ton projet', 'Open your project'),
        p(
          l(
            'Place-toi dans ton dépôt Git, qui doit avoir au moins un commit. Pour plusieurs dépôts, pars du dossier qui les contient.',
            'Go to your Git repository, which needs at least one commit. For several repositories, start in the folder that holds them.',
          ),
        ),
        sh('claude-relais'),
        say(
          l(
            'Configure ce dossier. Propose les contrôles à lancer et limite chaque ticket à 2 $.',
            'Set up this folder. Suggest the checks to run and limit each ticket to $2.',
          ),
        ),
        p(
          l(
            'Vérifie le dossier, la branche, les tests et le budget. Réponds **Je confirme ce dossier** dans les cinq minutes, puis demande :',
            'Check the folder, branch, tests and budget. Reply **Confirm this folder** within five minutes, then ask:',
          ),
        ),
        say(
          l('Vérifie le projet avant toute modification.', 'Verify the project before making changes.'),
        ),
        p(
          l(
            'Si les tests passent, décris ton premier changement. Les prochaines fois, `claude-relais` ouvre directement le chat du dossier.',
            'If the tests pass, describe your first change. Next time, `claude-relais` opens the chat of the folder directly.',
          ),
        ),
        link('#chat', l('Que demander au quotidien ?', 'What to ask day to day?'), 'chat'),
        link('#space', l('Régler un ou plusieurs projets', 'Set up one or more projects'), 'layers'),
      ],
    ),
    details(
      l('Si quelque chose bloque', 'If something gets stuck'),
      list(
        [
          l('Commande introuvable', 'Command not found'),
          l('Ajoute `~/.local/bin` à ton `PATH`.', 'Add `~/.local/bin` to your `PATH`.'),
        ],
        [
          l('`isolation · non`', '`sandbox · no`'),
          l(
            'Installe Bubblewrap. S’il est déjà là, ton système bloque peut-être les espaces de noms utilisateur dont il a besoin.',
            'Install Bubblewrap. If it is already there, your system may block the user namespaces it needs.',
          ),
        ],
        [
          l('Un test ne trouve pas un programme', 'A test cannot find a program'),
          l(
            'Les tests tournent sans réseau dans une copie propre. Ils ne voient pas ce qui est installé dans ton dossier personnel, sauf Node et npm. Pour les paquets du projet, ajoute `claude-relais init --deps node_modules`.',
            'Tests run without network in a clean copy. They do not see what is installed in your home folder, except Node and npm. For the packages of the project, add `claude-relais init --deps node_modules`.',
          ),
        ],
        [
          l('Une commande mal tapée', 'A mistyped command'),
          l(
            'Relais envoie tout mot inconnu à Claude, comme un message. Ferme cette conversation avec `/exit`.',
            'Relais sends any unknown word to Claude, as a message. Close that conversation with `/exit`.',
          ),
        ],
      ),
      link('#help', l('Dépannage', 'Troubleshooting'), 'help'),
    ),
    details(
      l('Que télécharge le programme ?', 'What does the installer download?'),
      p(
        l(
          'Le script récupère la version Linux x86_64 sur GitHub, vérifie sa somme SHA-256 et installe `claude-relais` pour ton compte. Il ajoute `claude-relais-app`, le tableau de bord dans sa propre fenêtre. Node.js ne sert que si ton projet l’utilise, ou pour déployer le service partagé.',
          'The script fetches the Linux x86_64 release from GitHub, checks its SHA-256 checksum and installs `claude-relais` for your account. It adds `claude-relais-app`, the dashboard in its own window. You need Node.js only if your project uses it, or to deploy the shared service.',
        ),
      ),
      link(gh + '/releases/latest', l('Télécharger le binaire', 'Download the binary'), 'download'),
      docs('development.md', l('Compiler depuis les sources', 'Build from source')),
    ),

    details(
      l(
        'Mettre à jour, désinstaller ou restaurer les permissions',
        'Update, uninstall or restore permissions',
      ),
      p(
        l(
          'Termine les travaux en cours, puis relance la commande d’installation. Elle garde ton choix de permissions.',
          'Finish active jobs, then run the install command again. It keeps your permission choice.',
        ),
      ),
      sh(`curl -fsSL ${gh}/releases/latest/download/install.sh | bash`),
      p(
        l(
          '`claude-relais update` compare ta version avec la dernière publiée, et `claude-relais update --apply` lance cette même commande. La fenêtre `claude-relais-app` vérifie toutes les heures et propose la mise à jour dans sa barre.',
          '`claude-relais update` compares your build with the newest release, and `claude-relais update --apply` runs that same command. The `claude-relais-app` window checks every hour and offers the update in its top bar.',
        ),
      ),
      p(
        l(
          'Ajoute `-s -- --uninstall` après `bash` pour retirer le lien de commande en conservant les données. `claude-relais setup --standard` rétablit les permissions normales pour les futures sessions.',
          'Add `-s -- --uninstall` after `bash` to remove the command link and keep data. `claude-relais setup --standard` restores normal permissions for future sessions.',
        ),
      ),
    ),
    link(
      'https://code.claude.com/docs/en/setup',
      l('Installer Claude Code', 'Install Claude Code'),
      'external',
    ),
  );
  page(
    'space',
    0,
    'layers',
    l('Espaces et projets', 'Spaces and projects'),
    l('Créer un espace', 'Create a workspace'),
    l(
      'Un espace regroupe tes dépôts. Un projet relie un dépôt Git à ses tickets et à une commande de vérification locale.',
      'A workspace groups repositories. Each project connects a Git repository, its tickets and a local check command.',
    ),
    choices(l('Point de départ', 'Starting point'), [
      [
        l('Plusieurs dépôts', 'Several repositories'),
        p(
          l(
            'Place-toi dans le dossier parent, hors Git. Ici, `Studio` contient les dépôts `boutique` et `api` sur leurs branches de départ.',
            'Start in the parent directory outside Git. Here `Studio` contains the `shop` and `api` repositories, each on its base branch.',
          ),
        ),
        sh('cd ~/Code/Studio\nclaude-relais'),
        say(
          l(
            'Crée l’espace Studio. Lie uniquement boutique et api. Propose les contrôles de chaque projet et limite chaque ticket à 2 $.',
            'Create the Studio workspace. Link only shop and api. Suggest a check for each project and limit each ticket to $2.',
          ),
        ),
      ],
      [
        l('Un dépôt', 'One repository'),
        p(
          l(
            'Dans un clone de confiance avec au moins un commit, pars de la branche que tu veux utiliser comme base. Adapte les tests à ton projet.',
            'Use a trusted clone with at least one commit. Start on your preferred base branch. Adapt the checks to your project.',
          ),
        ),
        sh('cd ~/Code/Studio/boutique\nclaude-relais'),
        say(
          l(
            'Configure ce dépôt comme projet boutique. Utilise node --test comme contrôle et pour la non-régression. Budget de 2 $ par ticket.',
            'Set up this checkout as shop. Use node --test for checks and regression. Budget $2 per ticket.',
          ),
        ),
      ],
      [
        l('Projet partagé', 'Shared project'),
        p(
          l(
            'Connecte-toi au bon profil et entre dans ton clone. Utilise l’identifiant du projet donné par l’administrateur, même si le nom du dossier est différent.',
            'Sign in to the correct profile and enter your clone. Use the project ID assigned by the administrator, even when your local folder has another name.',
          ),
        ),
        sh('cd ~/Code/Studio/boutique\nclaude-relais'),
        say(
          l(
            'Lie mon clone au projet partagé boutique. Montre-moi le serveur et les contrôles locaux avant de confirmer.',
            'Link this checkout to the shared shop project. Show me the server and local checks before I confirm.',
          ),
        ),
        link('#access', l('Je n’ai pas encore accès', 'I need access')),
      ],
    ]),
    section(
      l('Vérifie l’aperçu', 'Check the preview'),
      p(
        l(
          'Contrôle le chemin, le profil, les noms et les branches. Vérifie que chaque commande teste bien le résultat attendu. Le budget est en dollars équivalent API, hors conversation.',
          'Check the path, profile, project names and branches. Make sure each command tests the intended behaviour. The budget is in API-equivalent dollars and excludes the conversation.',
        ),
      ),
      p(
        l(
          'Si tout te convient, réponds **Je confirme ce dossier** dans les cinq minutes. Sinon, corrige les paramètres dans le chat. La liaison n’exécute aucun test.',
          'If it looks right, reply **Confirm this folder** within five minutes. Otherwise ask for changes in chat. Linking does not run tests.',
        ),
      ),
      say(
        l(
          'Vérifie chaque projet sans modifier mes fichiers. Si un contrôle échoue, explique pourquoi et attends.',
          'Check each project without changing my files. If a check fails, explain why and wait.',
        ),
      ),
      note(
        l(
          'Tu peux continuer ici dès que les contrôles passent. Les prochaines fois, `claude-relais` ouvre directement l’orchestrateur du dossier courant.',
          'Once the checks pass, continue here. Next time `claude-relais` goes straight to the orchestrator for your current directory.',
        ),
      ),
    ),
    details(
      l('Configurer au terminal sans appeler Claude', 'Set up in the terminal without calling Claude'),
      p(
        l(
          'L’exemple suppose deux dépôts Node qui utilisent le même contrôle. Vérifie la liste avant de l’appliquer. Si les tests diffèrent, initialise chaque dépôt séparément.',
          'These two Node repositories share a check. Review the list before applying it. If checks differ, initialise each repository separately.',
        ),
      ),
      sh('cd ~/Code/Studio\nclaude-relais init --space Studio\nclaude-relais init --discover'),
      sh(
        "claude-relais init --discover --apply --check 'node --test' --regression 'node --test' --budget 2\nclaude-relais where",
      ),
      sh(
        "cd ~/Code/Studio/boutique\nclaude-relais init --project boutique --space Studio --check 'node --test' --regression 'node --test' --budget 2\nclaude-relais verify",
        l('Un dépôt', 'One repository'),
      ),
      p(
        l(
          'Pour un projet partagé, connecte ton profil d’abord. Passe le même identifiant dans `--project` sur chaque poste.',
          'For a shared project, sign in first. Use the same `--project` ID on every device.',
        ),
      ),
    ),
    details(
      l('Dépôts existants et dossiers imbriqués', 'Existing repositories and nested folders'),
      p(
        l(
          'Le projet lié le plus proche l’emporte. Sinon Relais utilise l’espace parent lié le plus proche. Seuls ses projets liés sur ce poste et autorisés sont présentés. Pour les anciennes configurations, un parent direct peut être déduit si les projets partagent un seul espace. En cas d’ambiguïté, lie ce dossier explicitement.',
          'The closest linked project wins. Otherwise Relais uses the closest linked workspace. Only authorised projects linked here are shown. For older setups a direct parent can be inferred when its projects share exactly one workspace. Bind the parent explicitly if ambiguous.',
        ),
      ),
      p(
        l(
          '`claude-relais space list` liste les racines locales. À la racine, `claude-relais space detach Studio` affiche un aperçu et `--apply` retire la liaison explicite. Les tickets et les projets demeurent.',
          '`claude-relais space list` lists local roots. At the root, `claude-relais space detach Studio` previews the action and `--apply` removes the explicit link. Projects and tickets remain.',
        ),
      ),
    ),
    details(
      l('Changer le groupe d’un projet existant', 'Move an existing project to a group'),
      p(
        l(
          'Un administrateur modifie le classement partagé. La liste remplace les espaces précédents. Les droits restent attribués par projet.',
          'An administrator updates the shared grouping. The list replaces previous spaces. Permissions remain project-based.',
        ),
      ),
      sh('claude-relais admin update-project boutique --space Studio,Web'),
    ),
    docs(
      l('guide.md#3-déclarer-le-projet-et-sa-preuve', 'guide.md#3-link-a-project-and-define-its-checks'),
      l(
        'Configurer des dépendances et des chemins sensibles',
        'Configure dependencies and sensitive paths',
      ),
    ),
  );
  local(k, page);

  page(
    'chat',
    1,
    'chat',
    l('Au quotidien', 'Daily use'),
    l('Tout se passe dans la conversation', 'Work in one conversation'),
    l(
      'Ouvre ton terminal dans le projet ou dans l’espace déjà configuré. Tape une seule commande. Décris ensuite le résultat attendu dans tes mots.',
      'Open a terminal in your linked project or workspace. Type one command, then describe what you need in your own words.',
    ),
    sh('claude-relais'),
    section(
      l('Que veux-tu faire ?', 'What do you need?'),
      choices(l('Exemples de messages', 'Example prompts'), [
        [
          l('Corriger', 'Fix'),
          say(
            l(
              'Corrige src/prix.cjs pour conserver zéro et renvoyer null si le prix est absent. Vérifie avec les tests existants sans les modifier.',
              'Fix src/price.cjs to preserve zero and return null for a missing price. Run the existing tests without changing them.',
            ),
          ),
          p(
            l(
              'Claude fait le changement dans une copie, avec ce qu’il sait déjà. À la fin de sa réponse, Relais lance les tests et te montre le résultat. Depuis l’espace, indique le chemin complet, par exemple `boutique/src/prix.cjs`.',
              'Claude makes the change in a copy, with what it already knows. When its reply ends, Relais runs the tests and shows you the result. From the workspace, give the full path, such as `shop/src/price.cjs`.',
            ),
          ),
          link('#express', l('Voir un petit correctif', 'See a small fix'), 'play'),
        ],
        [
          l('En arrière-plan', 'In the background'),
          say(script(k.lang).background),
          p(
            l(
              'Un agent séparé prend le ticket et tu continues à discuter. Il part du ticket seul : donne-lui tout ce qu’il doit savoir. Nommer un autre modèle, un effort ou une relecture lance aussi un agent à part.',
              'A separate agent takes the ticket and you go on talking. It starts from the ticket alone: tell it all it must know. Naming another model, an effort or a review also starts a separate agent.',
            ),
          ),
          link(
            '#questions',
            l('Voir l’agent poser une question', 'See the agent ask a question'),
            'play',
          ),
        ],
        [
          l('Comprendre', 'Understand'),
          say(
            l(
              'Explique pourquoi un prix de zéro disparaît. Ne change rien.',
              'Explain why a zero price disappears. Do not change anything.',
            ),
          ),
          p(
            l(
              'Claude cherche avec toi. Aucun ticket ne s’ouvre et la réponse reste dans la conversation.',
              'Claude looks into it with you. No ticket opens and the answer stays in the conversation.',
            ),
          ),
        ],
        [
          l('Préparer', 'Plan'),
          say(
            l(
              'Prépare seulement un ticket pour corriger le prix. Ne lance rien.',
              'Only prepare a ticket for the price fix. Do not start it.',
            ),
          ),
          p(
            l(
              'Le brouillon est enregistré. Quand tu es prêt, réponds simplement…',
              'The draft is saved. When ready, just say…',
            ),
          ),
          say(l('Lance-le et montre-moi le résultat.', 'Start it and show me the result.')),
        ],
        [
          l('Coordonner', 'Coordinate'),
          say(
            l(
              'Dans Studio, regarde les tickets de la boutique et de l’API. Relie ceux qui dépendent les uns des autres et dis-moi par quoi commencer.',
              'In Studio, look at the shop and API tickets. Link dependent tickets and tell me where to start.',
            ),
          ),
          p(
            l(
              'Depuis l’espace, Relais peut proposer un lot de deux ou trois projets indépendants. Vérifie les travaux et le budget total avant de confirmer. Dans un dépôt, plusieurs étapes peuvent partager une seule livraison.',
              'From the workspace, Relais can propose parallel work in two or three independent projects. Check the tasks and total budget before confirming. In one repository, several steps can share one delivery.',
            ),
          ),
          link(
            '#auto',
            l('Laisser avancer une liste de tickets', 'Let a list of tickets go on'),
            'play',
          ),
        ],
      ]),
    ),
    note(
      l(
        'Demander un changement ouvre un ticket. Pour modifier directement ton dossier, ajoute « sans commit ». Relais ne teste et ne livre alors rien.',
        'Asking for a change opens a ticket. To change your own folder instead, add “but don’t commit”. Relais then tests and delivers nothing.',
      ),
    ),
    walk(k, 'report', 'report-ticket'),
    sh(
      l(
        'claude-relais ticket "Pourquoi le calcul du port est lent" --criteria "Donner la cause et deux pistes" --proof report --start',
        'claude-relais ticket "Why the shipping calculation is slow" --criteria "Give the cause and two options" --proof report --start',
      ),
      l('Le même ticket, sans passer par le chat', 'The same ticket, without the chat'),
    ),
    section(
      l('Pendant le travail', 'While work runs'),
      say(
        l(
          'Où en est la correction du prix ? Ouvre le tableau de bord.',
          'How is the price fix going? Open the dashboard.',
        ),
      ),
      p(
        l(
          'Relais retrouve les tickets à partir de leur sujet. Si plusieurs correspondent, il te demande lequel. Tu peux aussi lui demander de mettre le travail en pause, de reprendre ou de changer la priorité.',
          'Relais finds tickets by subject. It asks which one if several match. You can also ask to pause work, resume it or change the priority.',
        ),
      ),
      link('#questions', l('Où arrive la question ?', 'Where does the question appear?')),
      link('#review', l('Répondre et valider', 'Answer and approve')),
    ),
    section(
      l('Voir la session d’un agent', 'See an agent session'),
      p(
        l(
          'Un agent en arrière-plan a son propre terminal : un onglet au numéro du ticket dans Jaunt, une session tmux ailleurs. Tu peux le regarder travailler et lui écrire. Tes messages consomment le budget du ticket.',
          'A background agent has its own terminal: a tab named after the ticket in Jaunt, a tmux session elsewhere. You can watch it work and write to it. Your messages count against the ticket budget.',
        ),
      ),
      say(l('Ouvre la session de l’agent.', 'Open the agent terminal.')),
      p(
        l(
          'Pour répondre à une question, utilise **Questions**. Pour autoriser un outil, ouvre le terminal de l’agent. Pour intégrer le code, valide le commit dans le chat.',
          'Reply to questions in **Questions**. Grant tool permissions inside the agent terminal. Approve an integration commit in chat.',
        ),
      ),
    ),

    section(
      l('Revenir demain', 'Pick up tomorrow'),
      say(
        l(
          'Garde une note de reprise sur le panier avec les choix, les tests et ce qui reste à faire.',
          'Save a handoff note for the cart with the decisions, checks and remaining work.',
        ),
      ),
      p(
        l(
          'La prochaine fois, ouvre le même dossier ou un de ses sous-dossiers et lance `claude-relais` comme d’habitude.',
          'Next time, open the same folder or a subdirectory and run `claude-relais` as usual.',
        ),
      ),
      say(
        l(
          'Reprends le sujet du panier à partir de la note et des tickets.',
          'Pick up the cart topic from the note and tickets.',
        ),
      ),
      p(
        l(
          'Une note courte évite de recharger une longue conversation. Les sujets sont locaux à chaque profil et à chaque projet ou espace.',
          'A short note saves reloading a long conversation. Topics are local to the profile and project or workspace.',
        ),
      ),
    ),
    details(
      l('Options facultatives de lancement', 'Optional launch controls'),
      list(
        ['`-c`', l('Reprendre le transcript du dernier sujet.', 'Resume the last topic’s transcript.')],
        [
          '`--no-delegate`',
          l(
            'Désactiver les lancements par les outils de la conversation.',
            'Disable execution through the conversation tools.',
          ),
        ],
        ['`--direct`', l('Discuter sans les outils Relais.', 'Chat without Relais tools.')],
        [
          '`--full`',
          l('Conserver tes intégrations Claude habituelles.', 'Keep your usual Claude integrations.'),
        ],
      ),
      link('#commands', l('Référence des commandes', 'Command reference')),
    ),
  );

  page(
    'demo',
    -1,
    'play',
    l('Démonstration', 'Walkthrough'),
    l('Les parcours animés', 'The animated walkthroughs'),
    l(
      'Par défaut, la conversation écrit le code elle-même. Demande un travail en arrière-plan et un agent séparé s’en charge. Avance avec **Suivant** ou laisse défiler.',
      'By default the conversation writes the code itself. Ask for background work and a separate agent does it. Step through with **Next** or let it play.',
    ),
    `<span id="solo" data-guide-anchor></span>`,
    walk(k, 'fix'),
    p(
      l(
        'Sans bureau graphique, le changement s’affiche sous la réponse et tu réponds « oui ». Relais indique toujours les mots attendus.',
        'Without a desktop, the change appears under the reply and you answer “yes”. Relais always shows the words it expects.',
      ),
    ),
    walk(k, 'here', 'in-chat'),
    walk(k, 'typo', 'express'),
    details(
      l('Sur un poste dédié, un chemin plus court', 'On a dedicated computer, a shorter path'),
      p(
        l(
          'Quand ton message commence par un verbe comme « Corrige » et nomme un seul petit fichier, Relais le joint à la demande. Claude renvoie la ligne corrigée et Relais l’applique, sans ouvrir d’outil. En cas d’échec, le même ticket continue avec les outils.',
          'When your message starts with a verb such as “Fix” and names a single small file, Relais attaches it to the request. Claude sends back the corrected line and Relais applies it, without opening a tool. If that fails, the same ticket goes on with the tools.',
        ),
      ),
      p(
        l(
          'Le fichier doit être suivi par Git, sans changement en cours, non sensible et faire au plus 1 800 octets. Aucune consigne locale ni aucun ticket ouvert ne doit le concerner. `claude-relais init --no-patch` désactive ce raccourci pour un projet.',
          'The file must be tracked by Git, unchanged, not sensitive and at most 1,800 bytes. No local instructions and no open ticket may concern it. `claude-relais init --no-patch` turns this shortcut off for a project.',
        ),
      ),
    ),
    walk(k, 'sensitive', 'protected'),
    p(
      l(
        'La CI, l’infrastructure, la connexion et les dépendances sont sensibles sans aucun réglage. Ajoute tes fichiers avec `claude-relais init --sensitive src/panier.js`. Avec `--flow guided`, l’agent te soumet aussi un plan avant de commencer.',
        'CI, infrastructure, sign-in and dependency files are sensitive without any setting. Add yours with `claude-relais init --sensitive src/cart.js`. With `--flow guided`, the agent also submits a plan before it starts.',
      ),
    ),
    section(
      l('Les autres parcours', 'The other walkthroughs'),
      cards(
        [
          'questions',
          'point',
          l('L’agent a une question', 'The agent has a question'),
          l('Elle te rejoint, le travail reprend', 'It reaches you, the work resumes'),
        ],
        [
          'review',
          'circle',
          l('Depuis le tableau de bord', 'From the dashboard'),
          l('Donner son accord loin du code', 'Approve away from the code'),
        ],
        [
          'report-ticket',
          'book',
          l('Un ticket sans code', 'A ticket without code'),
          l('Le résultat est un rapport', 'The result is a report'),
        ],
        [
          'cross-project',
          'branch',
          l('Deux projets liés', 'Two linked projects'),
          l('Livrés dans l’ordre, testés ensemble', 'Delivered in order, tested together'),
        ],
        [
          'auto',
          'clock',
          l('Une liste qui avance sans toi', 'A list that goes on without you'),
          l('Le mode autonome, du soir au matin', 'The autonomous mode, overnight'),
        ],
        [
          'team',
          'people',
          l('À plusieurs', 'With a team'),
          l('Un ticket pour quelqu’un, une liste pour tous', 'A ticket for someone, a list for all'),
        ],
      ),
    ),
  );

  page(
    'tickets',
    1,
    'tickets',
    l('Suivre les tickets', 'Track tickets'),
    l('Retrouver un travail en cours', 'Find work in progress'),
    l(
      'Une alerte te signale les décisions. Le tableau de bord regroupe les tickets, les preuves et les coûts par projet.',
      'Alerts flag decisions. The dashboard groups tickets, evidence and costs by project.',
    ),
    say(l('Ouvre le tableau de bord de ce projet.', 'Open this project’s dashboard.')),
    p(
      l(
        'Tu arrives sur les tickets du dossier courant. Depuis l’espace, la vue regroupe ses projets. Tu peux changer le filtre parmi les projets autorisés.',
        'The dashboard starts with tickets from this folder. From a workspace it groups its projects. You can change filters across projects you have access to.',
      ),
    ),
    `<figure><img loading="lazy" src="${k.prefix}screenshots/projects${l('-fr', '')}.png" alt="${l('Projets de démonstration regroupés dans l’espace Atelier', 'Demo projects in the Studio workspace')}"><figcaption>${l('Les compteurs ouvrent les tickets correspondants.', 'Select a count to see the matching tickets.')}</figcaption></figure>`,
    list(
      [
        l('Tickets', 'Tickets'),
        l(
          'Choisis un espace et un projet, puis utilise `/` pour chercher. Échap ferme la fiche.',
          'Choose a workspace and project, then use `/` to search. Escape closes a ticket.',
        ),
      ],
      [
        l('À traiter', 'Inbox'),
        l(
          'Retrouve les questions, les plans et les livraisons à valider. La fiche reste disponible après la fermeture du chat.',
          'Find questions, plans and deliveries awaiting approval. The ticket stays available when you close the chat.',
        ),
      ],
      [
        l('Projets', 'Projects'),
        l(
          'Droits, progression et accès directs aux tickets.',
          'Roles, progress and direct links to tickets.',
        ),
      ],
      [
        l('Consommation', 'Usage'),
        l(
          'Filtre par date de création, puis sélectionne une ligne pour voir les tickets comptés.',
          'Filter by creation date, then select a row to inspect the tickets behind the total.',
        ),
      ],
    ),
    link('#questions', l('Voir comment les questions te parviennent', 'See how questions reach you')),
    note(
      l(
        'Depuis un ticket du tableau, tu réponds à une question, acceptes ou refuses un plan, approuves une livraison ou demandes une correction. Le reste se fait dans une session. En local, garde le terminal ouvert. L’URL avec le code de connexion est privée.',
        'From a ticket on the dashboard you answer a question, accept or refuse a plan, approve a delivery or ask for a correction. Everything else happens in a session. Keep the terminal open for local use. Treat the URL containing the sign-in code as private.',
      ),
    ),
    details(
      l('Créer un ticket sans modèle', 'Create a ticket without inference'),
      sh(
        l(
          'claude-relais quick "Garder zéro" --criteria "Rendre 0 si le prix vaut 0" --scope src/prix.cjs --no-run',
          'claude-relais quick "Keep zero" --criteria "Return 0 for a zero price" --scope src/price.cjs --no-run',
        ),
      ),
      p(
        l(
          'Sans `--no-run`, `quick` lance le travail. `--dry-run` prévisualise sans enregistrer.',
          'Without `--no-run`, `quick` starts the job. `--dry-run` previews without saving.',
        ),
      ),
    ),
    details(
      l('Combien de tickets à la fois ?', 'How many tickets at once?'),
      p(
        l(
          'Trois limites s’appliquent aux agents séparés. Chacune se relève quand elle te freine. Un ticket fait dans la conversation n’en tient aucune.',
          'Three limits apply to separate agents. Raise one when it slows you down. A ticket done in the conversation counts for none of them.',
        ),
      ),
      list(
        [
          l('Par projet', 'Per project'),
          l(
            'Un ticket à la fois en exécution ou en revue. Un ticket qui t’attend ne tient aucune place. Un administrateur ouvre jusqu’à 8 places. Chaque ticket garde sa propre copie.',
            'One ticket at a time running or in review. A ticket that waits for you holds no place. An administrator opens up to 8 places. Each ticket keeps its own copy.',
          ),
        ],
        [
          l('Par poste', 'Per computer'),
          l(
            'Trois exécutions en même temps, tous projets confondus. Tu peux monter jusqu’à 16.',
            'Three runs at the same time across all projects. You can go up to 16.',
          ),
        ],
        [
          l('Décisions en attente', 'Pending decisions'),
          l(
            'À cinq décisions en attente pour ton compte, les nouveaux départs attendent que tu traites la file.',
            'With five decisions pending for your account, new starts wait until you clear the inbox.',
          ),
        ],
      ),
      sh(
        'claude-relais admin update-project boutique --parallel 3\nclaude-relais tune --max-runs 6\nclaude-relais tune --max-decisions 10',
      ),
    ),
    details(
      l('Tout mettre en pause', 'Pause everything'),
      p(
        l(
          'L’administrateur retient d’un coup tout lancement et toute reprise, sur tous les postes. Les réponses et les notes restent enregistrées. Le travail qu’elles libèrent démarre quand la pause est levée. Une session déjà en cours va jusqu’à son terme.',
          'The administrator holds every launch and resumption at once, on every device. Answers and notes are still recorded. The work they free starts when the pause is lifted. A session already running goes on to its end.',
        ),
      ),
      sh('claude-relais admin pause\nclaude-relais admin pause --off'),
    ),
    details(
      l(
        'Choisir le modèle et les consignes des agents',
        'Choose the model and instructions of the agents',
      ),
      p(
        l(
          'La conversation garde le modèle et l’effort que tu as choisis dans Claude Code, et ses agents partent des mêmes. Un projet peut en fixer d’autres pour ses agents, et à part pour la relecture. Dans le chat, l’orchestrateur donne à chaque ticket l’effort qu’il lui faut. Un fichier de consignes rangé hors du dépôt est donné à chaque agent : sa copie de travail vit sous l’état de Relais, où le `CLAUDE.md` d’un dossier parent n’est pas lu.',
          'The conversation keeps the model and effort you chose in Claude Code, and its agents start with the same. A project can set others for its agents, and for the review apart. In chat, the orchestrator gives each ticket the effort it needs. An instruction file kept outside the repository is handed to every agent: its working copy lives under the state of Relais, where the `CLAUDE.md` of a parent folder is not read.',
        ),
      ),
      sh(
        l(
          'claude-relais init --project boutique --model sonnet --effort medium --review-effort high\nclaude-relais init --project boutique --instructions ../CLAUDE.md\nclaude-relais quick "Garder zéro" --criteria "Rendre 0 si le prix vaut 0" --scope src/prix.cjs --model opus --effort high',
          'claude-relais init --project boutique --model sonnet --effort medium --review-effort high\nclaude-relais init --project boutique --instructions ../CLAUDE.md\nclaude-relais quick "Keep zero" --criteria "Return 0 for a zero price" --scope src/price.cjs --model opus --effort high',
        ),
      ),
    ),
  );

  questions(k, page);
  cross(k, page);
  page(
    'review',
    1,
    'circle',
    l('Répondre et livrer', 'Reply and deliver'),
    l('Donner son accord', 'Give approval'),
    l(
      'Relais s’arrête quand un choix manque ou qu’une livraison attend ton accord. Tu réponds dans le terminal, dans le chat ou sur le tableau de bord.',
      'Relais stops when a choice is missing or a delivery waits for your approval. You answer in the terminal, in the chat or on the dashboard.',
    ),
    walk(k, 'approve'),
    choices(l('Type de décision', 'Decision type'), [
      [
        l('Une ligne', 'One line'),
        p(
          l(
            'Le terminal montre la ligne avant et après, les tests réussis et la branche visée. La réponse est **No** tant que tu ne la changes pas.',
            'The terminal shows the line before and after, the passed checks and the target branch. The answer is **No** until you change it.',
          ),
        ),
        list(
          [
            l('Intégrer', 'Integrate'),
            l(
              'Appuie sur **Espace** pour choisir **Yes**, descends sur **Accept**, puis valide.',
              'Press **Space** to select **Yes**, move down to **Accept** and confirm.',
            ),
          ],
          [
            l('Attendre', 'Wait'),
            l(
              'Laisse **No** ou ferme la fenêtre. Tu peux demander une retouche ou revoir le ticket plus tard.',
              'Keep **No** or dismiss the dialog. You can request changes or inspect the ticket later.',
            ),
          ],
        ),
        link('#express', l('Voir la correction', 'See the fix'), 'play'),
      ],
      [
        l('Un changement plus long', 'A longer change'),
        p(
          l(
            'Ton navigateur ouvre le changement complet, en lecture seule. Lis-le, compare le commit avec celui du formulaire, puis choisis **Yes**.',
            'Your browser opens the full change, read-only. Read it, compare the commit with the one in the form, then choose **Yes**.',
          ),
        ),
        p(
          l(
            'Sans bureau graphique, tout s’affiche sous la réponse. Réponds avec les mots que Relais indique :',
            'Without a desktop, everything appears under the reply. Answer with the words Relais shows:',
          ),
        ),
        list(
          [l('Sous un diff', 'Under a diff'), l('« oui »', '“yes”')],
          [
            l('Après une revue complète', 'After a full review'),
            l('« J’ai relu et je valide »', '“I reviewed and approve”'),
          ],
          [
            l('Pour une correction', 'For a correction'),
            l(
              'Dis ce qui ne va pas, à la place de l’accord.',
              'Say what is wrong instead of approving.',
            ),
          ],
        ),
        link('#solo', l('Voir le formulaire en situation', 'See the form in context'), 'play'),
      ],
      [
        l('Question', 'Question'),
        p(
          l(
            'Dans la fenêtre Questions, choisis une option ou écris ta réponse. Tu peux aussi répondre dans le chat. Le ticket garde la décision.',
            'Choose an option or write a reply in the Questions window. You can also answer in chat. The ticket records the decision.',
          ),
        ),
        link('#questions', l('Retrouver une question', 'Find a question')),
        say(
          l(
            'Pour un produit gratuit, garde le prix à zéro.',
            'For a free item, keep the price at zero.',
          ),
        ),
      ],
      [
        l('Fichier sensible', 'Sensitive file'),
        p(
          l(
            'Après les tests, un second agent relit le changement. Sa relecture et le diff s’affichent sous la réponse. Lis les deux, puis réponds « oui ».',
            'After the checks, a second agent reviews the change. Its review and the diff appear under the reply. Read both, then answer “yes”.',
          ),
        ),
        p(
          l(
            'Avec `--flow guided`, l’agent envoie d’abord un plan. « Oui » lance ce plan précis. Sinon, dis ce qu’il faut changer.',
            'With `--flow guided`, the agent sends a plan first. “Yes” starts this exact plan. Otherwise say what to change.',
          ),
        ),
        link('#protected', l('Voir le parcours', 'See the walkthrough'), 'play'),
      ],
    ]),
    note(
      l(
        'Réponds au message qui présente une seule décision, dans la même session. Tu as une heure pour intégrer un commit uniquement en local, 15 minutes pour valider un plan ou une publication. Si le délai est passé ou si le ticket change, demande à le revoir.',
        'Reply to a single proposal in your next message in the same session. You have one hour to integrate a commit locally without publishing it and 15 minutes to approve a plan or publication. If time runs out or the ticket changes, ask to see it again.',
      ),
    ),
    section(
      l('Où va le travail validé ?', 'Where does approved work go?'),
      p(
        l(
          'Par défaut, sur `relais/boutique/integration`, une branche de ton ordinateur. Les tickets suivants partent de là. `main` ne bouge pas et rien n’est poussé.',
          'By default, to `relais/shop/integration`, a branch on your computer. The next tickets start from there. `main` does not move and nothing is pushed.',
        ),
      ),
      sh(
        'git log --oneline main..relais/boutique/integration\ngit switch main\ngit merge relais/boutique/integration',
        l('Reprendre ce travail dans main', 'Take this work into main'),
      ),
      p(
        l(
          'Tu peux choisir une autre destination, projet par projet :',
          'You can choose another destination, project by project:',
        ),
      ),
      list(
        [
          l('Une demande de fusion', 'A merge request'),
          l(
            '`claude-relais init --delivery github` ou `gitlab`. Réponds « publie » pour l’ouvrir. Une personne la fusionne.',
            '`claude-relais init --delivery github` or `gitlab`. Reply “publish” to open it. A person merges it.',
          ),
        ],
        [
          l('Directement sur la branche de base', 'Straight to the base branch'),
          l(
            '`claude-relais init --merge push`. Ton accord pousse aussi le commit sur `origin`.',
            '`claude-relais init --merge push`. Your approval also pushes the commit to `origin`.',
          ),
        ],
        [
          l('Sans ton accord', 'Without your approval'),
          l(
            'Les tests décident à ta place. C’est le mode autonome.',
            'The tests decide for you. This is the autonomous mode.',
          ),
        ],
      ),
      link('#auto', l('Régler le mode autonome', 'Set up the autonomous mode'), 'play'),
    ),
    section(
      l('Quand le formulaire n’apparaît pas', 'When the form does not appear'),
      p(
        l(
          'Il sert aux changements faits dans la conversation, en texte, peu risqués, qui restent sur ce poste. Dans les autres cas, tu réponds dans le chat : résultat d’un agent en arrière-plan, fichier sensible ou binaire, projet qui pousse après ton accord.',
          'It is for changes made in the conversation, in text, low risk, that stay on this computer. In the other cases you answer in the chat: the result of a background agent, a sensitive or binary file, a project that pushes after your approval.',
        ),
      ),
      p(
        l(
          'Après deux minutes ou un **No**, le ticket reste en attente. Demande à le revoir. Pour toujours répondre dans le chat, utilise `RELAIS_REVIEW=chat`.',
          'After two minutes or a **No**, the ticket stays pending. Ask to see it again. To always answer in the chat, set `RELAIS_REVIEW=chat`.',
        ),
      ),
    ),
    section(
      l('Changements volumineux ou binaires', 'Large or binary changes'),
      say(l('Ouvre la revue complète de la correction.', 'Open the full review of this fix.')),
      p(
        l(
          'Sur le poste qui exécute le ticket, Relais ouvre une page privée en lecture seule, avec le diff complet, les contrôles et le commit. Vérifie les fichiers binaires et le rendu dans la copie indiquée. Si tout convient :',
          'On the working device, Relais opens a private read-only sheet with the full diff, checks and commit. Inspect binaries and visual changes in the listed checkout. If all is well:',
        ),
      ),
      say(l('J’ai relu et je valide.', 'I reviewed and approve.')),
      p(
        l(
          'Ces mots valident et intègrent le commit. Si le projet exige une revue humaine, ils l’enregistrent seulement, et l’accord de livraison vient ensuite.',
          'These words approve and integrate the commit. If the project requires a human review, they only record it, and delivery approval comes next.',
        ),
      ),
    ),
    details(
      l('Laisser passer les petits changements vérifiés', 'Allow verified low-risk changes through'),
      p(
        l(
          'Par projet, `--auto-land` intègre seul les petits changements peu risqués, sur ta branche locale uniquement. Il demande une commande de non-régression et des chemins sensibles adaptés. Pour toutes les livraisons d’un projet, utilise plutôt les réglages du mode autonome.',
          'Per project, `--auto-land` integrates small low-risk changes by itself, on your local branch only. It needs a regression command and the right sensitive paths. For all the deliveries of a project, use the settings of the autonomous mode instead.',
        ),
      ),
      sh("claude-relais init --regression 'node --test' --sensitive 'infra,src/auth' --auto-land"),
      sh(
        'claude-relais init --review-all',
        l('Revenir à la validation humaine', 'Restore manual approval'),
      ),
    ),
  );
  auto(k, page);
  savings(k, page);
}
