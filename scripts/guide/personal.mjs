import { chainChart, chainComparison } from './chain.mjs';
import { usageTable } from './usages.mjs';
import { tree, graph } from './scenes.mjs';
import { walk, compare, measured } from './walk.mjs';
import { questions } from './questions.mjs';
import { cross } from './cross.mjs';
import { gh } from './kit.mjs';
export function personal(k, page) {
  const { l, section, p, link, docs, terminal: sh, note, steps, choices, cards, details, say, list } = k;
  const costs = chainComparison(k);
  page(
    'start',
    0,
    'book',
    l('Premiers pas', 'Start here'),
    l('Qu’ajoute Relais à Claude Code ?', 'What does Relais add to Claude Code?'),
    l(
      'Une fois le projet configuré, lance `claude-relais`. Tu retrouves le chat de Claude Code. Relais suit le travail jusqu’à la validation, même si tu fermes le chat.',
      'Once your project is set up, run `claude-relais`. You get the Claude Code chat. Relais tracks the work through approval, even after you close the chat.',
    ),
    walk(k, 'fix'),
    `<div class="after">${link('#install', l('Installer Relais', 'Install Relais'), 'download')}${link('#in-chat', l('Travailler dans le chat', 'Work in chat'), 'play')}${link('#measured-cost', l('Voir les chiffres', 'Jump to results'), 'chart')}</div>`,
    section(
      l('Quand utiliser Relais ?', 'When does Relais help?'),
      list(
        [
          l('Tickets liés', 'Related tickets'),
          l(
            'Quand tu suis les changements, la conversation peut garder le fil et travailler dans une copie Git par ticket. Relais contrôle chaque résultat et te le présente.',
            'When you follow the changes, the conversation can keep its context and edit a separate Git worktree for each ticket. Relais checks each result and presents it to you.',
          ),
        ],
        [
          l('Correctif précis', 'Small fix'),
          l(
            'Pour un fichier court et propre, le chat peut fournir la modification. Relais garde le ticket et lance les tests. Un échec peut déclencher une vraie session de travail.',
            'For a small clean file, chat can supply the edit. Relais keeps the ticket and runs checks. A failed patch can trigger a full working session.',
          ),
        ],
        [
          l('Travail de fond', 'Long jobs'),
          l(
            'Une question interrompt l’agent. Relais t’alerte et reprend sur le poste qui a le code. Le chat ouvert peut te la présenter en un tour.',
            'A question stops the agent. Relais alerts you and resumes on the device with the code. An open chat can present the question in one turn.',
          ),
        ],
        [
          l('Travail en équipe', 'Teamwork'),
          l(
            'Les projets partagent une règle et les versions livrées. Tu peux vérifier les deux ensemble sans partager les conversations privées.',
            'Projects share a rule and the delivered revisions. Check them together without sharing private conversations.',
          ),
        ],
      ),
      link(
        '#checkout',
        l('Voir comment protéger un brouillon Git', 'See how to protect a Git draft'),
        'branch',
      ),
    ),
    `<span id="native-tools" data-guide-anchor></span>`,
    section(
      l('Ce que Claude Code fait déjà', 'What Claude Code already does'),
      p(
        l(
          'Claude Code sait déléguer à des sous-agents, reprendre une session et travailler sur des copies Git séparées. Relais n’y change rien : ses agents sont de vraies sessions Claude Code, avec leurs outils.',
          'Claude Code can delegate to subagents, resume a session and work in separate Git checkouts. Relais changes none of that: its agents are real Claude Code sessions, with their tools.',
        ),
      ),
      p(
        l(
          'Ce que Relais ajoute, c’est le ticket. La demande, tes réponses, les preuves et l’ordre de livraison y restent, même quand le chat se ferme. Un petit service local surveille les dépendances et transmet tes réponses sans appeler de modèle.',
          'What Relais adds is the ticket. The request, your answers, the evidence and the delivery order stay on it, even when the chat closes. A small local service watches dependencies and passes your answers on without calling a model.',
        ),
      ),
      link(
        'https://code.claude.com/docs/en/agent-teams',
        l('Équipes natives Claude Code', 'Native Claude Code teams'),
        'external',
      ),
    ),
    section(
      l('Et les économies ?', 'What about savings?'),
      p(
        l(
          `Cela dépend du modèle. Avec ${costs.model}, huit tickets liés coûtent en moyenne ${costs.relais} avec Relais et ${costs.plain} avec Claude Code seul${costs.settled ? '' : ', un écart que le hasard des essais peut expliquer'}. Avec ${costs.before.model}, Relais les faisait pour ${costs.before.saving} de moins. Le travail et les pauses comptent aussi.`,
          `It depends on the model. With ${costs.model}, eight related tickets cost ${costs.relais} on average with Relais and ${costs.plain} with Claude Code alone${costs.settled ? '' : ', a gap that chance alone may explain'}. With ${costs.before.model}, Relais did them for ${costs.before.saving} less. The work and the gaps between tickets matter too.`,
        ),
      ),
      link('#savings', l('Mesurer sur mes projets', 'Measure my own projects'), 'chart'),
      docs('benchmarks/README.md', l('Vérifier les mesures', 'Check the measurements')),
      link(
        gh + '/blob/main/tests/feature.test.mjs',
        l('Vérification de la version actuelle', 'Check the current version'),
        'external',
      ),
    ),
    section(l('Une commande, quel que soit le dossier', 'One command in every folder'), tree(k)),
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
          l('Configurer un espace', 'Set up a workspace'),
        ],
        [
          'access',
          'people',
          l('Rejoindre une équipe', 'Join a team'),
          l('Accepter une invitation', 'Accept an invitation'),
        ],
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
    `<div class="after">${link('#demo', l('Voir le travail des agents', 'Watch the agents work'), 'play')}${link('#install', l('Installer Relais', 'Install Relais'), 'download')}</div>`,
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
            'L’agent reçoit les consignes utiles. L’agent s’arrête en attendant ta réponse. Sur une petite tâche, déléguer peut coûter plus cher.',
            'The agent gets a focused brief. The agent stops while waiting for your reply. On a small task, delegation can cost more.',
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
        l('Vérifie les prérequis', 'Check prerequisites'),
        p(
          l(
            'Sur Linux x86_64, le binaire Rust inclut le tableau de bord. Prévois Git, curl et Bubblewrap avec les espaces de noms utilisateur. Installe aussi tmux pour les sessions hors Jaunt.',
            'On Linux x86_64 the Rust binary includes the dashboard. Use Git, curl and Bubblewrap with user namespaces. Install tmux for sessions outside Jaunt.',
          ),
        ),
        sh('git --version\nclaude --version\nbwrap --version\ntmux -V'),
      ],
      [
        l('Choisis un dossier pour le programme', 'Choose where to install the program'),
        sh(
          `curl -fsSL ${gh}/releases/latest/download/install.sh | bash\nexport PATH="$HOME/.local/bin:$PATH"`,
        ),
        note(
          l(
            'Les permissions restent normales. Le mode dédié, activé avec `claude-relais setup --dedicated`, contourne les permissions de toutes les sessions Relais. Réserve-le à un poste isolé de confiance.',
            'Permissions stay standard. Dedicated mode, enabled with `claude-relais setup --dedicated`, bypasses prompts for all Relais sessions. Reserve it for an isolated, trusted machine.',
          ),
          true,
        ),
      ],
      [
        l('Ouvre ton projet', 'Open your project'),
        p(
          l(
            'Dans le terminal, place-toi dans ton dépôt Git ou dans le dossier qui contient tes projets.',
            'In a terminal, open your Git repository or the directory containing your projects.',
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
            'Vérifie le dossier, la branche, les tests et le budget avant de confirmer. À la prochaine ouverture, décris directement ton besoin.',
            'Check the directory, branch, tests and budget before confirming. Next time, start with your request.',
          ),
        ),
        link('#space', l('Configurer un ou plusieurs projets', 'Set up one or more projects')),
      ],
    ),
    details(
      l('Que télécharge le programme ?', 'What does the installer download?'),
      p(
        l(
          'Le script récupère la version Linux x86_64 sur GitHub, vérifie sa somme SHA-256 et installe `claude-relais` pour ton compte. Le poste n’a besoin de Node.js que si ton projet l’utilise ou si tu compiles ou déploies le service.',
          'The script fetches the Linux x86_64 release from GitHub, checks its SHA-256 checksum and installs `claude-relais` for your account. You need Node.js only for projects that use it, for building from source or for deploying the shared service.',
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
              'Relais ouvre un ticket, exécute la correction dans une copie séparée, lance les contrôles et te montre le résultat. Depuis l’espace, indique le chemin complet, par exemple `boutique/src/prix.cjs`.',
              'Relais opens a ticket, works in a separate checkout, runs checks and shows you the result. From the workspace, give the full path, such as `shop/src/price.cjs`.',
            ),
          ),
          link('#express', l('Voir un exemple Express', 'See an Express edit'), 'play'),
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
              'L’orchestrateur examine le problème avec toi. Le diagnostic reste dans la conversation.',
              'The orchestrator investigates with you. The diagnosis stays in the conversation.',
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
        ],
      ]),
    ),
    walk(k, 'report', 'report-ticket'),
    sh(
      l(
        'claude-relais ticket "Pourquoi le calcul du port est lent" --criteria "Donner la cause et deux pistes" --proof report',
        'claude-relais ticket "Why the shipping calculation is slow" --criteria "Give the cause and two options" --proof report',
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
          'Dans un nouvel onglet Jaunt, lance `claude-relais`. Si tu as activé la vue enrichie, ouvre-la comme avec `claude`. Chaque agent a son onglet avec le numéro du ticket. Hors Jaunt, Relais ouvre une session tmux. Tes messages à l’agent consomment le budget du ticket.',
          'Run `claude-relais` in a fresh Jaunt shell. If you have rich view enabled, open it as you would for `claude`. Each agent gets a tab named after its ticket. Outside Jaunt, Relais opens a tmux session. Messages to the agent count against the ticket budget.',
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
    note(
      l(
        'Une demande de travail peut consommer le budget du projet. Les outils directs de Claude peuvent écrire dans ton dossier. Pour une modification suivie et vérifiée, demande un ticket.',
        'A work request can use the project budget. Claude’s direct tools can change your checkout. Ask for a ticket when you want tracked, verified work.',
      ),
      true,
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
      'Suis le travail de la demande à la livraison. La conversation peut écrire le code ou le confier à un agent. Avance avec **Suivant** ou laisse défiler.',
      'Follow the work from request to delivery. The conversation can write the code or hand the ticket to an agent. Step through with **Next** or let it play.',
    ),
    `<span id="solo" data-guide-anchor></span>`,
    walk(k, 'fix'),
    walk(k, 'here', 'in-chat'),
    p(
      l(
        'Le travail fait ici compte dans la consommation du chat. Un agent en arrière-plan ou une revue séparée utilise le budget du ticket. Tu peux demander l’un ou l’autre en une phrase.',
        'Work done here counts towards chat usage. A background agent or a separate review uses the ticket budget. Ask for either in plain language.',
      ),
    ),
    walk(k, 'plan', 'protected'),
    p(
      l(
        'Un projet déclare ses fichiers sensibles une fois, avec `claude-relais init --sensitive`. La revue s’applique alors d’elle-même. Le plan est en option : `--flow guided`.',
        'A project declares its sensitive files once, with `claude-relais init --sensitive`. The review then applies by itself. The plan is an option: `--flow guided`.',
      ),
    ),
    walk(k, 'express', 'express'),
    p(
      l(
        'Si la correction échoue, un agent reprend le même ticket avec ses outils. Pour désactiver ce raccourci sur un projet : `claude-relais init --no-patch`.',
        'If the fix fails, an agent picks up the same ticket with its tools. To turn this shortcut off for a project: `claude-relais init --no-patch`.',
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
          'team',
          'people',
          l('À plusieurs', 'With a team'),
          l('Seul le ticket est partagé', 'Only the ticket is shared'),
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
        'Depuis un ticket du tableau, tu réponds à une question, valides un plan et approuves une livraison. Le reste se fait dans une session. En local, garde le terminal ouvert. L’URL avec le code de connexion est privée.',
        'From a ticket on the dashboard you answer a question, approve a plan and approve a delivery. Everything else happens in a session. Keep the terminal open for local use. Treat the URL containing the sign-in code as private.',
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
          'Trois limites gardent le rythme sous ton contrôle. Chacune se relève quand elle te freine.',
          'Three limits keep the pace in your hands. Raise one when it slows you down.',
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
          l('Par poste', 'Per machine'),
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
      'Relais attend ton avis quand un choix manque, qu’un plan est sensible ou qu’une livraison demande ton accord.',
      'Relais pauses for missing details, a sensitive plan or a delivery that needs approval.',
    ),
    walk(k, 'approve'),
    choices(l('Type de décision', 'Decision type'), [
      [
        l('Une ligne', 'One line'),
        p(
          l(
            'Sur un poste dédié, le terminal peut afficher les deux versions de la ligne, les contrôles réussis, la cible et le commit. Par défaut, la réponse est **No**.',
            'On a dedicated machine, the terminal can show both versions of the line, passed checks, target and commit. The default is **No**.',
          ),
        ),
        list(
          [
            l('Intégrer', 'Integrate'),
            l(
              'Appuie sur **Espace** pour choisir **Yes**, descends sur **Accept**, puis valide. Seule la branche d’intégration locale avance.',
              'Press **Space** to select **Yes**, move down to **Accept** and confirm. Only the local integration branch advances.',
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
        l('Plan sensible', 'Sensitive plan'),
        p(
          l(
            'Relis le plan et les contrôles prévus. Réponds « oui » si tu veux lancer ce plan précis ou donne la correction nécessaire. Une revue indépendante suivra le travail.',
            'Read the plan and proposed checks. Reply “yes” to start this exact plan or explain what to change. An independent review follows the work.',
          ),
        ),
        say(l('Oui, je valide le plan.', 'Yes.')),
      ],
      [
        l('Livraison', 'Delivery'),
        p(
          l(
            'Lis le diff, les contrôles réussis et la destination. Si tout convient, « oui » intègre le commit présenté sur la branche locale. Une demande de fusion distante exige « publie ». Avec `--merge push`, l’accord envoie aussi le commit sur la branche distante.',
            'Review the diff, passed checks and destination. If satisfied, “yes” integrates the displayed commit into the local branch. A remote request requires “publish”. With `--merge push`, your approval also pushes the commit to the remote base.',
          ),
        ),
        say(l('Oui', 'Yes')),
        p(
          l(
            'Par défaut, `main` reste intacte. La fusion finale t’appartient. Pour demander une correction, explique-la à la place de l’accord.',
            'By default, `main` stays untouched. You choose the final merge. To request a correction, explain it instead of approving.',
          ),
        ),
      ],
    ]),
    note(
      l(
        'Réponds au message qui présente une seule décision, dans la même session. Tu as une heure pour intégrer un commit uniquement en local, 15 minutes pour valider un plan ou une publication. Si le délai est passé ou si le ticket change, demande à le revoir.',
        'Reply to a single proposal in your next message in the same session. You have one hour to integrate a commit locally without publishing it and 15 minutes to approve a plan or publication. If time runs out or the ticket changes, ask to see it again.',
      ),
    ),
    section(
      l('Valider dans le terminal', 'Approve in the terminal'),
      p(
        l(
          'Pour une correction locale à faible risque, le formulaire montre la ligne avant et après. Pour un changement plus long fait ici, le navigateur peut ouvrir la revue complète en lecture seule. Lis les contrôles et compare le commit et la cible au formulaire. Le choix initial est **No**. Sélectionne **Yes** puis valide pour intégrer.',
          'For a low-risk local fix, the form shows the line before and after. For a longer change made here, your browser can open the full read-only review. Check the tests, commit and target against the form. It starts at **No**. Choose **Yes** and accept to integrate.',
        ),
      ),
      p(
        l(
          'Après deux minutes, un refus ou une annulation, le ticket reste en attente. Tu peux reprendre dans le chat. Pour toujours valider par message, utilise `RELAIS_REVIEW=chat`. Une publication ou un fichier binaire exige une autre validation.',
          'After two minutes, a refusal or a cancellation, the ticket stays pending. Return to it in chat. Set `RELAIS_REVIEW=chat` to always use messages. Publications and binary files require a separate decision.',
        ),
      ),
      link('#in-chat', l('Voir le formulaire en situation', 'See the review in context'), 'play'),
    ),
    section(
      l('Changements volumineux ou binaires', 'Large or binary changes'),
      say(l('Ouvre la revue complète de la correction.', 'Open the full review of this fix.')),
      p(
        l(
          'Sur le poste qui exécute le ticket, Relais ouvre une page privée en lecture seule. Elle affiche le diff complet, les contrôles et le commit. Vérifie les fichiers binaires et le rendu dans la copie indiquée. Si tout convient, confirme dans la conversation.',
          'On the working device, Relais opens a private read-only sheet with the full diff, checks and commit. Inspect binaries and visual changes in the listed checkout. If satisfied, confirm in the conversation.',
        ),
      ),
      say(l('J’ai relu et je valide.', 'I reviewed and approve.')),
      p(
        l(
          'Si une revue humaine a été demandée, ce message confirme la revue. L’accord de livraison vient séparément.',
          'When a manual review is required, this records the review. Delivery approval is separate.',
        ),
      ),
    ),
    details(
      l('Laisser passer les petits changements vérifiés', 'Allow verified low-risk changes through'),
      p(
        l(
          'Option par projet. Depuis le dépôt, configure une non-régression et des chemins sensibles adaptés. L’intégration automatique reste limitée à la branche locale et aux travaux éligibles.',
          'Optional per repository. Set a regression check and the right sensitive paths for this project. Automatic integration is limited to eligible jobs and the local branch.',
        ),
      ),
      sh("claude-relais init --regression 'node --test' --sensitive 'infra,src/auth' --auto-land"),
      sh(
        'claude-relais init --review-all',
        l('Revenir à la validation humaine', 'Restore manual approval'),
      ),
    ),
  );

  page(
    'savings',
    1,
    'chart',
    l('Comparer les coûts', 'Compare costs'),
    l('Relais coûte-t-il moins cher ?', 'Does Relais cost less?'),
    l(
      'On a demandé à Claude Code de réaliser les mêmes huit tickets avec et sans Relais. Les deux ont tout réussi du premier coup.',
      'We gave Claude Code the same eight tickets with and without Relais. Both completed every ticket on the first attempt.',
    ),
    `<span id="measured-cost" data-guide-anchor></span>`,
    chainChart(k),
    p(
      l(
        `C’est la moyenne de ${costs.trials} essais avec ${costs.model}. ${costs.judged} Nos passages sans Relais vont de ${costs.controls.lowest} à ${costs.controls.highest}, soit ${costs.controls.average} en moyenne${costs.settled ? `, et Relais ${costs.version} coûte **${costs.controls.saving} de moins**` : ''}. Avec ${costs.before.model}, Relais ${costs.before.version} coûtait **${costs.before.saving} de moins**. Ce modèle envoie souvent ses fichiers un par un, et chaque envoi relit toute la conversation. Relais lui demande de les envoyer ensemble. ${costs.model} le fait de lui-même.`,
        `This is the average of ${costs.trials} trials with ${costs.model}. ${costs.judged} Our runs without Relais range from ${costs.controls.lowest} to ${costs.controls.highest} and average ${costs.controls.average}${costs.settled ? `, and Relais ${costs.version} costs **${costs.controls.saving} less**` : ''}. With ${costs.before.model}, Relais ${costs.before.version} cost **${costs.before.saving} less**. That model often sends its files one at a time, and each one reads the whole conversation again. Relais asks it to send them together. ${costs.model} does so by itself.`,
      ),
    ),
    details(
      l('Comment lire les résultats ?', 'How to read the results'),
      p(
        l(
          `Les deux côtés partent de la même application de prêt d’outils et tournent sur le même poste, en partie en même temps. Les huit tickets se suivent dans une conversation. Les deux utilisent ${costs.model} avec un effort élevé.`,
          `Both sides start with the same tool library app and ran on the same machine, partly at the same time. One conversation handles eight successive tickets. Both use ${costs.model} at high effort.`,
        ),
      ),
      p(
        l(
          `Les montants indiquent le coût en dollars au tarif de l’API à la fermeture de la conversation. Avec Relais, les huit accords dans le chat sont compris. « J’ai relu et je valide » ne demande aucune requête au modèle, un simple « oui » en demande une. Avec Claude Code seul, le total comprend les réponses suggérées en gris, que Relais désactive. On exclut le lecteur indépendant qui vérifie le résultat des deux côtés.`,
          `The amounts are API equivalents in US dollars at session close. The Relais run includes its eight chat approvals. “I reviewed and approve” takes no model request, a plain “yes” takes one. The run with Claude Code alone includes the replies suggested in grey, which Relais turns off. We exclude the independent reader who checks both sides.`,
        ),
      ),
      p(
        l(
          'On calcule chaque écart sur les prix avant arrondi. Un ticket profite du travail des précédents et son coût change d’un essai à l’autre. Les montants par ticket excluent les réponses suggérées.',
          'Each difference uses unrounded prices. Tickets build on earlier work and their cost changes from one run to the next. The amounts per ticket exclude suggested replies.',
        ),
      ),
      docs('benchmarks/README.md', l('Méthode, compteurs et archives', 'Method, counters and archives')),
    ),
    section(
      l('Et les autres façons de travailler ?', 'What about other ways of working?'),
      p(
        l(
          'Les mêmes messages ont été envoyés des deux côtés, dans la même application, avec plusieurs modèles et efforts. Des tests que le modèle ne voit pas vérifient chaque étape.',
          'We sent the same messages on both sides, in the same app, with several models and efforts. Tests hidden from the model check every step.',
        ),
      ),
      usageTable(k),
      p(
        l(
          'Le formulaire de validation, les **six correctifs indépendants** et les **onze tickets dans un ou deux dépôts** passent des tests avec des réponses préparées. Leur coût reste à mesurer.',
          'The approval form, the **six independent fixes** and the **eleven tickets in one or two repositories** pass tests with scripted answers. Their cost has yet to be measured.',
        ),
      ),
      link(
        gh + '/blob/main/bench/README.md',
        l('Voir tous les scénarios', 'See every scenario'),
        'external',
      ),
    ),
    section(
      l('Mesure ton propre usage', 'Measure your own usage'),
      say(
        l(
          'Compare ma consommation des sept derniers jours par rôle. Combien de tickets express ont ensuite eu besoin des outils ?',
          'Break down my usage by role over the past seven days. How many express tickets also needed tools?',
        ),
      ),
      p(
        l(
          'Dans **Consommation**, le tableau local affiche les sessions du poste et l’exécution des tickets. Ces nombres se recoupent. Le tableau partagé ne reçoit pas les compteurs de conversation.',
          'Under **Usage**, the local dashboard shows device sessions and ticket runs. These numbers overlap. Conversation counters stay off the shared dashboard.',
        ),
      ),
    ),
    section(
      l('Quand un agent te pose une question', 'When an agent asks a question'),
      list(
        [
          l('Pendant l’attente', 'While waiting'),
          l(
            'L’agent s’arrête. Le poste écoute les changements du ticket, même si tu fermes le chat.',
            'The agent stops. The device listens for ticket changes even if you close the chat.',
          ),
        ],
        [
          l('Après ta réponse', 'After your reply'),
          l(
            'Une seule reprise sur le poste d’origine. L’autre poste a transmis la réponse sans démarrer de session Claude.',
            'One resumption on the original device. The other device sent the reply without starting a Claude session.',
          ),
        ],
      ),
      p(
        l(
          'Avec un chat ouvert, Claude peut te présenter une décision pendant ton absence. Avec un cache d’une heure, le chat peut ensuite se relancer pour garder le contexte en cache : jusqu’à quatre fois si un travail tourne, une fois pour une décision présentée. Ces tours consomment du quota et ne donnent aucun accord.',
          'With chat open, Claude can present a decision while you are away. With a one-hour cache, chat can take more turns to keep the context cached: up to four while a job runs, one for a decision it has shown you. These turns use quota and never approve anything.',
        ),
      ),
      p(
        l(
          'Ce test de la version 0.2 utilise deux postes et un agent simulé. Il compte les reprises. Le coût en tokens dépend du travail qui suit.',
          'This version 0.2 test uses two devices and a scripted agent to count resumptions. The token cost depends on what the agent does next.',
        ),
      ),
      link('#remote-reply', l('Voir la réponse arriver', 'Watch a reply arrive'), 'play'),
      link(
        gh + '/blob/main/tests/remote-reply.mjs',
        l('Test sur deux postes', 'Two-device test'),
        'external',
      ),
    ),
    `<span id="archive-cost" data-guide-anchor></span>`,
    details(
      l('Archives · un correctif en 0.1', 'Archive · one fix in 0.1'),
      graph(k, true),
      p(
        l(
          'Mesures de la version 0.1, avant les sessions interactives. Même prix à corriger, même modèle et cache chaud. Les six essais ont produit le même code vérifié. Chaque paire compare Relais à Claude Code seul, en base 100.',
          'Measurements from version 0.1, before interactive agents. Same price fix, same model, warm cache. All six runs produced identical verified code. Each pair compares Relais with Claude Code alone, indexed to 100.',
        ),
      ),
      measured(k),
      p(
        l(
          'Tokens de toute la conversation, chat et accord compris. Sous chaque nombre, l’équivalent au tarif de l’API.',
          'Tokens for the whole conversation, chat and approval included. Under each number, the equivalent at API prices.',
        ),
      ),
      link('#express', l('Voir le parcours d’une correction express', 'Watch an express fix'), 'play'),
      `<span id="extra-turn" data-guide-anchor></span>`,
      note(
        l(
          'Un seul cas ne prédit pas ton quota. Sur un autre essai, la validation par message a porté le total à 40 265 tokens, contre 29 575 pour Claude Code seul.',
          'One case cannot predict your quota. In an earlier trial, a chat approval brought the total to 40,265 tokens against 29,575 for Claude Code alone.',
        ),
      ),
    ),
    details(
      l('Quand Relais peut réutiliser la correction', 'When Relais can reuse an edit'),
      p(
        l(
          'Sur un poste dédié, Relais peut inclure dans la conversation le fichier source que tu nommes. Il doit être suivi par Git, propre, non sensible, sans consigne locale applicable, faire au plus 1 800 octets et ne pas chevaucher un ticket actif. La modification doit s’appliquer à un seul endroit.',
          'On a dedicated machine, Relais may include the named source in the conversation. It must be tracked, clean, low-risk, at most 1,800 bytes, with no applicable local instructions or overlapping open work. The replacement must match once.',
        ),
      ),
      p(
        l(
          'Sinon, Relais peut faire un essai express distinct, puis passer aux outils sur le même ticket. Pour désactiver ces raccourcis sur le projet, utilise `claude-relais init --no-patch`.',
          'Otherwise, Relais can try a separate express patch and fall back to tools on the same ticket. Disable these shortcuts for the project with `claude-relais init --no-patch`.',
        ),
      ),
    ),
    details(
      l('Comparer les exécutants seuls', 'Compare implementation only'),
      graph(k),
      p(
        l(
          'Sur la version 0.1, trois petits cas synthétiques répétés trois fois. Les 36 exécutions ont passé les tests visibles et cachés. Cette comparaison exclut la conversation.',
          'Version 0.1 ran three small synthetic tasks, each repeated three times. All 36 runs passed visible and hidden checks. This comparison excludes the conversation.',
        ),
      ),
    ),
    link(
      k.prefix + l('proposal.fr.html#results', 'proposal.html?lang=en#results'),
      l('Simuler une journée de travail', 'Simulate a working day'),
    ),
    section(
      l('Combien coûtent les échanges entre agents ?', 'How much do agent messages cost?'),
      say(
        l(
          'Sur les tickets créés cette semaine, combien de questions et de reprises ? Combien de tokens après réponse, dont les lectures du cache ?',
          'For tickets created this week, how many questions and resumes were there? How many tokens did runs after a reply use, including cache reads?',
        ),
      ),
      p(
        l(
          'Dans **Consommation → Questions et reprises**, tu vois la première exécution après chaque réponse. Cela inclut son travail sur le code. Ces tokens figurent déjà dans le total.',
          'Under **Usage → Questions and resumes**, you see the first run after each reply, including the implementation work. Those tokens already count toward the total.',
        ),
      ),
      p(
        l(
          'Une notification, le compteur et la vérification d’une dépendance ne font aucun appel à Claude. Lorsque tu reparles à l’orchestrateur, il reçoit au plus dix lignes sur les sujets suivis. La suite du travail consomme le budget du ticket.',
          'Alerts, the counter and dependency checks make no Claude calls. When you next message the orchestrator, it receives up to ten lines about followed topics. Resuming work uses the ticket budget.',
        ),
      ),
      p(
        l(
          'Sur tes anciennes sessions, compte les requêtes qui envoient un message et celles qui suivent sa réception. Une même requête peut aussi lire du code ou écrire un test. Ne compte pas tous ses tokens comme une économie.',
          'In earlier sessions, count requests that send messages and those that follow receipt. The same request may also read code or write a test. Treating every token as a saving would overstate the benefit.',
        ),
      ),
      docs(
        l('development.md#mesure-locale-des-échanges', 'development.md#local-coordination-accounting'),
        l('Mesurer sur mes propres journaux', 'Measure my own logs'),
      ),
    ),
    docs(
      'benchmarks/README.md',
      l('Consulter le protocole et les résultats', 'Read the protocol and results'),
    ),
  );
}
