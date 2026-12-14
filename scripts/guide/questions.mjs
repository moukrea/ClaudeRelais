import { icon } from './kit.mjs';
import { journey } from './illustrations.mjs';

const routes = (l) => [
  ['question-chat', 'chat', l('Chat ouvert', 'In chat')],
  ['question-background', 'clock', l('En arrière-plan', 'Background')],
  ['question-inbox', 'inbox', l('Tableau de bord', 'Dashboard')],
  ['question-device', 'monitor', l('Autre poste', 'Other device')],
];
export function channelLinks(l) {
  const label = l('Où arrive la question ?', 'Where does the question appear?');
  return `<nav class="channel-links" aria-label="${label}">${routes(l)
    .map(
      ([id, glyph, text]) =>
        `<a href="#${id}" data-tip="${label}" data-tip-sub="${text}">${icon(glyph, 14)}${text}</a>`,
    )
    .join('')}</nav>`;
}

export function questions(k, page) {
  const { l, choices, link, say, details, list } = k;
  const channels = routes(l);
  const agent = ['agent', 'Agent'],
    relay = ['relais', 'Relais'],
    terminal = ['terminal', l('Ton chat', 'Your chat')];
  const waiting = l('En attente', 'Waiting');
  const ask = l('Que faut-il afficher si le prix manque ?', 'What should an item with no price show?');
  const samples = [
    {
      title: l('Tu attends le résultat', 'You’re waiting for the result'),
      nodes: [agent, relay, terminal],
      steps: ['0:help:0:960 1:help:1020:960', '3:chat:0:960 2:chat:1020:960'],
      text: l(
        'Relais te présente la question, les choix et sa recommandation. Réponds dans le message suivant par le numéro ou par une consigne précise.',
        'Relais shows you the question, choices and recommendation. Send a number or a precise instruction in your next message.',
      ),
      before:
        ask +
        ' ' +
        l('1. Sur demande (conseillé) · 2. Un tiret', '1. On request (recommended) · 2. A dash'),
      action: l('Répondre « 1 »', 'Reply “1”'),
      after: l(
        '« Sur demande » est enregistré. Le même ticket reprend sur ce poste.',
        '“On request” is saved. The same ticket resumes on this device.',
      ),
      icon: 'chat',
    },
    {
      title: l('Tu as continué à travailler', 'You kept working'),
      nodes: [agent, ['inbox', l('Ticket', 'Ticket')], ['terminal', l('Ton écran', 'Your screen')]],
      steps: ['0:help:0:780 1:help:810:720', '1:chat:0:1250'],
      text: l(
        'La notification système te prévient dès l’arrêt de l’agent. Le compteur reste visible dans les sessions ouvertes. À ton prochain message, seule la conversation qui suit ce sujet reçoit le résumé.',
        'A system notification alerts you when the agent stops. Open sessions show a counter. When you next write, only a conversation following this topic receives the summary.',
      ),
      before: l(
        'L’agent s’arrête. L’alerte arrive sans réveiller Claude.',
        'The agent stops. You get the alert without waking Claude.',
      ),
      action: l('Envoyer « Du nouveau ? »', 'Send “Any news?”'),
      after: l(
        'Boutique · Prix des articles gratuits · En attente. Demande à Relais de te présenter la question.',
        'Shop · Free item prices · Waiting. Ask Relais to show the question.',
      ),
      icon: 'terminal',
    },
    {
      title: l('Tu reviens plus tard', 'You’re back later'),
      nodes: [agent, ['inbox', l('À traiter', 'Inbox')], ['board', l('Tableau', 'Dashboard')]],
      steps: ['0:help:0:1250', '1:tickets:0:1250'],
      text: l(
        'Ouvre **À traiter** et choisis le sujet. Le tableau se met à jour toutes les dix secondes quand il est visible. Copie le message de la fiche dans ton chat pour répondre.',
        'Open **Inbox** and choose a topic. The read-only dashboard checks for changes every ten seconds while visible. Copy the ticket’s message into chat to reply.',
      ),
      before: l(
        'La question reste sur la fiche, même si tu fermes le chat.',
        'The question stays on the ticket, even if you close the chat.',
      ),
      action: l('Ouvrir la fiche', 'Open ticket'),
      after:
        l('À traiter · Question · ', 'Inbox · Question · ') +
        ask +
        ' ' +
        l('Relais conseille « Sur demande ».', 'Relais suggests “On request”.'),
      icon: 'refresh',
    },
    {
      title: l('Tu passes du bureau à la maison', 'You switch from work to home'),
      nodes: [
        ['terminal', l('Bureau', 'Work')],
        ['cloud', 'Worker + D1'],
        ['terminal', l('Maison', 'Home')],
      ],
      steps: ['0:help:0:970 1:help:1050:970', '3:chat:0:1000 2:chat:1030:1000'],
      text: l(
        'Avec le même compte et le même magasin partagé, réponds depuis l’autre poste. Garde Relais ouvert dans le projet ou son espace sur le poste d’origine, ou rouvre-le plus tard.',
        'With the same account and shared store, reply on the other device. Keep Relais open in the original project or workspace, or reopen it there later.',
      ),
      before:
        l('À la maison, tu consultes le ticket du bureau. ', 'At home, you open the work ticket. ') +
        ask,
      action: l('Répondre depuis la maison', 'Reply from home'),
      after: l(
        'Au bureau, Relais reprend le ticket dès que le projet est libre si les fichiers, la recette et le budget le permettent.',
        'At work, Relais resumes the ticket when the project is free if the files, checks and budget still match.',
      ),
      icon: 'chat',
    },
  ];
  const sample = (
    s,
    i,
  ) => `<div class="channel" data-guide-anchor id="${channels[i][0]}" data-channel="${i}" data-before="${s.steps[0]}" data-after="${s.steps[1]}">
    <div class="channel-art">${journey(s.nodes)}${i === 1 ? `<div class="sim-alert"><span class="sim-icon">${icon('point', 19)}</span><span><b>Claude Relais · Question</b><small>${l('Boutique · Prix des articles gratuits', 'Shop · Free item prices')}</small></span><i>1</i></div>` : ''}</div>
    <div class="channel-line">
      <div class="channel-status" aria-live="polite">
        <b>${icon('tickets', 15)}R-8C47A02B1E<span>${waiting}</span></b>
        <p data-before-text>${s.before}</p><p data-after-text>${s.after}</p>
      </div>
      <button data-try>${icon(s.icon, 16)}${s.action}</button>
      <button data-again>${icon('refresh', 16)}${l('Rejouer', 'Replay')}</button>
    </div>
  </div>`;
  page(
    'questions',
    1,
    'point',
    l('Questions des agents', 'Agent questions'),
    l('Où arrive la question ?', 'Where does the question appear?'),
    l(
      'L’agent sauvegarde son travail et s’arrête. Il ne consomme plus de tokens en attendant. Le projet reste disponible pour un autre ticket.',
      'The agent saves its work and stops. It uses no tokens while waiting. The project is free for other tickets.',
    ),
    choices(
      l('Choisir une situation', 'Choose a situation'),
      samples.map((s, i) => [
        channels[i][2],
        `<div class="example-heading"><h2>${s.title}</h2><small>${l('Simulation', 'Simulation')}</small></div>`,
        sample(s, i),
        k.p(s.text),
      ]),
      'channels',
    ),
    k.section(
      l('Retrouver une question', 'Find a pending question'),
      say(
        l(
          'Quels tickets attendent ma réponse ? Présente-moi la première question.',
          'Which tickets need my input? Show me the first question.',
        ),
      ),
      k.p(
        l(
          'Réponds juste après la présentation d’un seul ticket, dans la même conversation et sous **15 minutes**. Si le délai passe ou si le ticket change, demande à Relais de te le présenter à nouveau.',
          'Reply immediately after a single ticket is presented in the same conversation, within **15 minutes**. If the time runs out or the ticket changes, ask Relais to present it again.',
        ),
      ),
      link('#demo-question', l('Essayer de répondre', 'Try replying'), 'play'),
      k.p(
        l(
          'Tu connais déjà le choix ? « Réponds 2 à la question sur les exports » fonctionne dans un autre chat qui a accès au projet si le titre ou le sujet correspond exactement à une seule question.',
          'Already know the choice? “Reply 2 to the question about Exports” works from another chat with project access when the exact title or topic identifies a single question.',
        ),
      ),
      link(
        '#cross-project',
        l('Quand la réponse dépend d’un autre projet', 'When another project holds the answer'),
        'branch',
      ),
    ),
    details(
      l('Alertes et reprise sur un autre poste', 'Alerts and resuming on another device'),
      list(
        [
          l('Sur ton poste', 'On your device'),
          l(
            'À chaque décision et livraison, Relais utilise `notify-send` sous Linux ou le signal du terminal. Le titre peut apparaître à l’écran. La question et la réponse restent sur le ticket.',
            'For decisions and deliveries, Relais uses `notify-send` on Linux or a terminal alert. The title may appear on screen. Questions and replies stay on the ticket.',
          ),
        ],
        [
          l('Magasin partagé', 'Shared store'),
          l(
            'Une session interactive du projet ou de l’espace vérifie les changements toutes les 10 s. Quand tout est fermé, la veille s’arrête. À la réouverture, tu retrouves les points en attente et les livraisons manquées sur les sept derniers jours.',
            'An open interactive project or workspace checks for changes every 10 seconds. Monitoring stops when all processes exit. Reopen to catch up on pending items and missed deliveries from the last seven days.',
          ),
        ],
        [
          l('Reprise', 'Resumption'),
          l(
            'Seul un travail lancé depuis le chat ou en arrière-plan peut reprendre automatiquement après ta réponse. Sur un autre compte, avec une recette modifiée ou un budget épuisé, la réponse reste enregistrée. Demande à Relais de vérifier le ticket.',
            'Only chat or background jobs can automatically resume after your reply. With another account, changed settings or an exhausted budget, the answer stays on file. Ask Relais to inspect the ticket.',
          ),
        ],
        [
          l('Discrétion', 'Privacy'),
          l(
            '`RELAIS_NOTIFY=terminal` réserve le signal au terminal. `RELAIS_NOTIFY=off` coupe les alertes. `RELAIS_STATUS_LINE=off` garde ta ligne d’état habituelle.',
            '`RELAIS_NOTIFY=terminal` uses the terminal only. `RELAIS_NOTIFY=off` silences alerts. `RELAIS_STATUS_LINE=off` leaves your status line alone.',
          ),
        ],
        [
          l('Sans modèle', 'Without a model'),
          l(
            'En option, `claude-relais inbox` permet de choisir une question et de répondre par son numéro. La reprise éventuelle du travail utilise le budget du ticket.',
            'Optionally, `claude-relais inbox` lets you select a question and reply by number. If work resumes it uses the remaining ticket budget.',
          ),
        ],
      ),
    ),
    details(
      l(
        'Qui peut répondre ? Et si les questions s’enchaînent ?',
        'Who can answer? What if questions keep coming?',
      ),
      list(
        [
          l('Droits', 'Permissions'),
          l(
            'Le titulaire répond aux questions techniques. Un responsable tranche les choix produit. Si un autre compte répond, le titulaire relance sur son poste. En lecture seule, tu peux consulter la question.',
            'The holder answers technical questions. A project manager makes product decisions. If another account replies, the holder resumes on their device. Readers can inspect the question.',
          ),
        ],
        [
          l('Relances', 'Follow-ups'),
          l(
            'À la troisième question sur un ticket, Relais te demande de le préciser. À partir de cinq décisions en attente sur ton compte, les tâches en cours continuent et les nouveaux départs attendent.',
            'At the third question on a ticket, Relais asks you to clarify it. With five pending decisions on your account, current work continues and new starts wait.',
          ),
        ],
        [
          l('Résumé', 'Summary'),
          l(
            'Dix lignes au plus par message, regroupées par ticket. Demande « Suis aussi le sujet Exports » pour le retrouver dans un autre chat. Deux profils SQLite locaux restent indépendants.',
            'Up to ten lines per message, grouped by ticket. Say “Follow the Exports topic too” to get updates in a new chat. Separate local SQLite profiles have separate queues.',
          ),
        ],
      ),
    ),
    `<div class="after">${link('#tickets', l('Voir la fiche', 'See the ticket'))}${link('#access', l('Vérifier mes droits', 'Check my permissions'))}${link('#storage', l('Partager les tickets', 'Share tickets'))}</div>`,
  );
}
