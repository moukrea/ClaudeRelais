// An illustrated sequence, not a token benchmark. Keep the question, fee
// calculation and final acceptance case consistent across both repositories.
import { ink, flag, tile, pair, row, cue, exchange, waiting, lea, type, shot } from './stage.mjs';
import { van, portrait, mark } from './illustrations.mjs';

export const consent = (l) => l('Oui.', 'Yes.');
export const approveCommit = (l) => l('Je valide cette livraison.', 'I approve this delivery.');
export const shippingTask = (l) =>
  l(
    'Offre le port dès 50 € d’achats, garde 5 € en dessous. Modifie l’API et la boutique, puis teste-les ensemble.',
    'Make shipping free from $50. Keep $5 below that. Change the API and shop, then test them together.',
  );
export const shippingAnswer = (l) =>
  l('Après remise. À 48 €, on paie 5 € de port.', 'After discounts. At $48, charge $5 for shipping.');
export const shippingQuestion = (l) =>
  l(
    '52 € avant remise, 48 € après. Le port est offert ?',
    '$52 before the coupon, $48 after. Is shipping free?',
  );

function skyline() {
  return `<svg class="sky" viewBox="0 0 360 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
   <path fill="#ffc297" d="M0 0h360v150H0z"/>
   <path class="dusk" fill="#362d62" d="M0 0h360v150H0z"/>
   <path class="dawn" fill="#b7e5fc" d="M0 0h360v150H0z"/>
   <circle class="sunset" cx="30" cy="27" r="21" fill="#fff3ba"/>
   <circle class="sunrise" cx="308" cy="110" r="23" fill="#ffef9d"/>
   <g class="stars" fill="#f3edff">
     ${Array.from({ length: 31 }, (_, i) => `<circle cx="${15 + ((i * 137) % 330)}" cy="${8 + ((i * i * 23) % 74)}" r="${i % 4 ? 1 : 1.75}"/>`).join('')}
   </g>
   <path class="crescent" fill="#fff7c0" d="M181 22a21 21 0 1 0 20 29a22 22 0 0 1-20-29"/>
   <path fill="#8f84c8" d="M0 150V70h20v22h19V54h17v44h27V76h46v25h32V59h25V51h10v45h32V65h30v20h33V53h16v48h32V79h21v71Z"/>
   <path fill="#51426e" d="M0 150v-36h22V88h47v28h46V72h26v27h41v25h32V79h24v34h25v-9h24V80h30v35h20V90h23v60Z"/>
   <g fill="#fff0b1">
     <path d="M30 98h5v7h-5zM42 98h5v7h-5zM122 82h4v7h-4zM130 92h4v6h-4zM220 88h4v8h-4zM294 87h5v7h-5z"/>
     <path class="stars" d="M53 98h5v7h-5zM42 109h5v7h-5zM122 93h4v7h-4zM154 107h5v7h-5zM229 88h4v8h-4zM294 100h5v7h-5zM304 89h5v7h-5zM343 98h5v7h-5z"/>
   </g>
   <path fill="#292342" d="M0 150v-24h52v-9h40v15h67v-10h39v-10h32v27h43v-17h39v9h48v19Z"/>
 </svg>`;
}

export function overnightStory({ l }) {
  const money = (n) => l(n + ' €', '$' + n);
  const shop = l('Boutique', 'Shop'),
    home = l('Maison', 'Home'),
    work = l('Bureau', 'Work');
  const lead = l('Orchestrateur', 'Orchestrator'),
    free = l('Offert', 'Free');
  const ask = shippingTask(l),
    question = shippingQuestion(l),
    answer = shippingAnswer(l);
  const cart = (fixed = false) => `<div class="f-cart">${van}
    <div><small>${l('Panier', 'Cart')}</small>
    <div>${l('Articles', 'Items')}<b>${money(50)}</b></div>
    <div>${l('Port', 'Shipping')}<b class="${fixed ? 'green' : 'red'}">${fixed ? free : '+' + money(5)}</b></div>
    <div class="f-total">Total<b>${fixed ? money(50) : money(55)}</b></div></div></div>`;
  const response = (text, begin, end) =>
    cue(begin, `${portrait}<span><b>Léa</b> ${type(text, begin, end)}</span>`, 'f-reply');
  const bot = (text, at = 0) => cue(at, mark + `<span>${text}</span>`, 'f-reply f-orchestrator');
  const agent = l('Agent API', 'API agent');
  const shopAgent = l('Agent boutique', 'Shop agent');
  const wait = l('Attend l’API', 'Waiting for API');
  const badge = (name, i) => `<span class="f-id">${name} · ${i}</span>`;
  const apiId = badge('API', 31),
    shopId = badge(shop, 32);

  const brief = (text, detail) =>
    `<div class="f-sentence"><strong>${text}</strong><span>${detail}</span></div>`;

  const ledgers = {
    launch: [l('Proposé', 'Proposed'), l('Proposé', 'Proposed')],
    running: [l('En cours', 'Working'), wait],
    idle: [l('Question', 'Question'), wait],
    pending: [l('À valider', 'For approval'), wait],
    passed: [l('Intégrée', 'Integrated'), l('En cours', 'Working')],
    held: [l('Intégrée', 'Integrated'), l('Bloquée', 'Blocked')],
    checked: [l('Intégrée', 'Integrated'), l('À valider', 'For approval')],
    done: [l('Intégrée', 'Integrated'), l('Intégrée', 'Integrated')],
  };
  // The visible status follows each decision, including when seeking back.
  const moment = (changes, ...args) => ({
    ...shot(...args),
    ledger:
      changes &&
      (Array.isArray(changes) ? changes : [[0, changes]]).map(([time, key]) => [time, ...ledgers[key]]),
  });
  return [
    moment(
      null,
      'mission',
      l('Départ', 'Start'),
      '17:45',
      l('Deux projets doivent appliquer le même tarif', 'Two projects need the same shipping rule'),
      pair(
        `<div class="checkout-start">${cart()}${cue(1400, flag('arrow', l('Total voulu · 50 €', 'Target total · $50'), 'green'))}</div>`,
        `<div class="write-me"><div class="launch-line">${ink('terminal')}<code>claude-relais</code> <small>~/Studio</small></div>
         ${lea(ask, 900, 7200)}</div>`,
        'cart-and-request',
      ),
      l(
        'Ce soir, une question va bloquer le travail. Léa pourra fermer le chat et répondre de chez elle, 14 h plus tard.',
        'Tonight a question will block work. Léa can close the chat and reply from home 14 hours later.',
      ),
      l(
        'L’API calcule le port. La boutique doit afficher le même tarif. Un seul chat suffit pour piloter les deux dépôts.',
        'The API calculates shipping. The shop must display the same fee. Léa can manage both repositories from one chat.',
      ),
      l(
        'Dans son espace Studio, Léa ouvre claude-relais. Le panier indique 55 € au lieu de 50 €. Elle écrit ceci.',
        'Léa opens claude-relais in the Studio workspace. Checkout shows $55 instead of $50. She writes the following request.',
      ) +
        ' ' +
        ask,
    ),
    moment(
      null,
      'native',
      l('Claude', 'Claude'),
      '17:46',
      l(
        'Claude Code sait déjà déléguer. Que fait Relais ?',
        'Claude Code already delegates. What does Relais add?',
      ),
      `<div class="f-compare">
        <div class="native-map iris">
          ${flag('terminal', 'Claude Code')}
          <div class="f-map">
           ${cue(300, ink('chat', 22) + l('Chat', 'Chat'))}
           ${cue(1150, ink('people', 22) + l('Sous-agents', 'Subagents'))}
           ${cue(2100, ink('inbox', 22) + l('Résumés', 'Summaries'))}
          </div><span>${l('Le chat reçoit leurs résultats.', 'Results come back to chat.')}</span>
        </div>
        <div class="native-map peach">
         ${flag('brand', 'Claude Code + Relais')}
         <div class="f-map">
           ${cue(300, ink('chat', 22) + l('Chat', 'Chat'))}
           ${cue(3450, ink('tickets', 22) + l('Tickets liés', 'Linked tickets'))}
           ${cue(4700, ink('terminal', 22) + l('Agents', 'Agents'))}
         </div><span class="green" data-at="5300">${l('Les décisions restent sur les tickets.', 'Decisions stay on the tickets.')}</span>
        </div>
     </div>`,
      l(
        'Un sous-agent Claude Code a déjà son propre contexte. Il peut explorer du code et rendre un résumé.',
        'Claude Code subagents already have separate context. They can explore code and return a summary.',
      ),
      l(
        'Claude peut aussi travailler en équipe et isoler le code. Relais ajoute un suivi partagé des droits, du budget et des versions à tester.',
        'Claude also supports teams and isolated checkouts. Relais adds shared records of permissions, budgets and versions to test.',
      ),
      l(
        'Un sous-agent Claude Code a son propre contexte. Les équipes natives peuvent aussi échanger. Avec Relais, le lanceur Rust suit les dépendances des tickets même si le chat se ferme.',
        'Claude Code subagents have separate contexts. Native teams can also exchange messages. Relais uses its Rust runner to track ticket dependencies even when the chat closes.',
      ),
    ),
    moment(
      [
        [0, 'launch'],
        [4450, 'running'],
      ],
      'plan',
      l('Accord', 'Plan'),
      '17:47',
      l('Deux tickets, un seul agent au travail', 'Two tickets, only one active agent'),
      pair(
        tile(
          'peach',
          flag('brand', lead + ' · Claude'),
          bot(
            l(
              'API, puis boutique. Plafond de 2 $ par ticket. On démarre ?',
              'API first, then shop. Limit each ticket to $2. Start?',
            ),
          ) + response(consent(l), 2600, 3950),
        ),
        tile(
          'f-control',
          flag('bolt', l('Lanceur Rust', 'Rust runner')),
          waiting(l('Accord de Léa en attente', 'Waiting for Léa’s go-ahead')) +
            cue(
              4400,
              apiId +
                brief(
                  l('Calcul du port', 'Calculate fee'),
                  l('Agent lancé · Jaunt', 'Agent started · Jaunt'),
                ),
              'f-stub green',
            ) +
            cue(5700, shopId + brief(l('Affichage', 'Display fee'), wait), 'f-stub amber'),
        ),
      ),
      l(
        'Le budget des tickets concerne les agents. La conversation de Léa avec Claude est comptée à part.',
        'Ticket budgets cover the agents. Léa’s conversation with Claude is counted separately.',
      ),
      l(
        'Léa valide un plafond total de 4 $. Relais attend la livraison du calcul avant de lancer un agent pour l’affichage.',
        'Léa agrees to a $4 total cap. Relais waits for the calculation to land before starting an agent for the display.',
      ),
      l(
        'Dans cet exemple, Léa autorise les deux tickets dans cet ordre. Le plafond concerne les agents. Le chat se compte à part.',
        'Léa approves the two tickets in order. The cap applies to ticket work. Chat usage is counted separately.',
      ),
    ),
    moment(
      'running',
      'brief',
      l('Ticket', 'Brief'),
      '17:49',
      l('Que reçoit l’agent qui modifie l’API ?', 'What reaches the API agent?'),
      `<div class="f-envelope">${pair(
        tile(
          'f-control',
          flag('chat', l('Chez Léa', 'On Léa’s machine')),
          row('lock', l('Historique du chat', 'Chat history'), l('Local', 'Local'), 'muted') +
            row(
              'lock',
              l('Brouillon de l’accueil', 'Home page draft'),
              l('Local', 'Local'),
              'muted',
              650,
            ) +
            row('check', l('Règle des 50 €', '$50 rule'), l('Utile', 'Relevant'), 'green', 1500),
        ),
        tile(
          'peach',
          flag('terminal', agent + ' · Jaunt'),
          waiting(l('En attente du ticket', 'Waiting for the ticket')) +
            row('tickets', l('Consigne et critères', 'Task and criteria'), '#31', '', 3400) +
            row('branch', l('Copie Git isolée', 'Isolated checkout'), 'api/', '', 4150) +
            row('edit', l('Fichiers utiles', 'Relevant files'), 'fee.js', '', 4900),
        ),
      )}${exchange(lead, l('Règle + tests', 'Rule + tests'), agent, 1500)}</div>`,
      l(
        'Léa discutait d’un autre sujet. Son historique entier serait inutile pour calculer des frais de port.',
        'Léa was working on something else. Her entire chat would be unnecessary for a shipping calculation.',
      ),
      l(
        'Le ticket emporte la règle et les critères. L’agent lit le code utile dans sa copie Git. Le long chat de Léa reste sur son poste.',
        'The ticket carries the rule and acceptance criteria. The agent reads the relevant code in its own checkout. Léa’s long chat stays local.',
      ),
      l(
        'Le ticket fournit les éléments nécessaires à la correction. Isoler la copie écarte le brouillon. Relais ne transmet pas le journal complet à chaque agent.',
        'The ticket supplies what the agent needs. The isolated copy excludes the draft. Relais does not forward the entire transcript to every worker.',
      ),
    ),
    moment(
      [
        [0, 'running'],
        [6200, 'idle'],
      ],
      'block',
      l('Seuil', 'Rule'),
      '17:59',
      l('Le seuil de 50 € s’applique quand ?', 'When does the $50 threshold apply?'),
      pair(
        `<div class="coupon-card"><div class="receipt-head">${ink('tickets', 22)}${l('Panier avec remise', 'Discounted cart')}</div>
       <div class="f-math"><b>${money(52)}</b>${cue(980, '− ' + money(4), 'f-coupon')}${cue(2350, '= ' + money(48), 'f-after')}</div>
       ${cue(3000, flag('point', l('Offert ou 5 € de port ?', 'Free shipping or $5?'), 'amber'))}</div>`,
        tile(
          'peach',
          flag('terminal', agent + ' · #31'),
          cue(3200, type(question, 3200, 5900), 'f-dialog') +
            cue(6200, flag('pause', l('Question enregistrée', 'Question saved'), 'amber')),
        ),
      ),
      l(
        'À 52 €, le port serait offert. Mais après une remise de 4 €, le total tombe sous le seuil.',
        'At $52 shipping would be free. A $4 coupon brings the cart below the threshold.',
      ),
      l(
        'La consigne laisse deux choix. L’agent enregistre son travail et s’arrête. Le ticket et sa copie Git restent au bureau.',
        'Both choices fit the request. The agent saves its progress and stops. The ticket stays assigned to Work with its checkout.',
      ),
      l(
        'Un panier de 52 € passe à 48 € après remise. Le ticket API porte une question et deux choix. L’agent libère sa place.',
        'A coupon lowers the cart from $52 to $48. The API ticket records a question and two options. The agent releases its slot.',
      ),
    ),
    moment(
      'idle',
      'alerts',
      l('Alerte', 'Alerts'),
      '18:00',
      l('La question arrive sans la réclamer', 'The question comes to Léa automatically'),
      `<div class="routes-map">
       <div class="f-signal">${ink('point', 20)} <b>API · #31</b><span>${l('Avant ou après remise ?', 'Before or after the coupon?')}</span></div>
       <div class="f-routes">
        ${[
          [
            'monitor',
            l('Jaunt ou bureau', 'Jaunt or desktop'),
            l('Notification', 'Notification'),
            'peach',
          ],
          ['chat', l('Fenêtre Questions', 'Questions window'), l('Répondre', 'Reply'), 'green'],
          ['terminal', l('Terminal ou chat', 'Terminal or chat'), l('Répondre', 'Reply'), 'green'],
          ['eye', l('Tableau de bord', 'Dashboard'), l('Lecture seule', 'Read only'), 'iris'],
        ]
          .map(
            (
              [glyph, dest, action, c],
              i,
            ) => `<div class="f-route ${c}" data-tween="${500 + 1200 * i},${1370 + 1200 * i}">
             <i></i>${cue(1000 + i * 1200, ink(glyph, 25) + `<span>${dest}</span><b>${action}</b>`)}</div>`,
          )
          .join('')}
       </div>
      </div>`,
      l(
        'Une seule alerte pour le ticket. Léa peut aussi répondre depuis un autre poste connecté au même service.',
        'One alert per question. Léa can also answer from another device on the same service.',
      ),
      l(
        'Sur le bureau, Questions s’ouvre. Sans interface graphique, le terminal prend le relais. Une permission se décide dans l’onglet de l’agent.',
        'Questions opens on desktop. Without a graphical interface, use the terminal. Tool permissions belong in the agent tab.',
      ),
      l(
        'Jaunt ou le bureau signale le blocage. Léa peut répondre dans Questions ou le chat concerné. Sur son autre poste, elle retrouve la question avec le même compte et le même service. Le tableau est en lecture seule.',
        'Jaunt or the desktop signals the blocker. Léa can reply in Questions or the relevant chat. A second device on the same account and service receives the question too. The dashboard is read-only.',
      ),
    ),
    moment(
      'idle',
      'night',
      l('La nuit', 'Night'),
      '18:00 → 08:00',
      l('Quatorze heures passent. Qui reste éveillé ?', 'Fourteen hours pass. What stays awake?'),
      `<div class="f-night" data-tween="900,8800">
         <div class="window-sky">${skyline()}<strong data-tween="900,8800" data-clock="1080,1920">08:00</strong></div>
         <div class="f-idle">
          <div class="zero-meter"><b>0</b><span>${l('appel à Claude pendant l’attente', 'Claude calls while waiting')}</span></div>
          ${row('pause', l('Chat fermé', 'Chat closed'), l('Agent arrêté', 'Agent stopped'), 'muted', 1000)}
          ${row('pulse', l('Service Rust', 'Rust service'), l('À l’écoute', 'Listening'), 'green', 2300)}
         </div>
       </div>`,
      l(
        'Léa ferme le chat. Attendre ne coûte rien non plus dans Claude Code. Ce sont les demandes de suivi qui coûtent.',
        'Léa closes the chat. An idle Claude Code session also uses no tokens. Asking for updates costs tokens.',
      ),
      l(
        'Le poste reste allumé. Relais écoute le service partagé par WebSocket. Inutile de demander « du nouveau ? » à Claude.',
        'Work stays on. A WebSocket event will notify Relais. No one needs to ask Claude for updates.',
      ),
      l(
        'Durée illustrée. Une session Claude inactive ne consomme rien non plus. Le gain vient des relances évitées. En mode local, le système de fichiers signale la modification.',
        'Illustrative duration. Idle Claude sessions also use no tokens. Avoiding status prompts is the benefit. In local mode a filesystem event signals changes.',
      ),
    ),
    moment(
      [
        [0, 'idle'],
        [7100, 'running'],
      ],
      'wake',
      l('Reprise', 'Resume'),
      '08:00',
      l('Une réponse à la maison, une reprise au bureau', 'One reply at home, one resumption at work'),
      `<div class="f-envelope">${pair(
        tile(
          'peach',
          flag('chat', home + ' · Questions'),
          `<div class="f-message">${l('Avant ou après remise ?', 'Before or after the coupon?')}</div>` +
            response(answer, 800, 4000),
        ),
        tile(
          'f-control',
          flag('monitor', work + ' · API #31'),
          waiting(l('Service Rust à l’écoute · WebSocket', 'Rust service listening · WebSocket')) +
            row('lock', l('Même compte', 'Same account'), 'Léa', '', 5950) +
            row('check', l('Fichiers et budget', 'Files and budget'), 'OK', 'green', 6500) +
            row('refresh', l('Même session', 'Same session'), l('1 reprise', '1 resume'), 'green', 7100),
        ),
      )}${exchange(home, l('Réponse #31', 'Reply #31'), work, 4050)}</div>`,
      l(
        'Chez elle, Léa ouvre le même espace. Dans Questions, elle choisit « Répondre et reprendre ».',
        'At home Léa opens the same workspace. In Questions, she selects “Reply and resume”.',
      ),
      l(
        'Même compte, service partagé. Seul le poste qui détient le ticket relance l’agent. La réponse ne valide aucune livraison.',
        'Same account and shared service. Only the device holding the ticket resumes the agent. Answering never approves delivery.',
      ),
      l(
        'Léa répond dans Questions à la maison. Le service transmet la décision. Le bureau vérifie les droits, la version, les fichiers et le budget. La maison n’exécute aucun agent.',
        'Léa replies in Questions at home. The service forwards her decision. Work checks rights, revision, files and budget. Home starts no agent.',
      ) +
        ' ' +
        answer,
    ),
    moment(
      [
        [0, 'running'],
        [4150, 'pending'],
        [8500, 'passed'],
      ],
      'api',
      l('API', 'API'),
      '08:22',
      l('De retour au bureau, Léa vérifie le nouveau tarif', 'Back at work, Léa checks the new fee'),
      pair(
        tile(
          'f-control',
          flag('terminal', 'API · fee.js'),
          `<div class="formula"><code>${type('afterDiscount >= 50 ? 0 : 5', 150, 2150)}</code></div>` +
            row('check', l('49 € → port', '$49 → shipping'), money(5), 'green', 2400) +
            row('check', l('50 € → port', '$50 → shipping'), money(0), 'green', 3100) +
            row('check', l('52 € − 4 € → port', '$52 − $4 → shipping'), money(5), 'green', 3800),
        ),
        tile(
          'peach',
          flag('brand', l('Chat · Bureau', 'Chat · Work')),
          bot(
            l(
              'Les trois cas passent. Intégrer l’API f2ad3e6 ?',
              'Three checks passed. Integrate API f2ad3e6?',
            ),
            4150,
          ) + response(approveCommit(l), 6900, 8250),
        ),
      ),
      l(
        'La réponse doit aussi protéger les prochains paniers. L’agent en fait un test de non-régression.',
        'Léa’s answer should protect future carts too. The agent turns the decision into a regression test.',
      ),
      l(
        'Le cas qui a bloqué l’agent devient un test. Léa autorise cette version de l’API. Le travail de la boutique peut commencer.',
        'The blocking question becomes a test. Léa approves this API revision. Work on the shop can now begin.',
      ),
      l(
        'Le seuil est calculé après remise. Le test du panier remisé vérifie que le port reste à 5 €. Léa valide le commit testé depuis le poste du bureau.',
        'The threshold now applies after the coupon. The discounted-cart check expects a $5 fee. Léa approves the tested commit on Work.',
      ),
    ),
    moment(
      'passed',
      'share',
      l('Équipe', 'Team'),
      '08:24',
      l('Que partage Noé avec la boutique ?', 'What does Noé share with the shop?'),
      `<div class="f-envelope">${pair(
        tile(
          'peach',
          flag('people', l('Noé · responsable API', 'Noé · API manager')),
          row(
            'link',
            l('Fiche publiée', 'Published contract'),
            l('Pour la boutique', 'For shop'),
            'green',
            600,
          ) +
            row(
              'lock',
              l('Autres tickets API', 'Other API tickets'),
              l('Privés', 'Private'),
              'muted',
              1700,
            ) +
            row('lock', l('Historique du chat', 'Chat history'), l('Local', 'Local'), 'muted', 2400),
        ),
        tile(
          'iris',
          flag('terminal', shopAgent + ' · #32'),
          waiting(l('Fiche d’interface demandée', 'Requesting the interface card')) +
            cue(4100, '<code>{ "shipping": 0 }</code>', 'formula') +
            row('check', l('Zéro signifie', 'Zero means'), free, 'green', 4750) +
            row('branch', l('Version de l’API', 'API revision'), 'f2ad3e6', '', 5700),
        ),
      )}${exchange('API', l('Fiche d’interface', 'API contract'), shop, 2200)}</div>`,
      l(
        'La boutique demande la fiche de Noé. Partager cette règle ne lui donne aucun droit sur le dépôt Git de l’API.',
        'The shop ticket requests Noé’s interface card. Sharing this rule grants no access to the API repository.',
      ),
      l(
        'Noé a partagé la règle « zéro = offert ». La boutique utilise cette règle sans voir les autres tickets de l’API.',
        'Noé shared the rule “zero means free”. The shop can use the rule without access to the other API tickets.',
      ),
      l(
        'Le ticket de la boutique demande cette fiche. Il reçoit le contrat et la référence de la version livrée. Partager la fiche ne donne pas accès à Git. Léa a déjà accès aux deux dépôts pour le test commun.',
        'The shop ticket requests the interface card. It receives the contract and the delivered revision. The card grants no Git access. Léa already has access to both repositories for joint testing.',
      ),
    ),
    moment(
      [
        [0, 'passed'],
        [6700, 'held'],
      ],
      'joint',
      l('Test', 'Block'),
      '08:39',
      l('Deux projets au vert, un panier encore faux', 'Both projects pass. The cart is still wrong.'),
      `<div class="f-joint">
       <div class="joint-sources">${cue(400, flag('check', 'API · f2ad3e6', 'green'))}
         ${cue(1350, flag('check', l('Boutique · tests locaux', 'Shop · local tests'), 'green'))}</div>
       <div class="f-execution">${cue(2200, `<b>API</b><code>shipping = 0</code>`)}<i data-tween="2700,4500"></i>
        ${cue(4000, `<b>${shop}</b><code>shipping || 5</code>`)}<i data-tween="4550,5900"></i>
        ${cue(5550, `<b>Total</b><strong class="red">${money(55)} ≠ ${money(50)}</strong>`)}</div>
       ${cue(6700, flag('lock', l('Test commun en échec · boutique bloquée', 'Joint check failed · shop blocked'), 'red'), 'proof-stamp')}
     </div>`,
      l(
        'Les tests de la boutique couvrent un prix manquant et un port payant. Ils oublient le zéro renvoyé par l’API.',
        'The shop tests cover a missing fee and paid shipping. They miss the zero returned by the API.',
      ),
      l(
        'La boutique remplace 0 par 5. Le test avec l’API livrée bloque la boutique. L’API déjà intégrée reste en place.',
        'The shop replaces zero with five. A joint check against the actual API revision blocks shop delivery. The integrated API stays in place.',
      ),
      l(
        'Les tests séparés ont oublié cette combinaison. Le test commun configuré par l’équipe charge la version API livrée et la modification proposée. Le total est de 55 € au lieu de 50 €.',
        'Local tests missed the combination. The team’s joint check loads the delivered API revision and the proposed shop change. The cart totals $55 instead of $50.',
      ),
    ),
    moment(
      [
        [0, 'held'],
        [2350, 'passed'],
        [6850, 'checked'],
      ],
      'fix',
      l('Correctif', 'Fix'),
      '08:44',
      l('Le même agent corrige et repasse le test', 'The same agent fixes the bug and reruns the test'),
      pair(
        tile(
          'peach',
          flag('brand', l('Relais · Boutique', 'Relais · Shop')),
          row('lock', l('Journal du test', 'Check log'), l('Local', 'Local'), 'muted', 200) +
            row('refresh', l('Nouvel essai', 'Retry'), l('Automatique', 'Automatic'), 'amber', 1850) +
            bot(l('Total de 50 €. Intégrer a9c280b ?', 'The cart shows $50. Integrate a9c280b?'), 6850),
        ),
        tile(
          'f-control',
          flag('terminal', shopAgent),
          cue(3000, '<s>− shipping || 5</s>', 'formula red') +
            cue(3800, `<code>+ ${type('shipping ?? 5', 3800, 5040)}</code>`, 'formula green') +
            row('check', l('Suite locale', 'Local suite'), 'OK', 'green', 5500) +
            row('check', l('Test commun', 'Joint check'), money(50), 'green', 6300),
        ),
      ),
      l(
        'Relais signale l’échec au même agent. Le nouvel essai consomme du budget. Léa n’a rien à relancer.',
        'Relais reports the failure to the same agent. The retry uses budget. Léa has nothing to restart.',
      ),
      l(
        'Le repli à 5 € ne sert plus que si le tarif manque. Relais vérifie le nouveau code avant de demander l’accord.',
        'The $5 fallback now applies only when the fee is missing. Checks run on the corrected code before approval.',
      ),
      l(
        'Relais indique l’échec à l’agent. Celui-ci corrige le cas du zéro. Le journal du test commun reste local. Relais vérifie à nouveau les deux projets ensemble avant de proposer le commit de la boutique.',
        'Relais reports the failure and the same agent fixes the zero case. The joint log stays on the runner. Relais checks the two projects together again before proposing the shop commit.',
      ),
    ),
    moment(
      [
        [0, 'checked'],
        [2650, 'done'],
      ],
      'receipt',
      l('Bilan', 'Result'),
      '08:48',
      l('Le même panier, cette fois à 50 €', 'The same cart, now $50'),
      pair(
        `<div class="checkout-start">${cart(true)}${cue(4250, flag('circle', l('Deux versions intégrées', 'Both revisions integrated'), 'green'))}</div>`,
        `<div class="write-me">${response(approveCommit(l), 250, 2200)}
       ${row('pause', l('14 h d’attente', '14 h waiting'), l('0 appel', '0 calls'), 'green', 3250)}
       ${row('refresh', l('Réponse à distance', 'Remote reply'), l('1 reprise API', '1 API resume'), 'green', 4350)}
       ${row('lock', l('Erreur à 5 €', '$5 error'), l('Interceptée', 'Caught'), 'green', 5550)}</div>`,
        'cart-and-request',
      ),
      l(
        'Léa valide la version testée de la boutique. Chaque ticket garde la décision et le code vérifié.',
        'Léa approves the tested shop revision. Each ticket records the approval and the verified commit.',
      ),
      l(
        'Deux branches d’intégration, deux accords. La réponse et le correctif coûtent des tokens. Les 14 h d’attente sont illustratives.',
        'Two approvals, two integration branches. The reply and the correction use tokens. The 14-hour wait is illustrative.',
      ),
      l(
        'La boutique rejoint sa branche d’intégration après l’accord de Léa. Chaque ticket conserve sa décision et sa version. Il n’y a pas de déploiement automatique. Le scénario de nuit est illustratif.',
        'The shop reaches its integration branch after Léa approves. Each ticket keeps its decision and revision. There is no automatic production deployment. The overnight scenario is illustrative.',
      ),
    ),
  ];
}
