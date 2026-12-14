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
      nodes: [agent, ['inbox', l('File locale', 'Local queue')], terminal],
      steps: ['0:help:0:1250', '1:help:0:1250'],
      text: l(
        'Sur ce poste, Relais joint un résumé à ton prochain message dans une conversation déjà liée au même profil, sujet et projet. Une conversation de l’espace peut le recevoir aussi.',
        'On this device, Relais adds a summary to your next message in an existing conversation with the same profile, topic and project. A matching workspace conversation can receive it too.',
      ),
      before: l(
        'Question enregistrée. Aucune interruption ni notification système.',
        'Question saved. No interruption or system notification.',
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
        'Reviens sur l’onglet ou actualise. Ouvre **À traiter**, puis la fiche. Copie son message dans le chat du projet pour répondre. Le tableau reste en lecture seule.',
        'Return to the tab or refresh. Open **Inbox**, then the ticket. Copy its message into the project chat to reply. The dashboard is read-only.',
      ),
      before: l(
        'La question reste sur la fiche, même si tu fermes le chat.',
        'The question stays on the ticket, even if you close the chat.',
      ),
      action: l('Actualiser et ouvrir la fiche', 'Refresh and open ticket'),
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
        'Avec un profil partagé et les droits nécessaires, demande la question depuis le second poste. Ta réponse est partagée. Relance le travail depuis le poste qui détient le ticket.',
        'With a shared profile and the right permissions, ask to see the question on the second device. The answer is shared. Resume on the device that holds the ticket.',
      ),
      before:
        l('À la maison, tu consultes le ticket du bureau. ', 'At home, you open the work ticket. ') +
        ask,
      action: l('Répondre depuis la maison', 'Reply from home'),
      after: l(
        'Réponse enregistrée. Au bureau, demande « Reprends le ticket sur les prix ». Le code reste au bureau.',
        'Reply saved. At work, ask “Resume the price ticket.” The code stays at work.',
      ),
      icon: 'chat',
    },
  ];
  const sample = (
    s,
    i,
  ) => `<div class="channel" data-guide-anchor id="${channels[i][0]}" data-channel="${i}" data-before="${s.steps[0]}" data-after="${s.steps[1]}">
    <div class="channel-art">${journey(s.nodes)}</div>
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
            'Avec accès en écriture, l’auteur, un responsable du projet ou le poste qui exécute le ticket peut répondre. La lecture seule permet de consulter la question.',
            'With write access, the author, a project manager or the device running the ticket can answer. A reader can view the question.',
          ),
        ],
        [
          l('Relances', 'Follow-ups'),
          l(
            'Après deux questions, une troisième bloque la reprise automatique. Précise le ticket avec Relais.',
            'After two questions, a third stops automatic retries. Clarify the ticket with Relais.',
          ),
        ],
        [
          l('Résumé', 'Summary'),
          l(
            'Les remontées locales sont regroupées par ticket, avec dix lignes maximum. Consulte **À traiter** pour voir toute la file. Deux profils SQLite locaux ont des files séparées.',
            'Local updates are grouped by ticket, up to ten lines. See **Inbox** for the full queue. Separate local SQLite profiles have separate queues.',
          ),
        ],
      ),
    ),
    `<div class="after">${link('#tickets', l('Voir la fiche', 'See the ticket'))}${link('#access', l('Vérifier mes droits', 'Check my permissions'))}${link('#storage', l('Partager les tickets', 'Share tickets'))}</div>`,
  );
}
