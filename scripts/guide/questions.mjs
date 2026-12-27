import { icon } from './kit.mjs';
import { walk } from './walk.mjs';

export function questions(k, page) {
  const { l, link, details, list, p, section, say } = k;
  const channel = (id, shape, title, text) =>
    `<div id="question-${id}" class="channel-row" data-guide-anchor><span>${icon(shape, 19)}</span><div><h3>${title}</h3>${p(text)}</div></div>`;
  page(
    'questions',
    1,
    'point',
    l('Questions des agents', 'Agent questions'),
    l('Comment arrive une question ?', 'How does a question reach me?'),
    l(
      'Quand la conversation fait le travail, elle te pose ses questions dans le chat. Un agent en arrière-plan ouvre la fenêtre **Questions** sur ton bureau. Choisis une option ou écris ta réponse. L’agent s’arrête pendant l’attente.',
      'When the conversation does the work, it asks its questions in the chat. A background agent opens the **Questions** window on your desktop. Pick an option or write your own answer. The agent stops while it waits.',
    ),
    `<span id="overnight" data-guide-anchor></span>`,
    walk(k, 'question', 'remote-reply'),
    `<div class="after">${link('#question-device', l('Répondre depuis un autre poste', 'Reply on another device'), 'monitor')}${link('#question-inbox', l('Répondre dans le tableau de bord', 'Answer on the dashboard'), 'inbox')}</div>`,
    `<span id="question-routes" data-guide-anchor></span>`,
    section(
      l('Où répondre ?', 'Where can I reply?'),
      channel(
        'window',
        'point',
        l('Dans la fenêtre Questions', 'In the Questions window'),
        l(
          'Vérifie le projet et le ticket, puis utilise **Répondre et reprendre**. Le poste d’origine reprend uniquement ce ticket. **Envoyer la réponse** enregistre ton choix quand la reprise appartient au titulaire. Tu peux changer de ticket sans perdre ton brouillon.',
          'Check the project and ticket, then choose **Reply and resume**. The original device resumes only that ticket. **Send answer** saves your decision when the holder must resume. Switch tickets without losing a draft.',
        ),
      ),
      channel(
        'chat',
        'chat',
        l('Dans le chat ou le terminal', 'In chat or the terminal'),
        l(
          'Sans interface graphique, la question et ses choix apparaissent dans le terminal. Réponds dans le chat en précisant le sujet. Si le chat vient de présenter une seule question, un numéro suffit pendant 15 minutes tant que le ticket reste inchangé.',
          'Without a desktop the terminal displays the question and its options. Reply in chat with the topic name. If chat just showed a single question, a number works for 15 minutes while the ticket is unchanged.',
        ),
      ),
      channel(
        'background',
        'clock',
        l('En arrière-plan', 'In the background'),
        l(
          'Une seule alerte arrive même si plusieurs chats suivent le projet. Un petit service local reçoit les changements et vérifie le budget à la reprise. Aucun modèle ne demande régulièrement si tu as répondu. Pour une question déjà en attente, il peut rester actif après la fermeture du chat.',
          'One alert arrives even if several chats follow the project. A local helper receives changes and checks the budget before resuming. No model asks for updates on a timer. If a question is already pending, the helper can stay available after chat closes.',
        ),
      ),
      channel(
        'device',
        'monitor',
        l('Sur un autre poste', 'On another device'),
        l(
          'Avec le même compte et le même service partagé, ouvre `claude-relais` dans le projet ou son espace. Tu peux répondre ici. Le code reprend sur le poste d’origine. S’il est éteint, rouvre Relais à son retour.',
          'With the same account and shared service, open `claude-relais` in the project or workspace. Reply there. Work resumes on the original device. If it is switched off, reopen Relais there when it returns.',
        ),
      ),
      channel(
        'inbox',
        'inbox',
        l('Répondre dans le tableau de bord', 'Answering on the dashboard'),
        l(
          '**À traiter** regroupe les questions, plans et livraisons par sujet. Ouvre un ticket pour répondre, valider un plan ou approuver une livraison. La fenêtre Questions ne peut ni autoriser un outil ni valider une livraison.',
          '**Inbox** groups questions, plans and deliveries by topic. Open a ticket to answer, approve a plan or approve a delivery. The Questions window cannot grant a tool permission or approve a delivery.',
        ),
      ),
    ),
    say(l('Rouvre les questions.', 'Reopen Questions.')),
    say(l('Réponds 1 à la question sur la livraison.', 'Reply 1 to the question about shipping.')),
    details(
      l('Une session demande une permission', 'A session needs permission'),
      p(
        l(
          'En mode standard, Relais signale l’outil et le terminal de l’agent. Accepte ou refuse dans la session Claude Code concernée. Dans Jaunt, rejoins l’onglet du ticket. Avec tmux, Relais essaie d’ouvrir un terminal sur le bureau ou te donne la commande exacte.',
          'In standard mode, Relais identifies the tool and the agent terminal. Accept or deny inside that Claude Code session. In Jaunt, switch to the ticket tab. With tmux, Relais tries to open a terminal on desktop or gives you the exact attach command.',
        ),
      ),
      say(l('Ouvre la session de l’agent.', 'Open the agent terminal.')),
    ),
    details(
      l('Répondre à distance : les conditions', 'Replying from elsewhere: the conditions'),
      list(
        [
          l('Le poste qui a le code', 'The device with the code'),
          l(
            'Le ticket a été lancé depuis le chat et le poste reste en ligne. Relais garde la question et écoute les changements du ticket. Sur un seul poste, SQLite et une notification du système de fichiers suffisent.',
            'Chat started the ticket and the device stays online. Relais keeps the question and listens for ticket changes. On a single device, SQLite and filesystem notifications suffice.',
          ),
        ],
        [
          l('Le poste d’où tu réponds', 'The device you reply from'),
          l(
            'Même compte, même service partagé. Un autre responsable peut aussi trancher une question produit, sans rien dépenser sur ton compte.',
            'Same account, same shared service. Another manager can also settle a product question, without spending anything on your account.',
          ),
        ],
        [
          l('À la reprise', 'On resumption'),
          l(
            'Si le poste est éteint, rouvre Relais à son retour. Si le budget, les droits ou les fichiers ont changé, la réponse reste enregistrée pour une reprise manuelle.',
            'If the device is off, reopen Relais there later. If budget, access or files have changed, the reply remains on the ticket for a manual resume.',
          ),
        ],
      ),
    ),
    details(
      l('Qui peut répondre ?', 'Who can reply?'),
      list(
        [l('Technique', 'Technical'), l('Le titulaire du ticket répond.', 'The ticket holder answers.')],
        [
          l('Produit', 'Product'),
          l(
            'Un responsable du projet tranche. Si un autre compte répond, le titulaire relance sur son poste. Un ticket qui était proposé à tous reprend seul.',
            'A project manager decides. If another account replies, the holder resumes on their device. A ticket that was offered to everyone goes on by itself.',
          ),
        ],
        [
          l('Reprise', 'Resume'),
          l(
            'Il faut un travail lancé par le chat et un projet disponible. Si les fichiers, le budget ou les contrôles ne conviennent plus, la réponse reste enregistrée.',
            'A job started in chat can resume when its project is free. If files, budget or checks no longer match, the answer is still saved.',
          ),
        ],
        [
          l('Limites', 'Limits'),
          l(
            'Un ticket pose deux questions, ou le nombre réglé avec `claude-relais admin update-project boutique --questions 10`. Une de plus le renvoie en clarification. Cinq décisions en attente suspendent les nouveaux départs, un seuil que tu peux relever.',
            'A ticket asks two questions, or the number set with `claude-relais admin update-project shop --questions 10`. One more sends it back for clarification. Five open decisions pause new starts, a threshold you can raise.',
          ),
        ],
        [
          l('Images et son', 'Images and sound'),
          l(
            'Une question peut montrer six images et un son de 1 Mo chacun. Ils s’affichent dans la fenêtre Questions et sur le tableau de bord, et restent avec le ticket jusqu’à ta réponse.',
            'A question can show six images and one sound of 1 MB each. They appear in the Questions window and on the dashboard, and stay with the ticket until you answer.',
          ),
        ],
      ),
    ),
    details(
      l('Discrétion et alertes', 'Privacy and alerts'),
      p(
        l(
          'Les titres peuvent apparaître dans les notifications Jaunt ou du bureau. `RELAIS_QUESTIONS=terminal` affiche les choix dans le terminal. `RELAIS_QUESTIONS=window` demande la fenêtre locale. `RELAIS_NOTIFY=off` coupe les alertes et la fenêtre automatique. `RELAIS_STATUS_LINE=off` conserve ta ligne d’état habituelle.',
          'Titles may appear in Jaunt or desktop notifications. `RELAIS_QUESTIONS=terminal` displays choices in the terminal. `RELAIS_QUESTIONS=window` requests the local window. `RELAIS_NOTIFY=off` disables alerts and automatic opening. `RELAIS_STATUS_LINE=off` leaves your status line alone.',
        ),
      ),
    ),
    `<div class="after">${link('#tickets', l('Voir les tickets', 'View tickets'))}${link('#cross-project', l('Suivre un sujet entre projets', 'Follow a topic across projects'), 'branch')}</div>`,
  );
}
