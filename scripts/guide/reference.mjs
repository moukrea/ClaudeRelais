import { icon, esc, gh } from './kit.mjs';
export function reference(k, page) {
  const { l, en, section, p, link, docs, terminal: sh, note, details, copy } = k;
  const groups = [
    [
      l('Démarrer', 'Start'),
      [
        ['claude-relais', l('Ouvrir l’orchestrateur ici', 'Open the orchestrator here')],
        ['claude-relais -c', l('Reprendre le dernier sujet', 'Resume the latest topic')],
        [
          'claude-relais where',
          l('Vérifier le contexte sans appeler Claude', 'Check context without calling Claude'),
        ],
        ['claude-relais --dry-run', l('Prévisualiser la session', 'Preview the session')],
        [
          'claude-relais init --space Studio',
          l('Lier le dossier parent hors Git', 'Link a parent folder outside Git'),
        ],
        ["claude-relais init --check 'node --test'", l('Lier un dépôt Node', 'Link a Node repository')],
        ['claude-relais verify', l('Exécuter les contrôles sans modèle', 'Run checks without a model')],
        [
          'claude-relais guide --open' + (en ? ' --lang en' : ' --lang fr'),
          l('Ouvrir ce guide', 'Open this guide'),
        ],
      ],
    ],
    [
      l('Conversations', 'Conversations'),
      [
        ['claude-relais --name panier', l('Créer un sujet nommé', 'Start a named topic')],
        ['claude-relais -c --name panier', l('Retrouver ce sujet', 'Resume that topic')],
        ['claude-relais --name panier --fresh', l('Repartir de la note', 'Start fresh with the note')],
        ['claude-relais topics', l('Voir les sujets disponibles', 'List local topics')],
        [
          'claude-relais --no-delegate',
          l('Discuter sans lancer de ticket', 'Chat without starting a ticket'),
        ],
        ['claude-relais --direct', l('Discuter sans outils de tickets', 'Chat without ticket tools')],
        [
          'claude-relais --full',
          l('Garder les intégrations Claude habituelles', 'Keep your usual Claude integrations'),
        ],
      ],
    ],
    [
      l('Tickets', 'Tickets'),
      [
        ['claude-relais dashboard --open', l('Afficher le tableau privé', 'Open the private dashboard')],
        ['claude-relais dashboard --global --open', l('Voir tout le profil', 'Show the full profile')],
        ['claude-relais status --all', l('Inclure les tickets terminés', 'Include closed tickets')],
        [
          'claude-relais inbox',
          l(
            'Voir la file et répondre à une question sans modèle',
            'View the queue and answer a question without a model',
          ),
        ],
        ['claude-relais show ID', l('Lire un ticket', 'Read a ticket')],
        ['claude-relais go ID --dry-run', l('Simuler un lancement', 'Preview a ticket run')],
        [
          'claude-relais launch --all',
          l(
            'Demander le départ de tes tickets, et de ceux proposés à tous si tu gères le projet',
            'Ask for the start of your tickets, and of those offered to everyone if you manage the project',
          ),
        ],
        [
          'claude-relais status --plan',
          l(
            'Voir à qui le tour et ce que chacun attend',
            'See whose turn it is and what each waits for',
          ),
        ],
        [
          'claude-relais service status',
          l('Voir ce que ce poste démarre seul', 'See what this device starts alone'),
        ],
        [
          'claude-relais go ID --budget 0.50',
          l('Exécuter avec un budget en dollars API', 'Run with an API dollar budget'),
        ],
        ['claude-relais diff ID', l('Examiner le changement local', 'Inspect local changes')],
        [
          'claude-relais media ID',
          l(
            'Enregistrer les images et le son d’une question',
            'Save the images and sound of a question',
          ),
        ],
        [
          'claude-relais usage --relais --days 7',
          l('Mesurer les sessions du poste', 'Measure sessions on this machine'),
        ],
        ['claude-relais stats --days 7', l('Mesurer les tickets', 'Measure tickets')],
      ],
    ],
    [
      l('Comptes et accès', 'Accounts and access'),
      [
        ['claude-relais whoami', l('Vérifier son identité', 'Check your identity')],
        ['claude-relais profiles', l('Lister les profils du poste', 'List device profiles')],
        ['claude-relais projects', l('Voir les projets accessibles', 'List accessible projects')],
        [
          'claude-relais profile use local',
          l('Choisir le profil local par défaut', 'Default to the local profile'),
        ],
        [
          'claude-relais profile pin equipe',
          l('Retenir le profil à cette racine liée', 'Remember a profile at this linked root'),
        ],
        [
          'claude-relais profile unpin',
          l('Oublier le choix de cette racine', 'Remove the preference for this root'),
        ],
        ['claude-relais admin members boutique', l('Lister les rôles du projet', 'List project roles')],
        ['claude-relais admin accounts', l('Lister les comptes actifs', 'List active accounts')],
        ['claude-relais admin devices', l('Lister les accès actifs', 'List active credentials')],
        [
          'claude-relais admin remove-account lea',
          l('Prévisualiser un retrait', 'Preview account removal'),
        ],
        [
          'claude-relais admin update-project boutique --questions 10',
          l('Régler le nombre de questions par ticket', 'Set how many questions a ticket may ask'),
        ],
        [
          'claude-relais admin pause',
          l(
            'Retenir tout lancement et toute reprise, `--off` pour lever',
            'Hold every launch and resumption, `--off` to lift',
          ),
        ],
        [
          'claude-relais admin log',
          l('Voir les opérations administratives', 'Inspect the administrative log'),
        ],
      ],
    ],
  ];
  page(
    'help',
    3,
    'help',
    l('Dépannage', 'Troubleshooting'),
    l('Quand quelque chose bloque', 'When something gets stuck'),
    l(
      'Commence par le profil et le chemin. Ces commandes n’appellent aucun modèle.',
      'Check your profile and path first. These commands do not call a model.',
    ),

    k.say(
      l(
        'Vérifie le projet, mon rôle et les contrôles de ce dossier.',
        'Check this folder’s project, my role and the configured checks.',
      ),
    ),
    details(
      l('Si la conversation ne démarre pas', 'If the conversation won’t start'),
      sh('claude-relais doctor\nclaude-relais where\nclaude-relais whoami'),
    ),
    details(
      l('Changer de langue ou de thème', 'Change language or theme'),
      p(
        l(
          'Le guide et le tableau suivent la langue du navigateur et le thème du système. Ils utilisent l’anglais et le thème sombre si les préférences sont indisponibles. Change le réglage en haut du guide ou dans les paramètres du tableau. Choisis Système pour suivre de nouveau l’appareil.',
          'The guide and dashboard follow the browser language and system theme. Both use English and dark as fallbacks. Change them in the guide header or dashboard settings. Choose System to follow this device again.',
        ),
      ),
      p(
        l(
          'Le terminal utilise la langue du système. `--lang fr` ou `--lang en` s’applique à un lancement. `RELAIS_LANG` peut fixer une préférence persistante.',
          'The terminal follows the system language. `--lang en` or `--lang fr` overrides one launch. Set `RELAIS_LANG` for a lasting preference.',
        ),
      ),
    ),

    details(
      l('Commande introuvable', 'Command not found'),
      p(
        l(
          'Ajoute `~/.local/bin` au PATH de ton shell puis rouvre le terminal. Si nécessaire, relance la commande d’installation.',
          'Add `~/.local/bin` to your shell PATH and restart the terminal. If needed, run the install command again.',
        ),
      ),
      sh('export PATH="$HOME/.local/bin:$PATH"\ncommand -v claude-relais'),
    ),
    details(
      l('Aucun projet ou mauvais espace', 'No project or wrong workspace'),
      p(
        l(
          'Vérifie le profil actif et les projets accessibles avec `projects`. Si le projet existe, lie son clone à son identifiant sur ce poste. Si plusieurs espaces sont possibles, initialise le parent ou ouvre directement le projet.',
          'Check the active profile and inspect `projects`. For an existing project, bind its local clone using the same ID. When several spaces match, link the parent explicitly or open the project.',
        ),
      ),
      link('#space', l('Revoir les liaisons', 'Check bindings')),
    ),
    details(
      l('Le tableau est vide ou le code a expiré', 'Empty dashboard or expired code'),
      p(
        l(
          'Vérifie les filtres et le profil. Le code web ne fonctionne qu’une fois et pendant cinq minutes. Sur un poste connecté, génère un nouveau code. Un lecteur web le demande à l’administrateur.',
          'Check filters and profile. A web code works once within five minutes. Generate another from an enrolled machine. Browser-only readers ask the administrator.',
        ),
      ),
      sh('claude-relais web-code'),
    ),
    details(
      l('Je ne trouve pas la session de l’agent', 'I can’t find the agent session'),
      p(
        l(
          'Ouvre `claude-relais` directement dans un onglet Jaunt. Vérifie que le poste autorise l’ouverture d’onglets. Ce droit se règle dans Jaunt, même en mode dédié. Hors Jaunt, installe tmux. Les onglets se ferment quand l’agent finit ou pose une question.',
          'Open `claude-relais` directly in a Jaunt tab. Check that the host allows opening shells. This Jaunt permission applies even in dedicated mode. Outside Jaunt, install tmux. Tabs close when agents finish or stop to ask a question.',
        ),
      ),
      k.say(l('Ouvre la session de l’agent.', 'Open the agent terminal.')),
      sh('tmux -L claude-relais list-sessions', l('Sessions tmux en cours', 'Current tmux sessions')),
      link('#question-window', l('Répondre à une question', 'Reply to a question')),
    ),

    details(
      l('Le ticket ne démarre pas', 'The ticket will not start'),
      p(
        l(
          'Vérifie la recette, le rôle, les dépendances, le budget et la prise. Un dépôt sans commit ou sans preuve ne peut pas exécuter un ticket. Cinq décisions en attente peuvent bloquer les nouveaux départs.',
          'Check project commands, role, dependencies, budget and claim. A repository needs a commit and a check command to run tickets. Five pending decisions can block new starts.',
        ),
      ),
      k.say(
        l(
          'Que manque-t-il pour lancer ce ticket ? Vérifie les dépendances et les décisions en attente.',
          'What is blocking this ticket? Check dependencies and pending decisions.',
        ),
      ),
    ),
    details(
      l('Les tests ne trouvent pas leurs dépendances', 'The checks cannot find dependencies'),
      p(
        l(
          'Installe les dépendances du projet. Si elles sont approuvées, monte-les en lecture seule et vérifie à nouveau.',
          'Install project dependencies. If approved, mount them read-only and rerun verification.',
        ),
      ),
      sh('claude-relais init --deps node_modules\nclaude-relais verify'),
      docs(
        l('guide.md#dépendances-locales-en-lecture-seule', 'guide.md#read-only-local-dependencies'),
        l('Voir les limites du montage', 'Read about mount restrictions'),
      ),
    ),
    details(
      l('Le chat refuse mon accord', 'The chat rejected my approval'),
      p(
        l(
          'Demande le détail d’un seul ticket. Vérifie la dernière version, puis réponds directement. Si le diff est trop long ou le poste différent, relis-le sur la machine détentrice.',
          'Ask for a single ticket. Check its latest version, then reply directly. For a large diff or a different device, review on the owning machine.',
        ),
      ),
      link('#review', l('Relire et livrer', 'Review and deliver')),
    ),
    details(
      l('Ma branche n’a pas changé', 'My branch has not changed'),
      p(
        l(
          'Le mode local livre sur une branche d’intégration. Examine-la dans le projet concerné avant de décider de la fusion.',
          'Local delivery updates an integration branch. Review it in your project before deciding when to merge.',
        ),
      ),
      sh('git diff HEAD...relais/boutique/integration'),
    ),
    details(
      l('Le problème persiste', 'I still need help'),
      p(
        l(
          'Signale la version, le système, la commande expurgée et le résultat attendu. Le dépôt est public. Garde les jetons, journaux bruts, tickets privés et adresses de connexion pour toi.',
          'Include the version, system, redacted command and expected result. The repository is public. Omit tokens, raw logs, private tickets and sign-in addresses.',
        ),
      ),
      link(gh + '/issues', l('Voir les problèmes signalés', 'GitHub issues'), 'external'),
    ),
  );
  const catalog = groups
    .map(([title, rows]) =>
      section(
        title,
        `<div class="catalog">${rows.map(([command, description]) => `<div class="commandRow"><div><strong>${esc(description)}</strong><code>${esc(k.example(command))}</code></div>${copy(l('Copier la commande', 'Copy command'))}</div>`).join('')}</div>`,
      ),
    )
    .join('');
  page(
    'commands',
    -1,
    'terminal',
    l('Commandes', 'Commands'),
    l('Les commandes utiles', 'Command reference'),
    l(
      'La conversation suffit au quotidien. Retrouve ici les commandes de contrôle. Remplace `ID` par le numéro de ton ticket.',
      'Use the chat for daily work. These commands give you direct control. Replace `ID` with your ticket number.',
    ),
    `<div class="filterInput">${icon('search')}<input type="search" id="filterCommands" placeholder="${l('Filtrer les commandes…', 'Filter commands…')}" aria-label="${l('Filtrer les commandes', 'Filter commands')}"></div>`,
    `<div id="catalog">${catalog}</div><p id="noCommand" hidden role="status">${l('Aucune commande ne correspond.', 'No commands found.')}</p>`,
    note(
      l(
        '`--dry-run` simule. `--no-run` crée un ticket sans exécution. Le budget par ticket exclut la conversation et peut être dépassé au dernier tour.',
        '`--dry-run` previews a job. `--no-run` saves a ticket without starting. Ticket budgets exclude the conversation and can be exceeded on the last turn.',
      ),
    ),
    docs('guide.md', l('Guide technique complet', 'Full technical guide')),
    docs('api.md', l('API HTTP pour les scripts', 'HTTP API for scripts')),
  );
}
