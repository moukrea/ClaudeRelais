import { icon, esc } from './kit.mjs';
import { draw, mark } from './illustrations.mjs';

// A sequence is the single source for the film, the step list and the
// accessible transcript. The same order is used at every viewport width.
function story({ l }, kind) {
  const request = l(
    'Dans ma boutique, la livraison coûte 5 €. Offre-la dès 50 € d’achats et teste la limite.',
    'My shop charges $5 for shipping. Make it free for orders of $50 or more and test the cutoff.',
  );
  const you = l('Ta demande', 'Your request');
  const lead = l('Orchestrateur', 'Orchestrator');
  const dev = l('Implémenteur', 'Implementer');
  const checks = l('Tests', 'Tests');
  const approval = l('Ton accord', 'Your approval');
  const delivered = l('Intégration', 'Integration');
  const intro = [
    'request',
    'chat',
    you,
    l('Aujourd’hui, un panier de 50 € revient à 55 €.', 'Today, a $50 order costs the customer $55.'),
    'before',
    l(
      'Le client paie 5 € de port. Tu veux ramener le total à 50 €.',
      'The customer pays $5 for shipping. You want the total to come down to $50.',
    ),
  ];
  const ticket = [
    'lead',
    'brand',
    lead,
    l(
      'L’orchestrateur résume ta demande en un ticket.',
      'The orchestrator turns your request into one ticket.',
    ),
    kind === 'team' ? 'ticket-coupons' : 'ticket',
    kind === 'team'
      ? l(
          'Le ticket décrit la gratuité dès 50 € et les tests du seuil et des codes promo. Les échanges sur le logo et les traductions restent dans ton chat.',
          'The ticket describes free shipping from $50 and tests for the cutoff and coupons. Your logo and translation discussions stay in the chat.',
        )
      : l(
          'Un ticket résume la règle de livraison et les tests à faire. Les échanges sur le logo et les traductions restent dans ton chat.',
          'One ticket contains the shipping rule and the tests to run. The logo and translation discussions stay in your chat.',
        ),
  ];
  const ask = [
    'ask',
    'point',
    dev,
    l(
      'Une remise change le montant. L’agent te demande de trancher.',
      'A discount changes the total. The agent asks you to decide.',
    ),
    'question',
    l(
      'La fenêtre Questions s’ouvre. Un panier de 52 € passe à 48 € après remise. Le port est-il offert ? Tu réponds de compter le montant après remise.',
      'The Questions window opens. A coupon brings a $52 order down to $48. Does it ship free? You say to use the discounted amount.',
    ),
  ];
  const work = [
    'resume',
    'refresh',
    l('Reprise', 'Resume'),
    l('Ta réponse réveille uniquement l’implémenteur.', 'Your reply wakes only the implementer.'),
    'edit',
    l(
      'L’agent reprend le même ticket. Le calcul du port utilise le total après remise. Il travaille sur une copie du projet.',
      'The agent resumes the same ticket. It uses the discounted total to calculate shipping in an isolated copy of the project.',
    ),
  ];
  const tests = [
    'checks',
    'check',
    checks,
    l(
      'Relais vérifie le seuil avec les tests du projet.',
      'Relais runs the project tests at the cutoff.',
    ),
    'tests',
    l(
      'À 49 €, le port coûte 5 €. Dès 50 €, il est offert. Un panier ramené de 52 € à 48 € garde ses 5 € de port.',
      'Shipping costs $5 at $49 and is free at $50. An order discounted from $52 to $48 still costs $5 to ship.',
    ),
  ];
  const approve = [
    'approve',
    'eye',
    approval,
    l(
      'Tu relis le changement avant de donner ton accord.',
      'You review the change before approving it.',
    ),
    'approval',
    l(
      'Le diff, les tests et la version a9c280b sont réunis dans le chat. Tu valides cette version.',
      'The chat shows the diff, test results and revision a9c280b together. You approve this revision.',
    ),
  ];
  const result = [
    'done',
    'branch',
    delivered,
    l(
      'Dans la version validée, le panier coûte bien 50 €.',
      'The approved revision brings the order total down to $50.',
    ),
    'after',
    l(
      'Le port passe de 5 € à 0 €. La version validée rejoint la branche relais/boutique/integration. La branche main reste intacte.',
      'Shipping drops from $5 to $0. The approved change lands on relais/shop/integration. The main branch stays untouched.',
    ),
  ];
  if (kind === 'overview')
    return [
      request,
      [
        intro,
        ticket,
        [
          'worker',
          'terminal',
          dev,
          l(
            'L’agent modifie le calcul des frais de port.',
            'The agent changes how shipping is calculated.',
          ),
          'simple-edit',
          l(
            'L’implémenteur remplace les frais fixes par une règle qui offre la livraison dès 50 €. Ta branche reste intacte.',
            'The implementer replaces the flat fee with a rule that makes shipping free at $50. Your branch stays untouched.',
          ),
        ],
        [
          'checks',
          'check',
          checks,
          tests[3],
          'simple-tests',
          l(
            'Relais lance les tests localement. Les frais sont de 5 € pour 49 € d’achats et de 0 € pour 50 €.',
            'Relais runs the tests locally. Shipping costs $5 on a $49 order and $0 on a $50 order.',
          ),
        ],
        [
          'approve',
          'eye',
          approval,
          approve[3],
          'simple-approval',
          approve[5].replace('a9c280b', 'e6f4a13'),
        ],
        result,
      ],
    ];
  if (kind === 'team')
    return [
      l(
        'Offre les 5 € de port dès 50 € d’achats. Teste le seuil et les codes promo.',
        'Waive $5 shipping on orders of $50 or more. Test the cutoff and coupon codes.',
      ),
      [
        intro,
        ticket,
        [
          'plan',
          'lock',
          l('Planificateur', 'Planner'),
          l('Le paiement est protégé. Voici le plan.', 'Checkout is protected. Here’s the plan.'),
          'plan',
          l(
            'L’agent propose de modifier le calcul et de tester 49 €, 50 € et une promo. Tu demandes un second avis et confirmes la consultation en lecture seule, limitée à 0,75 $.',
            'The planner proposes changing the calculation and testing $49, $50 and a coupon. You request a second opinion and confirm a read-only consultation with a $0.75 limit.',
          ),
        ],
        [
          'consult',
          'search',
          l('Consultant', 'Consultant'),
          l(
            'Le consultant vérifie le plan dans le code.',
            'The consultant checks the plan against the code.',
          ),
          'locate',
          l(
            'Le consultant retrouve le calcul et les tests. Il confirme que le changement reste limité au panier. Tu valides le plan avant les modifications.',
            'The consultant finds the calculation and tests, then confirms that only the cart needs to change. You approve the plan before any edits.',
          ),
        ],
        ask,
        work,
        tests,
        [
          'review',
          'eye',
          l('Relecteur', 'Reviewer'),
          l(
            'Un autre agent contrôle le calcul après remise.',
            'A second agent reviews how discounts affect shipping.',
          ),
          'review',
          l(
            'Le relecteur compare la règle au code et aux tests. Il confirme que le seuil s’applique après remise.',
            'The reviewer compares the rule, the code and the tests. The threshold is applied after discounts.',
          ),
        ],
        approve,
        result,
      ],
    ];
  if (kind === 'questions')
    return [
      request,
      [
        [
          'ask',
          'point',
          l('Alerte', 'Alert'),
          l('Une question arrive pendant que tu travailles.', 'A question arrives while you work.'),
          'alert',
          l(
            'L’implémenteur enregistre son travail et t’envoie une question sur les codes promo. La fenêtre s’ouvre toute seule.',
            'The implementer saves its work and sends a question about discounts. The window opens automatically.',
          ),
        ],
        [
          'pause',
          'pause',
          l('Attente', 'Waiting'),
          l('Le ticket attend. Claude ne tourne plus.', 'The ticket waits. Claude stops running.'),
          'pause',
          l(
            'Le poste reçoit les changements du ticket. Même après dix minutes, cette attente a coûté zéro appel à Claude.',
            'Your device listens for ticket changes. Ten minutes of waiting costs zero Claude calls.',
          ),
        ],
        [
          'answer',
          'chat',
          l('Ta réponse', 'Your reply'),
          l('Ta réponse rejoint le bon ticket.', 'Your answer goes to the right ticket.'),
          'question',
          ask[5],
        ],
        [
          'resume',
          'refresh',
          l('Reprise', 'Resume'),
          work[3],
          'resume',
          l(
            'Le poste d’origine vérifie les fichiers et le budget restant. L’agent reprend avec ta réponse. La livraison demandera ton accord.',
            'The original device checks the files and remaining budget. The agent resumes with your answer. Delivery still requires approval.',
          ),
        ],
      ],
    ];
  if (kind === 'cross')
    return [
      l(
        'Dès 50 € d’achats, offre la livraison dans l’API et affiche-la dans la boutique. Teste les deux ensemble.',
        'Make shipping free from $50 in the API and show it in the shop. Test them together.',
      ),
      [
        [
          'lead',
          'brand',
          lead,
          l('Créer ces deux tickets dans cet ordre ?', 'Create these two tickets in this order?'),
          'scope',
          l(
            'L’orchestrateur de l’espace crée un ticket par dépôt. La boutique attend la livraison de l’API.',
            'The workspace orchestrator creates a ticket in each repository. The shop waits for the API change to land.',
          ),
        ],
        [
          'api',
          'box',
          'API',
          l(
            'L’API calcule le port. Tu valides sa version.',
            'The API calculates shipping. You approve its revision.',
          ),
          'api',
          l(
            'Le premier agent fait passer le port à 0 € dès 50 €. Les tests passent et tu valides f2ad3e6.',
            'The first agent changes the fee to $0 at $50. Tests pass and you approve f2ad3e6.',
          ),
        ],
        [
          'contract',
          'link',
          l('Transmission', 'Handoff'),
          l(
            'La boutique reçoit la règle et la version de l’API.',
            'The shop receives the API rule and revision.',
          ),
          'contract',
          l(
            'La fiche partagée indique que zéro signifie gratuit. La conversation de l’API reste dans ce projet.',
            'The shared note says that zero means free. The API chat stays in its own project.',
          ),
        ],
        [
          'worker',
          'terminal',
          l('Boutique', 'Shop'),
          l(
            'La boutique affiche « Offerte » pour un port à zéro.',
            'The shop displays “Free” when shipping costs $0.',
          ),
          'shop',
          l(
            'L’agent de la boutique adapte le récapitulatif du panier à la nouvelle réponse de l’API.',
            'The shop agent updates the order summary to match the new API response.',
          ),
        ],
        [
          'fix',
          'check',
          l('Test commun', 'Joint test'),
          l('Relais vérifie les deux versions ensemble.', 'Relais tests both revisions together.'),
          'joint',
          l(
            'La boutique passe le test avec la version livrée de l’API. Tu valides la version a9c280b de la boutique.',
            'The shop passes its check against the delivered API revision. You approve shop revision a9c280b.',
          ),
        ],
        [
          'done',
          'branch',
          delivered,
          l(
            'Les deux tickets sont livrés. Le client voit le bon prix.',
            'Both tickets are delivered. The customer sees the right price.',
          ),
          'cross-end',
          l(
            'Le client voit 50 € d’achats et la livraison offerte. Chaque dépôt garde son propre historique.',
            'The customer sees $50 of items and free shipping. Each repository keeps its own history.',
          ),
        ],
      ],
    ];
  return [
    l(
      'Dans libelles.js, corrige « Livraion » en « Livraison ».',
      'In labels.js, change “Shiping” to “Shipping”.',
    ),
    [
      [
        'brief',
        'bolt',
        'Express',
        l('L’orchestrateur fournit la correction exacte.', 'The orchestrator supplies the exact edit.'),
        'typo',
        l(
          'Relais ouvre un ticket. La correction est assez précise pour éviter un appel à un autre agent.',
          'Relais opens a ticket. The edit is precise enough to skip another agent call.',
        ),
      ],
      [
        'checks',
        'check',
        checks,
        l(
          'Relais vérifie le fichier et exécute les tests.',
          'Relais verifies the file and runs the tests.',
        ),
        'typo-tests',
        l(
          'Le texte d’origine est unique et les tests passent. Si le remplacement échouait, un implémenteur reprendrait ce ticket.',
          'The original text occurs once and tests pass. If the edit failed, an implementer would pick up this ticket.',
        ),
      ],
      [
        'done',
        'chat',
        approval,
        l('Tu confirmes la correction dans le chat.', 'You confirm the edit in chat.'),
        'typo-end',
        l(
          'Le ticket conserve le résultat et les contrôles. Aucun agent supplémentaire n’a été nécessaire.',
          'The ticket contains the result and checks. No extra agent was needed.',
        ),
      ],
    ],
  ];
}

export function relay(k, kind = 'team') {
  const { l } = k;
  const [prompt, steps] = story(k, kind);
  const number = (n) => String(n).padStart(2, '0');
  const duration = (headline, art) => {
    // Give each beat a full reading hold AFTER the last change. Never rely
    // on a tiny footer or ask the reader to press anything to continue.
    const words = (headline + ' ' + art.replace(/<[^>]+>/g, ' ')).trim().split(/\s+/).length;
    const final = Math.max(0, ...[...art.matchAll(/data-at="(\d+)"/g)].map((m) => Number(m[1])));
    return Math.max(14000, final + 11200, Math.ceil(words / 2.5) * 1000 + 4000);
  };
  const path = '~/Studio' + (kind === 'cross' ? '' : l('/boutique', '/shop'));
  const map = {
    request: l('55 € → 50 €', '$55 → $50'),
    lead:
      kind === 'cross'
        ? l('Deux tickets liés', 'Two linked tickets')
        : l('Un ticket ciblé', 'One focused ticket'),
    consult: l('Vérifie le plan', 'Checks the plan'),
    plan: l('Décrit les étapes', 'Outlines the steps'),
    ask:
      kind === 'questions'
        ? l('Question reçue', 'Question received')
        : l('Demande ton avis', 'Asks for input'),
    resume:
      kind === 'questions'
        ? l('Un seul réveil', 'One agent wakes')
        : l('Applique ta règle', 'Applies your rule'),
    checks:
      kind === 'express' ? l('Texte et tests', 'Text and tests') : l('49 € et 50 €', '$49 and $50'),
    review: l('Compare le code', 'Checks the code'),
    approve: l('Sur un commit', 'One exact commit'),
    done:
      kind === 'cross'
        ? l('Deux versions', 'Both revisions')
        : kind === 'express'
          ? l('Ticket livré', 'Ticket delivered')
          : l('Branche locale', 'Local branch'),
    pause: l('Zéro appel', 'Zero calls'),
    answer: l('Choix ou texte', 'Choice or text'),
    worker:
      kind === 'cross'
        ? l('Affiche le prix', 'Displays price')
        : l('Modifie le calcul', 'Edits the rule'),
    api: l('Calcule le port', 'Sets the fee'),
    contract: l('Règle partagée', 'Shared rule'),
    fix: l('API et boutique', 'API and shop'),
    brief: l('Correction exacte', 'Exact replacement'),
  };
  const glyph = (shape) => (shape === 'brand' ? mark : icon(shape, 17));
  return `<section class="reel reel-${kind}" data-reel="${kind}" aria-label="${l('Exemple animé', 'Animated example')}" ${kind === 'express' ? 'id="express" data-guide-anchor' : ''}>
    <div class="reel-head"><div class="stage-command">${mark}<span>${path}</span><b>❯</b><code>claude-relais</code></div>
    <div class="film-label">${l('Exemple animé', 'Animated example')}</div></div>
    <div class="assignment"><b>${l('Toi', 'You')}</b><span>${esc(prompt).replaceAll(/(\d+) €/g, '$1 €')}</span></div>
    <div class="storyboard"><div class="atlas" aria-hidden="true">
      <div class="route-thread"><div></div><i></i></div>
      ${steps.map(([id, shape, actor]) => `<div class="hub" data-node="${id}"><span class="model">${glyph(shape)}<i>${icon('check', 14)}</i></span><span class="who">${esc(actor)}<small>${esc(map[id])}</small></span></div>`).join('')}
    </div>
    <ol class="beats">
    ${steps
      .map(([id, shape, actor, headline, scene, description], i) => {
        const art = draw(k, scene).replaceAll(/(\d+) €/g, '$1 €');
        return `<li data-beat="${id}" data-ms="${duration(headline, art)}">
       <div class="beat-head"><span>${glyph(shape)}${esc(actor)}</span><small>${number(i + 1)} / ${number(steps.length)}</small></div>
       <div class="work-scene" aria-hidden="true"><div class="voice">${esc(headline).replaceAll(/(\d+) €/g, '$1 €')}</div>${art}</div>
       <div class="plain">${esc(description)}</div>
      </li>`;
      })
      .join('')}
    </ol></div><div class="playline" aria-hidden="true"></div>
  </section>`;
}
export function film(k) {
  const { l, link, section, p } = k;
  return (
    `<span id="demo-question" data-guide-anchor></span>` +
    relay(k) +
    `<div class="after">${link('#questions', l('Suivre une question', 'Follow a question'))}${link('#cross-project', l('Voir deux projets travailler ensemble', 'See two projects work together'), 'branch')}</div>` +
    section(
      l('Où sont les économies de tokens ?', 'Where does this save tokens?'),
      k.list(
        [
          l('Au départ', 'At handoff'),
          l(
            'Chaque agent reçoit le ticket et les extraits utiles. Les anciens échanges sur le logo ou la traduction restent dans le chat.',
            'Agents get the ticket and relevant excerpts. Earlier discussions about logos and translations stay in chat.',
          ),
        ],
        [
          l('En attente', 'While waiting'),
          l(
            'Le poste reçoit un événement quand tu réponds. Aucun modèle ne vérifie périodiquement tes messages.',
            'Your device receives an event when you reply. No model checks for messages on a timer.',
          ),
        ],
        [
          l('Aux tests', 'During checks'),
          l(
            'Le poste exécute les commandes. Seuls les résultats utiles remontent dans la conversation.',
            'The device runs the commands. Only relevant results go back to your chat.',
          ),
        ],
      ),
      link('#savings', l('Voir les mesures et leurs limites', 'See measurements and limits'), 'chart'),
    ) +
    section(
      l('Et pour une faute de frappe ?', 'What about a typo?'),
      p(
        l(
          'Une demande précise peut suffire à corriger un petit fichier. Si le changement échoue, un implémenteur reprend le même ticket.',
          'A precise request can be enough to fix a small file. If the edit fails, an implementer picks up the same ticket.',
        ),
      ),
    ) +
    relay(k, 'express')
  );
}
