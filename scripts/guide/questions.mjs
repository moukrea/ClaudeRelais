import { icon } from './kit.mjs';
import { reel } from './film.mjs';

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
      'Une alerte arrive dès que l’agent a besoin de toi. Il enregistre son travail et s’arrête. L’attente ne consomme aucun token.',
      'An alert arrives when an agent needs you. It saves its work and stops. Waiting uses no tokens.',
    ),
    reel(
      k,
      'questions',
      l('Prix manquant', 'Missing price'),
      l('Boutique · R-8C47A02B1E', 'Shop · R-8C47A02B1E'),
      [
        [
          'ask',
          'agent',
          'point',
          l('Question', 'Question'),
          null,
          l(
            '« Que faut-il afficher si le prix manque ? »',
            '“What should we show when a price is missing?”',
          ),
          l('**1** Sur demande  ·  **2** Un tiret', '**1** On request  ·  **2** A dash'),
        ],
        [
          'answer',
          'terminal',
          'chat',
          l('Ta réponse', 'Your reply'),
          null,
          l(
            'Léa suit le conseil de l’agent. Relais enregistre son choix sur le ticket.',
            'Lea follows the agent’s recommendation. Relais records her choice on the ticket.',
          ),
          l('**Léa**  →  « Sur demande »', '**Lea**  →  “On request”'),
        ],
        [
          'resume',
          'agent',
          'refresh',
          l('Reprise', 'Resume'),
          null,
          l(
            'Le poste d’origine vérifie le budget et les fichiers avant de reprendre ce travail.',
            'The original device checks the budget and files before resuming that job.',
          ),
          l(
            '**1** reprise  ·  **0** appel pendant l’attente',
            '**1** restart  ·  **0** calls while waiting',
          ),
        ],
      ],
    ),
    section(
      l('Où la retrouver ?', 'Where do I see it?'),
      channel(
        'chat',
        'chat',
        l('Dans la conversation', 'In the conversation'),
        l(
          'Si Relais vient de présenter une seule question, réponds avec un numéro ou avec tes propres mots. Après 15 minutes ou un changement du ticket, précise le sujet.',
          'When Relais has just shown one question, reply with a number or your own words. After 15 minutes or a ticket change, name the topic.',
        ),
      ),
      channel(
        'background',
        'clock',
        l('Pendant un autre travail', 'While working on something else'),
        l(
          'L’alerte et le compteur arrivent sans solliciter l’orchestrateur. Une seule alerte suffit même si plusieurs conversations suivent le projet.',
          'The alert and counter arrive without calling the orchestrator. There is one alert even if several conversations follow the project.',
        ),
      ),
      channel(
        'inbox',
        'inbox',
        l('Dans le tableau de bord', 'On the dashboard'),
        l(
          '**À traiter** regroupe les questions par sujet. Tu peux relire une décision et ses preuves. Le tableau reste en lecture seule.',
          '**Inbox** groups questions by topic. You can review a decision and its evidence. The board stays read-only.',
        ),
      ),
      channel(
        'device',
        'monitor',
        l('Sur un autre poste', 'On another device'),
        l(
          'Avec le même compte et le même service partagé, ta réponse peut relancer le travail sur le poste d’origine. S’il est hors ligne, rouvre Relais à son retour.',
          'With the same account and shared service, your answer can resume the job on the original device. If it is offline, reopen Relais when it returns.',
        ),
      ),
    ),
    say(l('Réponds 1 à la question sur les exports.', 'Reply 1 to the question about Exports.')),
    p(
      l(
        'Le titre ou le sujet doit désigner une seule question. Un choix ne vaut jamais accord de livraison.',
        'The title or topic needs to match a single question. An answer never approves delivery.',
      ),
    ),
    details(
      l('Qui peut répondre ?', 'Who can reply?'),
      list(
        [l('Technique', 'Technical'), l('Le titulaire du ticket répond.', 'The ticket holder answers.')],
        [
          l('Produit', 'Product'),
          l(
            'Un responsable du projet tranche. Si un autre compte répond, le titulaire relance sur son poste.',
            'A project manager decides. If another account replies, the holder resumes on their device.',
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
            'À la troisième question, le ticket revient en clarification. Cinq décisions en attente suspendent les nouveaux départs.',
            'A third question sends the ticket back for clarification. Five open decisions pause new starts.',
          ),
        ],
      ),
    ),
    details(
      l('Discrétion et alertes', 'Privacy and alerts'),
      p(
        l(
          'Le titre peut apparaître à l’écran. `RELAIS_NOTIFY=terminal` réserve l’alerte au terminal. `RELAIS_NOTIFY=off` coupe les alertes. `RELAIS_STATUS_LINE=off` conserve ta ligne d’état habituelle.',
          'Titles may appear on screen. `RELAIS_NOTIFY=terminal` uses the terminal only. `RELAIS_NOTIFY=off` silences alerts. `RELAIS_STATUS_LINE=off` leaves your status line alone.',
        ),
      ),
    ),
    `<div class="after">${link('#tickets', l('Voir les tickets', 'View tickets'))}${link('#cross-project', l('Suivre un sujet entre projets', 'Follow a topic across projects'), 'branch')}</div>`,
  );
}
