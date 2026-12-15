import { icon, esc } from './kit.mjs';

export const mark = '<span class="brandMark" aria-hidden="true"></span>';
export function machine(kind) {
  const shape = { database: 'layers', terminal: 'terminal', cloud: 'cloud' }[kind];
  return `<span class="machine tile-${kind}">${icon(shape, 34)}</span>`;
}

// This van, its moving wheels and the passing scenery share a road line.
const van = `<svg class="van" viewBox="0 0 220 204" aria-hidden="true" fill="none">
  <rect width="220" height="204" rx="19" fill="#ddd6ff"/>
  <circle cx="153" cy="58" r="36" fill="#fff4b1"/>
  <g class="clouds" fill="#fffaf5">
    <path d="M24 50c-1-8 7-14 16-11a16 16 0 0 1 31 1q14-3 15 10Z"/>
    <path d="M125 74c2-9 10-10 15-8 6-16 23-11 24 0q13-4 14 8Z"/>
  </g>
  <g class="street">
    <path d="M-50 151V95H14V76H43V111H65V91H88V121H112V85h20v42h37V92h29v19h20V79h40v72Z" fill="#b5a8eb"/>
    <path d="M-22 151v-31h34v8h21v-24h25v22h117v-15h14v11h50v29Z" fill="#9a87da"/>
    <path d="M23 90h11m-11 9h11m13 16h4m125-11h14m-14-6h14m-114 6h6" stroke="#ded8ff" stroke-width="4"/>
  </g>
  <path d="M0 147h220v38q0 19-19 19H19Q0 204 0 185Z" fill="#f3edff"/>
  <path class="road" d="M-60 178H300" stroke="#b09ce1" stroke-width="4" stroke-linecap="round" stroke-dasharray="27 23"/>
  <g class="parcel-van">
    <ellipse cx="113" cy="163" rx="86" ry="5" fill="#413362" opacity=".18"/>
    <g class="chassis">
      <path d="M34 146V80a9 9 0 0 1 9-9h80a8 8 0 0 1 8 8v67" fill="#fc6c3e"/>
      <path d="M35 83V79a7 7 0 0 1 7-7h80" stroke="#ffac85" stroke-width="3" stroke-linecap="round"/>
      <path d="M130 90h24q9 0 14 9l13 22h7q6 0 6 6v20h-64Z" fill="#fff9ee"/>
      <path d="M142 99h13q3 0 6 5l9 15h-28Z" fill="#392f56"/>
      <path d="m148 99.5 9 19h-7l-7-15v-4Z" fill="#816bb2"/>
      <rect x="187" y="126" width="7" height="8" rx="2" fill="#f2bc50"/>
      <path d="M142 125h7" stroke="#312443" stroke-width="3" stroke-linecap="round"/>
      <rect x="30" y="141" width="167" height="10" rx="4" fill="#362c48"/>
      <rect x="30" y="127" width="7" height="9" rx="2" fill="#fff5a4"/>
      <path d="M94 88 114 99v23l-20 11-21-11V99Z" fill="#fff6e3"/>
      <path d="m74 99 20 11 19-11m-19 11v22m-10-38 20 11v9" stroke="#fc6c3e" stroke-width="3" stroke-linejoin="round"/>
      <path d="M65 105H50m15 8H44m21 8h-8" stroke="#ffefa8" stroke-width="3" stroke-linecap="round"/>
    </g>
    ${[63, 164].map((x) => `<g transform="translate(${x} 149)"><g class="wheel"><circle r="16" fill="#272036"/><circle r="8" fill="#fbf8ff"/><circle r="4" fill="#ad9ed9"/><path d="M-10-6a12 12 0 0 1 11-6" stroke="#615776" stroke-width="2" stroke-linecap="round"/></g></g>`).join('')}
  </g>
  <g class="glints" fill="#fff">
    <path d="m110 20 3 10 9 3-9 3-3 10-3-10-9-3 9-3ZM17 101l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>
    <path d="m192 67 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>
  </g>
</svg>`;

const timed = (ms) => (ms ? ` data-at="${ms}"` : '');
const label = (shape, title, small = '') =>
  `<div class="art-label">${shape === 'brand' ? mark : icon(shape, 18)}<b>${esc(title)}</b>${small ? `<small>${esc(small)}</small>` : ''}</div>`;
const card = (head, inside, kind = '') =>
  `<div class="prop ${kind}">${head}<div class="paper">${inside}</div></div>`;
const line = (shape, text, tail = '', tone = '', ms = 0) =>
  `<div class="ledger-row ${tone}"${timed(ms)}>${icon(shape, 16)}<span>${esc(text)}</span>${tail ? `<b>${esc(tail)}</b>` : ''}</div>`;
const bar = (subject, accent = false) =>
  `<span class="thread-label ${accent ? 'selected' : ''}">${icon('chat', 15)}${esc(subject)}</span>`;
const code = (text, tone = '', ms = 0) =>
  `<div class="patch-line ${tone}"${timed(ms)}><span>${tone === 'added' ? '+' : tone === 'removed' ? '−' : ' '}</span><code>${esc(text)}</code></div>`;
const stamp = (text, ms = 0, shape = 'check') =>
  `<div class="fact-stamp"${timed(ms)}>${icon(shape, 18)}${esc(text)}</div>`;
const note = (text, ms = 0, style = '') => `<div class="letter ${style}"${timed(ms)}>${esc(text)}</div>`;
const route = `<div class="transfer-lane">${icon('arrow', 21)}<i data-at="1900">${icon('tickets', 21)}</i></div>`;
const rollover = (from, to, ms) =>
  `<span class="roll" data-at="${ms}"><span>${esc(from)}</span><b>${esc(to)}</b></span>`;
export function draw({ l }, scene) {
  const money = (n) => l(n + ' €', '$' + n);
  const title = l('Panier', 'Cart'),
    file = l('panier.js', 'cart.js'),
    test = l('panier.test.js', 'cart.test.js');
  const topic = l('Livraison', 'Shipping'),
    shop = l('Boutique', 'Shop');
  const say = (text, ms = 0) =>
    `<div class="movie-answer"${timed(ms)}><b>${l('Toi', 'You')}</b>${esc(text)}</div>`;
  const corrected = (from, to, ms) =>
    `<span class="changed-price"><del>${esc(from)}</del><b data-at="${ms}">${esc(to)}</b></span>`;
  const receipt = (
    fixed = false,
    cross = false,
  ) => `<div class="invoice ${fixed ? 'fixed' : ''}">${van}<div class="receipt-paper">
      <div class="receipt-head">${icon('box', 20)}${title}</div>
      <div class="bill-row">${l('Articles', 'Items')}<b>${money(50)}</b></div>
      <div class="bill-row">${topic}${fixed ? corrected(money(5), cross ? l('Offerte', 'Free') : money(0), 1250) : `<b class="tax">${money(5)}</b>`}</div>
      <div class="bill-row sum">Total${fixed ? corrected(money(55), money(50), 2350) : `<b>${money(55)}</b>`}</div>
    </div></div>${fixed ? stamp(cross ? l('API et boutique livrées', 'API and shop delivered') : l('Intégré sur relais/boutique/integration', 'Landed on relais/shop/integration'), 4950, 'branch') : `<div class="goal">${icon('arrow', 18)}${l('Objectif', 'Goal')} <b>${money(50)} ${l('au total', 'total')}</b></div>`}`;
  const amount = l('apresRemise', 'afterDiscount');
  const edit = (simple, ms = 0) =>
    code('return 5', 'removed') + code(`return ${simple ? 'total' : amount} >= 50 ? 0 : 5`, 'added', ms);
  const free = l('Offerte', 'Free');
  const check = (name, cost, ms) =>
    `<div class="test-line"${timed(ms)}><span>${name}</span><b>${cost}</b><i class="pass">${icon('check', 16)}</i></div>`;
  const discount = `<div class="coupon-math">
     <span>${icon('box', 17)}${money(52)}</span>
     <b data-at="1100">${l('Promo', 'Coupon')} −${money(4)}</b>
     <span data-at="2450">${icon('arrow', 18)}<strong>${money(48)}</strong></span>
    </div>`;
  const issue = l(
    'On passe sous 50 €. On offre quand même le port ?',
    'It’s below $50 after the coupon. Is shipping still free?',
  );
  const answer = l('Utilise le montant après remise.', 'Use the discounted amount.');
  const acceptDelivery = l('Je valide cette livraison.', 'I approve this delivery.');
  const question = label('point', l('Fenêtre Questions', 'Questions window'), shop);
  const typo = l('Livraion', 'Shiping'),
    labels = l('libelles.js', 'labels.js');
  const proof = l('Tests réussis', 'Tests passed');
  const heading = label('terminal', file, l('Copie de travail', 'Working copy'));
  const two = (left, right) => `<div class="passage">${left}${route}${right}</div>`;
  const sheet = (shape, title, text, ms = 0) =>
    `<div class="notelet"${timed(ms)}>${label(shape, title)}<div>${text}</div></div>`;
  switch (scene) {
    case 'before':
      return receipt();
    case 'after':
      return receipt(true);
    case 'cross-end':
      return receipt(true, true);
    case 'ticket-coupons':
    case 'ticket':
      return (
        two(
          sheet(
            'chat',
            l('Ton chat', 'Your chat'),
            bar('Logo') + bar(l('Traductions', 'Translations')) + bar(topic, true),
          ),
          sheet(
            'tickets',
            l('Ticket', 'Ticket'),
            `<strong>${topic}</strong><span>${l('Gratuite dès 50 €', 'Free from $50')}</span><span class="with-icon">${icon('check', 16)}${scene === 'ticket-coupons' ? l('Seuil et promo', 'Cutoff and coupon') : l('Tester la limite', 'Test the cutoff')}</span>`,
            2850,
          ),
        ) +
        note(
          l(
            'L’agent n’a pas à relire tout le chat.',
            'The agent doesn’t have to reread the entire chat.',
          ),
          4350,
          'takeaway',
        )
      );
    case 'locate':
      return (
        card(
          label('search', l('Lecture seule', 'Read only'), l('Session Jaunt', 'Jaunt session')),
          line('terminal', file, l('Calcul des frais', 'Shipping rule'), '', 790) +
            line('check', test, l('Tests existants', 'Existing tests'), '', 2180) +
            note(
              l('Le plan suffit. Seul le panier change.', 'The plan covers it. Only the cart changes.'),
              3800,
              'agent-note',
            ),
          'files',
        ) + say(l('Je valide le plan.', 'I approve the plan.'), 6950)
      );
    case 'plan':
      return (
        card(
          label('lock', l('Plan proposé', 'Proposed plan'), l('Session Jaunt', 'Jaunt session')),
          line('terminal', l('Modifier le calcul du port', 'Change the shipping calculation')) +
            line(
              'check',
              l('Tester 49 €, 50 € et une promo', 'Test $49, $50 and a coupon'),
              '',
              '',
              1750,
            ) +
            say(l('Demande un second avis.', 'Get a second opinion.'), 3650) +
            line(
              'search',
              l('Avis en lecture seule ?', 'Read-only opinion?'),
              l('Max. 0,75 $', '$0.75 limit'),
              '',
              6450,
            ),
          'plan-card',
        ) + say(l('Oui.', 'Yes.'), 9550)
      );
    case 'alert':
      return card(
        label('terminal', l('Version en cours', 'Work in progress'), file),
        line('check', l('Travail enregistré', 'Work saved'), '', 'green', 950) +
          `<div class="incoming" data-at="3100">${label('point', l('Questions · Boutique', 'Questions · Shop'))}${note(l('La remise compte-t-elle pour le seuil de 50 € ?', 'Do discounts count towards the $50 cutoff?'))}</div>`,
      );
    case 'pause':
      return (
        `<div class="sleeping">${sheet('clock', l('Temps écoulé', 'Time elapsed'), rollover('00:00', '10:00', 2800))}
      ${sheet('pause', l('Appels à Claude', 'Claude calls'), '<b class="zero">0</b>')}</div>` +
        note(
          l('Relais attend le signal de ta réponse.', 'Relais resumes work when you reply.'),
          3600,
          'takeaway',
        )
      );
    case 'question':
      return (
        card(
          question,
          discount +
            note(issue, 3100) +
            `<div class="reply-track" data-at="4050">${
              line('pause', l('Agent en pause', 'Agent paused'), l('0 appel', '0 calls'), 'hold') +
              line('check', l('Réponse transmise', 'Reply sent'), shop, 'sent', 9900) +
              line(
                'refresh',
                l('Reprise en cours', 'Resuming work'),
                l('Même ticket', 'Same ticket'),
                'waking',
                12800,
              )
            }</div>`,
          'asking',
        ) + say(answer, 7700)
      );
    case 'resume':
      return card(
        label('refresh', l('Reprise du ticket', 'Resuming the ticket'), shop),
        line('check', l('Fichiers inchangés', 'Files unchanged'), '', 'green', 700) +
          line('check', l('Budget disponible', 'Budget remaining'), '', 'green', 1800) +
          note(
            l(
              'Je calcule le port sur 48 €. Le client paiera donc 5 € de livraison.',
              'I’ll use $48 for the calculation. The customer will pay $5 for shipping.',
            ),
            3500,
            'agent-note',
          ),
      );
    case 'simple-edit':
    case 'edit': {
      const simple = scene === 'simple-edit';
      return (
        card(heading, edit(simple, 2800), 'editor') +
        note(
          simple
            ? l(
                'À 50 € et au-delà, le port passe de 5 € à 0 €.',
                'For orders of $50 or more, shipping drops from $5 to $0.',
              )
            : l(
                'Le montant après remise détermine les frais.',
                'The discounted total determines the fee.',
              ),
          4550,
          'takeaway',
        )
      );
    }
    case 'simple-tests':
    case 'tests':
      return (
        card(
          label('terminal', 'node --test', test),
          `<div class="test-head"><span>${title}</span>${topic}<i></i></div>` +
            check(money(49), money(5), 950) +
            check(money(50), money(0), 2370) +
            (scene === 'tests'
              ? check(l('52 € réduits à 48 €', '$52 reduced to $48'), money(5), 3800)
              : ''),
          'test-paper',
        ) + stamp(l('Contrôles exécutés sans appel à Claude', 'Checks run without a Claude call'), 5300)
      );
    case 'review':
      return card(
        label('eye', l('Relecture indépendante', 'Independent review'), 'a9c280b'),
        line('chat', l('Règle validée', 'Agreed rule'), l('Après remise', 'After discount')) +
          line('terminal', file, l('48 € → 5 € de port', '$48 → $5 fee'), 'green', 2300) +
          note(
            l('Le calcul et le test respectent ta réponse.', 'The code and test match your answer.'),
            4200,
            'agent-note',
          ),
      );
    case 'simple-approval':
    case 'approval':
      return (
        card(
          label('branch', file, scene === 'simple-approval' ? 'e6f4a13' : 'a9c280b'),
          edit(scene === 'simple-approval') +
            line('check', proof, scene === 'simple-approval' ? '2 / 2' : '3 / 3', 'green', 1850),
          'editor',
        ) + say(acceptDelivery, 6100)
      );
    case 'scope':
      return (
        card(
          label('layers', l('Espace Studio', 'Studio workspace')),
          line('tickets', '1 · API', l('Calcul des frais', 'Calculate fee')) +
            line('tickets', '2 · ' + shop, l('Attend l’API', 'Waits for API'), '', 1400),
        ) + say(l('Oui.', 'Yes.'), 4650)
      );
    case 'api':
      return (
        card(
          label('terminal', 'API', 'f2ad3e6'),
          line('box', title, money(50)) +
            line('arrow', l('Frais renvoyés', 'Returned fee'), money(0), 'green', 1850) +
            line('check', proof, '', 'green', 3240),
        ) + say(acceptDelivery, 5350)
      );
    case 'contract':
      return (
        two(
          sheet('box', 'API', `<strong>f2ad3e6</strong><span>shipping = 0</span>`),
          sheet(
            'tickets',
            shop,
            `<strong>${l('Fiche API', 'API note')}</strong><span>${l('0 = port offert', '0 = free shipping')}</span>`,
            2600,
          ),
        ) +
        note(
          l('Le chat de l’API reste dans son projet.', 'The API chat stays in its own project.'),
          4100,
          'takeaway',
        )
      );
    case 'shop':
      return (
        card(
          heading,
          code('shipping === 0') + code(`? "${free}"`, 'added', 1750) + code(': format(shipping)'),
          'editor',
        ) + stamp(l('Dans le panier · Livraison offerte', 'In the cart · Free shipping'), 4500, 'box')
      );
    case 'joint':
      return (
        card(
          label('link', l('Test commun', 'Joint test'), 'f2ad3e6 + a9c280b'),
          line('box', 'API', l('0 € pour 50 €', '$0 on $50'), 'green', 1450) +
            line('monitor', shop, l('Livraison offerte', 'Free shipping'), 'green', 3250),
        ) + say(acceptDelivery, 7150)
      );
    case 'typo':
      return (
        card(
          label('tickets', l('Ticket Express', 'Express ticket'), labels),
          code(typo, 'removed') + code(topic, 'added', 1900),
          'editor',
        ) + stamp(l('Aucun agent supplémentaire', 'No additional agent'), 4100, 'bolt')
      );
    case 'typo-tests':
      return card(
        label('terminal', 'node --test', labels),
        line('check', l('Un seul texte à remplacer', 'Exactly one match'), '', 'green', 900) +
          line('check', l('Libellé corrigé', 'Label fixed'), '', 'green', 2450) +
          line('check', proof, '', 'green', 3850),
      );
    case 'typo-end':
      return (
        card(
          label('eye', l('Résumé du panier', 'Cart summary'), shop),
          `<div class="bill-row">${rollover(typo, topic, 1600)}<b>${money(5)}</b></div>`,
        ) +
        say(acceptDelivery, 3800) +
        stamp(l('Ticket livré, tests conservés', 'Ticket delivered, test results saved'), 6100)
      );
    default:
      throw new Error('Unknown scene ' + scene);
  }
}
