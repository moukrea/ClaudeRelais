// Relais on a single computer: what stays there, and how to keep it safe.
export function local(k, page) {
  const { l, section, p, link, docs, terminal: sh, note, details, list, steps } = k;
  const state = '~/.local/state/claude-relais';
  page(
    'local',
    0,
    'monitor',
    l('Un seul poste', 'One computer only'),
    l('Utiliser Relais sur ton poste, sans serveur', 'Use Relais on your computer, without a server'),
    l(
      'C’est le mode de départ. Pas de compte à créer, pas de service à déployer : tes tickets sont dans un fichier sur ton ordinateur.',
      'This is how Relais starts. There is no account to create and no service to deploy: your tickets live in a file on your computer.',
    ),
    sh('claude-relais where'),
    p(
      l(
        'La première ligne doit dire `profil local`. Il n’y a rien d’autre à régler : lie ton dépôt et commence.',
        'The first line must say `profile local`. There is nothing else to set: link your repository and start.',
      ),
    ),
    `<div class="after">${link('#space', l('Lier mon dépôt', 'Link my repository'), 'layers')}${link('#chat', l('Commencer à travailler', 'Start working'), 'chat')}</div>`,
    section(
      l('Ce qui reste ici, ce qui sort', 'What stays here, what leaves'),
      list(
        [
          l('Tickets, réponses et coûts', 'Tickets, answers and costs'),
          l(
            `Ils restent ici, dans \`${state}\`. Seul ton compte utilisateur peut les lire.`,
            `They stay here, in \`${state}\`. Only your user account can read them.`,
          ),
        ],
        [
          l('Code', 'Code'),
          l(
            'Il reste dans ton clone et dans les copies créées pour les tickets. Par défaut, rien n’est poussé.',
            'It stays in your clone and in the copies made for tickets. By default nothing is pushed.',
          ),
        ],
        [
          'Claude Code',
          l(
            'Ses requêtes partent vers Anthropic, comme avec `claude`.',
            'Its requests go to Anthropic, as with `claude`.',
          ),
        ],
        [
          l('Hébergeur Git', 'Git host'),
          l(
            'Contacté seulement si tu choisis `--merge push` ou `--delivery github`.',
            'Contacted only if you choose `--merge push` or `--delivery github`.',
          ),
        ],
        [
          l('Mises à jour', 'Updates'),
          l(
            '`claude-relais update` demande la dernière version à GitHub. La fenêtre `claude-relais-app` le fait toutes les heures. Tu peux couper ce contrôle dans ses réglages.',
            '`claude-relais update` asks GitHub for the latest version. The `claude-relais-app` window does so every hour. You can turn that off in its settings.',
          ),
        ],
      ),
    ),
    section(
      l('Ouvrir le tableau de bord', 'Open the dashboard'),
      sh('claude-relais dashboard --open'),
      p(
        l(
          'Il s’ouvre à l’adresse `http://127.0.0.1:8788`, sur cet ordinateur uniquement, jusqu’à Ctrl+C. Un téléphone ou un autre poste ne peut pas s’y connecter.',
          'It opens at `http://127.0.0.1:8788`, on this computer only, until you press Ctrl+C. A phone or another computer cannot connect to it.',
        ),
      ),
      link('#tickets', l('Suivre les tickets', 'Track tickets')),
    ),
    section(
      l('Travailler sans personne au clavier', 'Work with nobody at the keyboard'),
      p(
        l(
          'Le mode autonome marche aussi sur un seul poste, sans serveur. Tu lances une liste de tickets et ils avancent dans l’ordre.',
          'The autonomous mode also works on a single computer, without a server. You launch a list of tickets and they go on in order.',
        ),
      ),
      link('#auto', l('Régler le mode autonome', 'Set up the autonomous mode'), 'play'),
    ),
    section(
      l('Sauvegarder', 'Back up'),
      sh('claude-relais store backup ~/relais.sqlite --profile local'),
      p(
        l(
          'La sauvegarde marche même quand Relais travaille et n’écrase jamais un fichier. Elle contient les tickets, les réponses et les images. Elle ne contient ni le code, ni les réglages des projets.',
          'The backup works even while Relais is busy and never overwrites a file. It holds the tickets, answers and images. It holds neither the code nor the project settings.',
        ),
      ),
      details(
        l('Restaurer ou changer d’ordinateur', 'Restore or change computer'),
        steps(
          [
            l('Termine les tickets en cours', 'Finish the tickets in progress'),
            p(
              l(
                'Un ticket en cours reste attaché à l’ancien poste. Livre-le ou libère-le avec `claude-relais release ID`.',
                'A ticket in progress stays tied to the old computer. Deliver it or free it with `claude-relais release ID`.',
              ),
            ),
          ],
          [
            l('Installe Relais sur le nouveau poste', 'Install Relais on the new computer'),
            p(
              l(
                'Copie la sauvegarde avant d’y lancer Relais. S’il a déjà tourné, retire d’abord `profile.json` et les fichiers `store.sqlite` de ce dossier.',
                'Copy the backup before running Relais there. If it has already run, first remove `profile.json` and the `store.sqlite` files from this folder.',
              ),
            ),
            sh(
              `mkdir -p ${state}/profiles/local\ncp ~/relais.sqlite ${state}/profiles/local/store.sqlite\nclaude-relais status --global --all`,
            ),
          ],
          [
            l('Lie à nouveau tes dépôts', 'Link your repositories again'),
            p(
              l(
                'Les liaisons et les contrôles sont propres à chaque poste.',
                'Links and checks belong to each computer.',
              ),
            ),
            sh("claude-relais init --project boutique --check 'node --test'"),
          ],
        ),
      ),
    ),
    note(
      l(
        'Inviter quelqu’un ou suivre les mêmes tickets sur un second ordinateur demande le service partagé. Tu pourras y copier tes tickets locaux plus tard.',
        'Inviting someone or following the same tickets on a second computer takes the shared service. You can copy your local tickets to it later.',
      ),
    ),
    `<div class="after">${link('#storage', l('Local ou partagé', 'Local or shared'), 'layers')}${link('#cloud', l('Déployer sur Cloudflare', 'Deploy on Cloudflare'), 'cloud')}${docs(
      l('guide.md#rester-sur-un-seul-poste', 'guide.md#use-it-on-one-machine-only'),
      l('Détails techniques', 'Technical details'),
    )}</div>`,
  );
}
