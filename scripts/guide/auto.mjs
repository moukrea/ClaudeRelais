import { usageData, usageLabels, usageRows } from './usages.mjs';
import { walk } from './walk.mjs';

// A list of tickets that goes on with nobody at the keyboard.
export function auto(k, page) {
  const { l, section, p, link, docs, terminal: sh, note, details, say, list, steps, choices } = k;
  const text = usageLabels(k);
  const rows = usageRows(usageData);
  const cost = (scenario) => rows.find((row) => row.scenario === scenario);
  const [shared, chat] = [cost('shared'), cost('backlog')];
  const usd = (side) => text.usd(side.closing.average);
  page(
    'auto',
    1,
    'play',
    l('Mode autonome', 'Autonomous mode'),
    l('Laisser une liste de tickets avancer seule', 'Let a list of tickets go on by itself'),
    l(
      'Tu lances tes tickets et tu pars. Ton poste les fait dans l’ordre, teste chacun et le livre selon tes règles. Rien de tout cela n’est actif au départ.',
      'You launch your tickets and leave. Your computer does them in order, tests each one and delivers it by your rules. None of this is on at first.',
    ),
    walk(k, 'auto'),
    section(
      l('Ce qui n’arrive jamais seul', 'What never happens by itself'),
      list(
        [
          l('Un départ que tu n’as pas demandé', 'A start you did not ask for'),
          l(
            'Seuls les tickets que tu lances partent. Un brouillon reste un brouillon.',
            'Only the tickets you launch start. A draft stays a draft.',
          ),
        ],
        [
          l('Un choix à ta place', 'A choice made for you'),
          l(
            'S’il manque une décision, l’agent pose sa question et libère sa place. Les autres tickets continuent.',
            'If a decision is missing, the agent asks and frees its place. The other tickets go on.',
          ),
        ],
        [
          l('Une dépense sans limite', 'Spending without a limit'),
          l(
            'Chaque départ réserve le budget du ticket. Une fois le montant du jour réservé, plus rien ne démarre.',
            'Each start sets aside the budget of the ticket. Once the amount of the day is set aside, nothing more starts.',
          ),
        ],
        [
          l('Un passage en force sur ta branche', 'Forcing its way into your branch'),
          l(
            'Si quelqu’un a poussé entre-temps, Relais reprend son travail et relance les tests. Il ne force jamais.',
            'If someone pushed in the meantime, Relais takes their work in and runs the tests again. It never forces a push.',
          ),
        ],
      ),
    ),
    section(
      l('Le régler, une fois par projet', 'Set it up, once per project'),
      steps(
        [
          l('Prépare le poste', 'Prepare the computer'),
          p(
            l(
              'Il faut Linux avec systemd, Bubblewrap et tmux. Ouvre `claude` une fois dans le dépôt : il demande si tu fais confiance à ce dossier, et Relais ne répond jamais à ta place. Sans personne devant, les agents ne peuvent pas non plus demander d’autorisation : passe le poste en mode dédié.',
              'You need Linux with systemd, Bubblewrap and tmux. Open `claude` once in the repository: it asks whether you trust this folder, and Relais never answers for you. With nobody there, agents cannot ask for permission either: put the computer in dedicated mode.',
            ),
          ),
          sh('claude-relais setup --dedicated --accept'),
          note(
            l(
              'Toutes les sessions Relais de ce poste agissent alors sans te demander. Choisis une machine ou un compte réservé à cet usage, sans accès sensible. `claude-relais setup --standard` revient en arrière.',
              'Every Relais session on this computer then acts without asking you. Pick a computer or an account kept for this, without sensitive access. `claude-relais setup --standard` goes back.',
            ),
            true,
          ),
        ],
        [
          l('Choisis jusqu’où il va', 'Choose how far it goes'),
          p(
            l(
              'Dans le dépôt, avec ta commande de test. Commence par le premier niveau et avance quand tu as confiance.',
              'In the repository, with your own test command. Start with the first level and move on once you trust it.',
            ),
          ),
          choices(l('Niveau d’autonomie', 'Level of autonomy'), [
            [
              l('Tu valides', 'You approve'),
              p(
                l(
                  'Les tickets sont faits et testés seuls. Chacun attend ton accord. Rien ne quitte ce poste.',
                  'Tickets are done and tested alone. Each one waits for your approval. Nothing leaves this computer.',
                ),
              ),
              sh(
                "claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6\nclaude-relais verify",
              ),
              p(
                l(
                  'Après cinq décisions en attente, plus rien ne démarre. Pour une longue liste, relève ce seuil avec `claude-relais tune --max-decisions 20`.',
                  'After five pending decisions nothing else starts. For a long list, raise that threshold with `claude-relais tune --max-decisions 20`.',
                ),
              ),
            ],
            [
              l('Les tests valident', 'The tests approve'),
              p(
                l(
                  'Ce qui passe les tests est poussé sur la branche de base. Seuls les doutes t’attendent.',
                  'What passes the tests is pushed to the base branch. Only doubts wait for you.',
                ),
              ),
              sh(
                "claude-relais init --check 'npm test' --auto-start --day-budget 20 --budget 6 --merge push\nclaude-relais admin update-project boutique --approval checks\nclaude-relais verify",
              ),
              p(
                l(
                  'Le dépôt doit avoir un `origin` où ce poste peut pousser. Tes tests deviennent la seule barrière : assure-toi qu’ils couvrent ce qui compte.',
                  'The repository needs an `origin` this computer can push to. Your tests become the only barrier: make sure they cover what matters.',
                ),
              ),
            ],
            [
              l('Et il déploie', 'And it deploys'),
              p(
                l(
                  'Après la fusion, Relais lance ta commande sur une copie propre de la branche. Installe donc les paquets dans la commande.',
                  'After the merge, Relais runs your command on a clean copy of the branch. So install the packages in the command.',
                ),
              ),
              sh("claude-relais init --deploy 'npm ci && npm run deploy' --accept"),
              p(
                l(
                  'Elle s’exécute avec tes accès, hors de l’isolation, en plus des réglages précédents. Si elle échoue, le ticket s’arrête avec la fin du journal.',
                  'It runs with your own access, outside the isolation, on top of the previous settings. If it fails, the ticket stops with the end of the log.',
                ),
              ),
            ],
          ]),
          p(
            l(
              '`verify` lance les tests sur la version de base, sans modèle. Corrige tout ce qui est rouge avant de continuer.',
              '`verify` runs the tests on the base version, without a model. Fix anything red before going on.',
            ),
          ),
        ],
        [
          l('Démarre le service', 'Start the service'),
          p(
            l(
              'Il lance les tickets même quand aucune conversation n’est ouverte. La seconde ligne le garde actif après ta déconnexion. Avec Jaunt, `claude-relais service tabs` ouvre chaque agent dans son propre onglet.',
              'It starts the tickets even when no conversation is open. The second line keeps it running after you log out. With Jaunt, `claude-relais service tabs` opens each agent in a tab of its own.',
            ),
          ),
          sh('claude-relais service install\nloginctl enable-linger\nclaude-relais service status'),
        ],
        [
          l('Lance ta liste', 'Launch your list'),
          p(
            l(
              'Dans la conversation, à partir de ta liste. Ou au terminal, pour tous tes tickets du projet.',
              'In the conversation, from your list. Or in the terminal, for all your tickets in the project.',
            ),
          ),
          say(
            l(
              'Fais des tickets de cette liste et lance-les.',
              'Turn this list into tickets and launch them.',
            ),
          ),
          sh('claude-relais launch --all'),
        ],
      ),
    ),
    section(
      l('Suivre la file', 'Follow the queue'),
      sh('claude-relais status --plan'),
      list(
        [
          l('Prochain', 'Next'),
          l(
            'Rien ne le retient. Il part dès qu’une place est libre.',
            'Nothing holds it. It starts as soon as a place is free.',
          ),
        ],
        [
          l('Attend · mêmes fichiers', 'Waits · same files'),
          l(
            'Un ticket plus haut change les mêmes fichiers. Ils passent l’un après l’autre, ou sont livrés ensemble : voir plus bas.',
            'A ticket above changes the same files. They go one after the other, or land together: see below.',
          ),
        ],
        [
          l('Attend · après R-…', 'Waits · after R-…'),
          l(
            'Il dépend d’un ticket qui n’est pas encore livré.',
            'It depends on a ticket that is not delivered yet.',
          ),
        ],
        [
          l('Attend · pas avant…', 'Waits · not before…'),
          l(
            'Tu lui as donné une heure, avec `--not-before 02:00`.',
            'You gave it a time, with `--not-before 02:00`.',
          ),
        ],
        [
          l('En cours', 'Runs'),
          l('Avec le nom du poste qui s’en occupe.', 'With the name of the computer that does it.'),
        ],
        [
          l('… est resté sans réponse', '… gave no answer'),
          l(
            'Un test n’a pas pu répondre. Relais le rejoue plus tard, sans appeler de modèle.',
            'A test could not answer. Relais plays it again later, without calling a model.',
          ),
        ],
        [
          l('Attend · À répondre', 'Waits · Needs a reply'),
          l('L’agent t’a posé une question.', 'The agent has asked you a question.'),
        ],
      ),
      p(
        l(
          'L’ordre : d’abord le travail en cours à reprendre ou à relire, puis tes tickets avant ceux proposés à tous, puis la priorité, puis l’ancienneté. Un ticket urgent prête sa priorité à ceux dont il dépend.',
          'The order: first the work under way, to take up again or to review, then your tickets before those offered to everyone, then priority, then age. An urgent ticket lends its priority to those it depends on.',
        ),
      ),
    ),
    section(
      l('Ce qui t’attend au retour', 'What waits for you when you are back'),
      p(
        l(
          'Une question, une livraison à valider si tu as gardé cette règle, des tests encore rouges après deux corrections, une relecture refusée deux fois, un budget de ticket épuisé, une fusion ou un déploiement refusé.',
          'A question, a delivery to approve if you kept that rule, tests still red after two fixes, a review refused twice, a ticket budget used up, a merge or a deployment that was refused.',
        ),
      ),
      p(
        l(
          'Réponds dans le tableau de bord, dans la conversation ou avec `claude-relais inbox` : le ticket reprend où il en était. Avec `claude-relais answer`, ajoute `--start`.',
          'Answer on the dashboard, in the conversation or with `claude-relais inbox`: the ticket goes on where it stopped. With `claude-relais answer`, add `--start`.',
        ),
      ),
      note(
        l(
          'Quand seul le service tourne, aucune alerte ne sonne. Passe voir le tableau de bord ou `status --plan`.',
          'When only the service runs, no alert rings. Look at the dashboard or at `status --plan`.',
        ),
        true,
      ),
    ),
    section(
      l('Les limites', 'The limits'),
      list(
        [
          l('Par ticket', 'Per ticket'),
          l(
            '12 $ au départ. `claude-relais init --budget 6`. Une requête en cours peut le dépasser un peu.',
            '$12 at first. `claude-relais init --budget 6`. A request in progress can go slightly over.',
          ),
        ],
        [
          l('Par jour', 'Per day'),
          l(
            'À toi de le fixer, pour un projet sur un poste. Avec 20 $ par jour, il y a de la place pour trois tickets à 6 $ en même temps.',
            'Yours to set, for one project on one computer. With $20 a day, there is room for three tickets at $6 at the same time.',
          ),
        ],
        [
          l('Tickets à la fois', 'Tickets at once'),
          l(
            'Un seul au départ, pour toute l’équipe. `claude-relais admin update-project boutique --parallel 3`, jusqu’à 8.',
            'One at first, for the whole team. `claude-relais admin update-project shop --parallel 3`, up to 8.',
          ),
        ],
        [
          l('Sessions par poste', 'Sessions per computer'),
          l(
            'Trois au départ. `claude-relais tune --max-runs 6`, jusqu’à 16.',
            'Three at first. `claude-relais tune --max-runs 6`, up to 16.',
          ),
        ],
        [
          l('Poste saturé', 'Saturated computer'),
          l(
            'Sans processeur libre ou à court de mémoire, aucun nouveau ticket ne démarre. Ceux en cours continuent. `claude-relais tune --max-pressure 90` change la limite, 60 % du temps au départ.',
            'With no processor to spare, or short of memory, no new ticket starts. Those under way go on. `claude-relais tune --max-pressure 90` changes the limit, 60% of the time at first.',
          ),
        ],
        [
          l('Quota de Claude', 'Claude quota'),
          l(
            'Quand il est épuisé, rien ne démarre avant sa remise à zéro, ou avant que tu passes sur un autre compte. Le ticket coupé reprend ensuite dans sa session.',
            'When it runs out, nothing starts until it resets, or until you sign in to another account. The ticket that was cut then goes on in its session.',
          ),
        ],
      ),
    ),
    section(
      l('Arrêter', 'Stop it'),
      list(
        [
          l('Un ticket', 'One ticket'),
          l(
            '`claude-relais stop ID`, ou `claude-relais launch ID --off` s’il n’a pas commencé.',
            '`claude-relais stop ID`, or `claude-relais launch ID --off` if it has not begun.',
          ),
        ],
        [
          l('Tout, pour un moment', 'Everything, for a while'),
          l(
            '`claude-relais admin pause`. Rien ne démarre ni ne reprend, sur aucun poste. Une session déjà ouverte finit son travail, livraison comprise. `--off` lève la pause.',
            '`claude-relais admin pause`. Nothing starts or resumes, on any computer. A session already open finishes its work, delivery included. `--off` lifts the pause.',
          ),
        ],
        [l('Ce projet', 'This project'), '`claude-relais init --no-auto-start`'],
        [l('Ce poste', 'This computer'), '`claude-relais service remove`'],
        [
          l('Valider soi-même', 'Approve yourself again'),
          l(
            '`claude-relais admin update-project boutique --approval person`',
            '`claude-relais admin update-project shop --approval person`',
          ),
        ],
      ),
    ),
    section(
      l('À plusieurs', 'With several people'),
      p(
        l(
          'Avec le service partagé, un responsable propose des tickets à tous. Le premier poste libre prend chacun d’eux.',
          'With the shared service, a manager offers tickets to everyone. The first free computer takes each of them.',
        ),
      ),
      link(
        '#list',
        l('Partager une liste entre plusieurs postes', 'Share a list between computers'),
        'people',
      ),
    ),
    section(
      l('Et le coût ?', 'What about the cost?'),
      shared && chat
        ? p(
            l(
              `Treize changements laissés à deux postes, à l’effort ${shared.effort} : ${usd(shared.relais)} avec Relais, qui les a regroupés en deux tickets, contre ${usd(shared.plain)} avec une session de Claude Code pour chacun. Demandés d’un coup dans une conversation que tu suis, à l’effort ${chat.effort}, ils coûtent ${usd(chat.relais)}. Une liste libère ton temps. Ce n’est pas la façon la moins chère de travailler.`,
              `Thirteen changes left to two computers, at ${shared.effort} effort: ${usd(shared.relais)} with Relais, which grouped them into two tickets, against ${usd(shared.plain)} with a Claude Code session for each. Asked for at once in a conversation you follow, at ${chat.effort} effort, they cost ${usd(chat.relais)}. A list frees your time. It is not the cheapest way to work.`,
            ),
          )
        : '',
      p(
        l(
          'Chaque ticket est une session qui relit le projet. Garde dans un même ticket ce qui touche les mêmes fichiers. Relais le fait quand tu lui donnes une liste.',
          'Each ticket is a session that reads the project again. Keep in one ticket what touches the same files. Relais does so when you give it a list.',
        ),
      ),
      link('#savings', l('Voir toutes les mesures', 'See every measurement'), 'chart'),
    ),
    details(
      l('Livrer par une demande de fusion', 'Deliver through a merge request'),
      p(
        l(
          'Sur GitHub ou GitLab, Relais peut ouvrir la demande, attendre que la CI passe, puis la fusionner. Il la surveille pendant deux heures.',
          'On GitHub or GitLab, Relais can open the request, wait for CI to pass, then merge it. It watches the request for two hours.',
        ),
      ),
      sh('claude-relais init --delivery github --merge squash'),
      p(
        l(
          'Il faut `gh` ou `glab`, déjà connecté. Avec `--merge person`, tu fusionnes toi-même et la liste suit.',
          'This takes `gh` or `glab`, already signed in. With `--merge person`, you merge yourself and the list follows.',
        ),
      ),
    ),
    details(
      l('Un seul long contrôle pour plusieurs tickets', 'One long check for several tickets'),
      p(
        l(
          'Donne un contrôle rapide à chaque ticket, et garde la suite complète pour la livraison.',
          'Give each ticket a quick check, and keep the whole suite for the delivery.',
        ),
      ),
      sh("claude-relais init --check 'node --test {tests}' --regression 'node --test'"),
      p(
        l(
          'Les tickets qui touchent les mêmes fichiers s’enchaînent alors, par deux ou trois. Chacun part du travail du précédent dès que celui-ci est prêt. La suite complète, la fusion et le déploiement ne viennent qu’une fois pour tous.',
          'Tickets that touch the same files then follow each other, by two or three. Each starts from the work of the one before as soon as that is ready. The whole suite, the merge and the deployment come once for all of them.',
        ),
      ),
      p(
        l(
          'Si la suite échoue encore après deux corrections, le dernier ticket s’arrête et les autres sont livrés sans lui. `claude-relais init --chain 1` livre chaque ticket à part.',
          'If the suite still fails after two fixes, the last ticket stops and the others are delivered without it. `claude-relais init --chain 1` has each ticket land by itself.',
        ),
      ),
    ),
    docs(
      l('guide.md#6-laisser-un-projet-avancer-seul', 'guide.md#6-let-a-project-run-on-its-own'),
      l('Toutes les règles du mode autonome', 'Every rule of the autonomous mode'),
    ),
  );
}
