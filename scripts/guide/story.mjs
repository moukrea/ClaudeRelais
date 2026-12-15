import {
  routes,
  panel,
  duet,
  chat,
  reply,
  line,
  statement,
  pass,
  patch,
  command,
  sample,
  fileName,
  docket,
  seal,
  receipt,
  terminalChat,
} from './illustrations.mjs';

// Each beat poses one question and puts the answer in two simultaneous views.
// Keep the speaker's words usable as-is in the native client (see walkthrough.test).
const beat = (id, shape, label, title, art, text) => ({ id, shape, label, title, art, text });
const delivery = (l) => l('Je valide cette livraison.', 'I approve this delivery.');
const question = (l) =>
  l(
    'Un panier de 52 € passe à 48 € après remise. Le port est offert ?',
    'A coupon cuts a $52 order to $48. Does it still ship free?',
  );
const answer = (l) => l('Utilise le montant après remise.', 'Use the discounted amount.');
const shipping = (l) =>
  l(
    'Je veux la livraison gratuite dès 50 € d’achats. Garde les 5 € en dessous et teste les deux cas.',
    'Make shipping free on orders of $50 or more. Keep the $5 fee below that and test both cases.',
  );
const branch = (l) => l('relais/boutique/integration', 'relais/shop/integration');
const source = (l) => l('panier.js', 'cart.js');
const spec = (l) => l('panier.test.js', 'cart.test.js');
const diff = (l, discount = true) =>
  patch(
    'return 5',
    'return ' + (discount ? l('apresRemise', 'afterDiscount') : 'total') + ' >= 50 ? 0 : 5',
  );
const results = (l, discount = true) =>
  command('node --test') +
  pass(l('Panier de 49 €', '$49 cart'), l('5 € de port', '$5 shipping'), 1400) +
  pass(l('Panier de 50 €', '$50 cart'), l('Port offert', 'Free shipping'), 3200) +
  (discount ? pass(l('52 € → 48 €', '$52 → $48'), l('5 € de port', '$5 shipping'), 5100) : '');
const chatWindow = (l, words) =>
  panel(l('Chat de Léa', 'Léa’s chat'), words, {
    shape: 'brand',
    hint: 'claude-relais',
    style: 'conversation',
  });
const behind = (actor, words, shape = 'terminal', hint = 'Jaunt') =>
  panel(actor, words, { shape, hint, style: 'backstage' });
const twoSessions = (l, direct, delegated) =>
  duet(
    panel('claude', direct, {
      hint: l('Dossier actuel', 'Current folder'),
      style: 'direct stage-command',
    }),
    panel('claude-relais', delegated, {
      shape: 'brand',
      hint: l('Copie isolée', 'Worktree'),
      style: 'delegated stage-command',
    }),
  );

const homeFile = (l) => l('accueil.js', 'home.js');
const homeTest = (l) => l('accueil.test.js', 'home.test.js');
const revision = 'a9c280b';
const draftRow = (l, at = 0) =>
  line('edit', homeFile(l), l('Brouillon de Léa', 'Léa’s draft'), at, 'mono draft-row');
const failure = (l, at = 0) =>
  line('close', homeTest(l), l('Titre manquant', 'Missing title'), at, 'failure mono');
const shippingChecks = (l, at) => pass(spec(l), l('3 cas réussis', '3 cases passed'), at);
const fullRun = (l, clean) =>
  command('node --test') +
  shippingChecks(l, 1400) +
  (clean
    ? pass(homeTest(l), l('Version de main', 'From main'), 3000) +
      seal(l('Suite réussie · ', 'Suite passed · ') + revision, 4600, 'branch')
    : failure(l, 3000) +
      line('point', l('Le brouillon bloque la suite', 'Draft breaks the suite'), '', 4600, 'bad-run'));
const cause = (step, text, en) => ({ ...step, why: [text, en] });

function comparison(l) {
  const [direct, delegated] = routes(l);
  const a = l(
    'Claude modifie le panier dans le dossier de Léa. Son brouillon de l’accueil y casse déjà un test.',
    'Claude edits the cart in Léa’s folder. Her unfinished home page already breaks a test there.',
  );
  const b = l(
    'Relais crée une copie Git à partir de main. Le brouillon reste dans le dossier de Léa.',
    'Relais creates a Git worktree from main. The draft stays in Léa’s folder.',
  );
  return [
    cause(
      beat(
        'request',
        'chat',
        l('Demande', 'Request'),
        l('Un correctif urgent au milieu d’un brouillon', 'An urgent fix in the middle of a redesign'),
        twoSessions(l, direct + statement(a), delegated + statement(b)),
        'claude · ' + a + ' claude-relais · ' + b,
      ),
      'Léa doit livrer le correctif du panier aujourd’hui. L’accueil peut attendre.',
      'Léa needs to ship the cart fix today. The new home page can wait.',
    ),
    cause(
      beat(
        'lead',
        'tickets',
        l('Contexte', 'Context'),
        l('Que reçoit la session qui code ?', 'What reaches the coding session?'),
        twoSessions(
          l,
          line('chat', l('Discussion sur l’accueil', 'Home page discussion'), '', 0, 'caption') +
            draftRow(l, 1400) +
            line('chat', l('Puis la demande sur le panier', 'Then the cart request'), '', 2700) +
            statement(
              l('Claude poursuit la conversation en cours.', 'Claude continues the same chat.'),
              3900,
            ),
          docket(
            l('Ticket · Port offert', 'Ticket · Free shipping'),
            line('box', l('Seuil de 50 €', 'Free from $50'), '', 1200) +
              line('terminal', source(l), spec(l), 2500),
          ) +
            statement(
              l(
                'L’agent reçoit les extraits utiles. La discussion sur l’accueil reste dans le chat.',
                'The agent gets relevant excerpts. The home page discussion stays in chat.',
              ),
              3900,
            ),
        ),
        l(
          'En direct, la discussion reprend là où Léa en était. Relais confie le seuil et les extraits du panier à une session séparée.',
          'In the direct session, the chat continues where Léa left off. Relais sends the cutoff and cart excerpts to a separate session.',
        ),
      ),
      'Relais évite de transmettre l’historique de l’accueil à l’agent du panier.',
      'Relais keeps the entire home page conversation out of the cart agent’s input.',
    ),
    cause(
      beat(
        'ask',
        'point',
        l('Remise', 'Coupon'),
        l('Un code promo fait passer le panier sous 50 €', 'A coupon drops the order below $50'),
        twoSessions(
          l,
          chat(question(l), 0, 'Claude', 'asking') +
            statement(l('Léa répond dans ce chat.', 'Léa replies in this chat.'), 2500) +
            chat(answer(l), 7700, 'Léa', 'identical'),
          line('point', l('Fenêtre Questions', 'Questions window'), '', 0, 'important') +
            chat(question(l), 1200, 'Agent', 'asking') +
            reply(answer(l), 7700),
        ),
        l(
          'Un panier de 52 € passe à 48 €. Léa choisit le montant après remise dans les deux cas. Avec Relais, la réponse suit le ticket et réveille la bonne session.',
          'A $52 cart falls to $48. Léa chooses the discounted amount in both cases. With Relais, her answer follows the ticket and resumes the right session.',
        ),
      ),
      'La fenêtre Questions retrouve le bon agent, même si Léa a changé de sujet.',
      'The Questions window routes the reply to the right agent even if Léa has moved on.',
    ),
    cause(
      beat(
        'worker',
        'terminal',
        l('Code', 'Code'),
        l('Même réponse, même correction', 'Same answer, same change'),
        twoSessions(
          l,
          fileName(source(l), l('Dossier de Léa', 'Léa’s folder')) + diff(l) + draftRow(l, 4200),
          fileName(source(l), l('Copie du ticket', 'Ticket worktree')) +
            diff(l) +
            line('branch', homeFile(l), l('Version de main', 'From main'), 4200, 'mono'),
        ),
        l(
          'Dans les deux cas, le panier calcule le port sur le montant après remise. Seule la copie du ticket contient la version validée de l’accueil.',
          'Both versions calculate the fee after discounts. Only the ticket worktree contains the committed home page.',
        ),
      ),
      'À 48 € après remise, le port reste à 5 €. C’est le même code des deux côtés.',
      'At $48 after discounts, shipping still costs $5. The code is identical on both sides.',
    ),
    cause(
      beat(
        'checks',
        'check',
        l('Tests', 'Tests'),
        l(
          'Pourquoi les mêmes tests donnent deux résultats',
          'Why the same checks give different results',
        ),
        twoSessions(l, fullRun(l, false), fullRun(l, true)),
        l(
          'Les trois cas du panier passent des deux côtés. Le test de l’accueil échoue seulement dans le dossier de Léa. La suite passe sur le commit du ticket.',
          'All three cart cases pass on both sides. The home page test fails only in Léa’s folder. The ticket commit passes the full suite.',
        ),
      ),
      'Le panier est correct des deux côtés. C’est le titre vide du brouillon qui casse la suite.',
      'Both cart fixes work. The draft’s missing title is what breaks the full suite.',
    ),
    cause(
      beat(
        'done',
        'branch',
        l('Livraison', 'Delivery'),
        l('Que reste-t-il à faire avant d’intégrer ?', 'What’s left to do before integration?'),
        twoSessions(
          l,
          line(
            'branch',
            l('Isoler le panier', 'Separate the cart fix'),
            l('À faire', 'To do'),
            0,
            'todo',
          ) +
            line(
              'refresh',
              l('Retester sans le brouillon', 'Retest without the draft'),
              l('À faire', 'To do'),
              1500,
              'todo',
            ) +
            chat(
              l(
                'Je peux préparer une copie Git propre et y rejouer les tests.',
                'I can prepare a clean worktree and rerun the tests there.',
              ),
              3000,
              'Claude',
            ),
          seal(l('Version isolée et testée · ', 'Isolated and tested · ') + revision, 500) +
            chat(l('Intégrer uniquement le panier ?', 'Integrate just the cart fix?'), 2100) +
            reply(delivery(l), 6100) +
            seal(l('Panier intégré · accueil intact', 'Cart integrated · draft intact'), 7400, 'branch'),
        ),
        l(
          'Claude Code peut aussi isoler le travail avec un worktree. Dans cette session directe, il reste à séparer et retester le correctif. Relais l’a fait dès le départ. Léa valide la version testée.',
          'Claude Code can also use a worktree. In this direct session the fix still needs to be isolated and retested. Relais did that from the start. Léa approves the tested version.',
        ),
      ),
      'Avec Relais, Léa peut valider le panier sans ranger son brouillon ni refaire les tests.',
      'With Relais, Léa can approve the cart fix without shelving her draft or rerunning the suite.',
    ),
  ];
}
const coupon = (l) => `<div class="coupon-math">
  <span>${l('52 €', '$52')}</span><b data-at="900">${l('Promo −4 €', 'Coupon −$4')}</b>
  <strong data-at="2050">= ${l('48 €', '$48')}</strong>
</div>`;
function decision(l, remote = false) {
  const respond = chat(question(l), 0, 'Agent', 'asking') + reply(answer(l), 8900);
  const events = `<div class="dispatch">
    <div class="hold">${line('pause', l('Agent en pause · 0 appel', 'Agent paused · 0 calls'))}</div>
    <div class="sent" data-at="9900">${line('chat', l('Réponse transmise', 'Answer sent'))}</div>
    <div class="waking" data-at="12800">${line('refresh', l('Même ticket · reprise en cours', 'Same ticket · resuming'))}</div>
  </div>`;
  return duet(
    panel(
      remote ? l('Maison · Questions', 'Home · Questions') : l('Fenêtre Questions', 'Questions window'),
      respond,
      { shape: 'point', style: 'conversation alert-pane', hint: l('Livraison', 'Shipping') },
    ),
    behind(
      remote ? l('Bureau · Agent', 'Work · Agent') : l('Implémenteur', 'Implementer'),
      coupon(l) + events,
    ),
    remote ? 'exchange' : '',
    'point',
  );
}
// The last person to receive information becomes the next source.
// Keep both sides explicit so a jump to any scene can stand on its own.
const passOn = (step, from, payload, to, mode = 'auto') => ({
  ...step,
  relay: { from, payload, to, mode },
});

function team(l, sensitive) {
  const agent = l('Implémenteur', 'Implementer');
  const lead = l('Orchestrateur', 'Orchestrator');
  const planner = l('Planificateur', 'Planner');
  const consultant = l('Consultant', 'Consultant');
  const reviewer = l('Relecteur', 'Reviewer');
  const gate = l('Tests locaux', 'Local checks');
  const shippingTitle = l('Ticket · Port offert', 'Ticket · Free shipping');
  const start = {
    ...begin(l, 'team', shipping(l)),
    title: l('Le panier facture 5 € de trop', 'The cart charges $5 too much'),
    goal: l(
      'Mon panier affiche 55 € au lieu de 50 €. Je dois le corriger sans livrer ma page d’accueil en chantier.',
      'My cart shows $55 instead of $50. I need to fix it without shipping my unfinished home page.',
    ),
  };
  return [
    passOn(start, 'Léa', l('Demande envoyée', 'Request sent'), lead, 'person'),
    passOn(
      beat(
        'lead',
        'brand',
        l('Ticket', 'Ticket'),
        l(
          'Relais part de main et laisse le brouillon de côté',
          'Relais starts from main and leaves the draft alone',
        ),
        duet(
          panel(
            l('Dossier de Léa', 'Léa’s folder'),
            draftRow(l) +
              failure(l, 1200) +
              chat(
                l(
                  'Je crée une copie à partir de main. Tu peux continuer l’accueil ici.',
                  'I’ll make a worktree from main. You can keep editing the home page here.',
                ),
                2400,
              ),
            { shape: 'folder', style: 'conversation' },
          ),
          behind(
            lead,
            line('branch', l('main → copie Git', 'main → worktree'), '', 2700, 'important') +
              docket(
                shippingTitle,
                line('box', l('Port offert dès 50 €', 'Free shipping from $50'), '', 4200) +
                  line('terminal', source(l), spec(l), 5100, 'file-found'),
                3650,
              ) +
              (sensitive
                ? line(
                    'lock',
                    l('Panier protégé · plan requis', 'Protected cart · plan required'),
                    '',
                    6200,
                    'caption',
                  )
                : line(
                    'lock',
                    l('Historique du chat exclu', 'Chat history excluded'),
                    '',
                    6200,
                    'caption',
                  )),
            'brand',
            l('Boutique', 'Shop'),
          ),
        ),
        l(
          'Le titre de l’accueil manque dans le brouillon. L’orchestrateur ouvre un ticket depuis main. Seuls la consigne et les extraits utiles partent avec le ticket. Léa reste dans son dossier.',
          'The draft home page has no title. The orchestrator starts a ticket from main. Only the request and relevant excerpts travel with the ticket. Léa stays in her folder.',
        ),
      ),
      lead,
      l('Ticket et extraits', 'Ticket and excerpts'),
      sensitive ? planner : agent,
    ),
    ...(sensitive
      ? [
          passOn(
            beat(
              'plan',
              'layers',
              l('Plan', 'Plan'),
              l(
                'Le panier est protégé. Léa demande un avis.',
                'The cart is protected. Léa wants a second opinion.',
              ),
              duet(
                chatWindow(
                  l,
                  reply(l('Demande un second avis.', 'Get a second opinion.'), 3500) +
                    chat(
                      l(
                        'Un avis en lecture seule, pour 0,75 $ maximum ?',
                        'A read-only opinion with a $0.75 limit?',
                      ),
                      5400,
                    ) +
                    reply(l('Oui.', 'Yes.'), 8500),
                ),
                behind(
                  planner,
                  '<div class="plan-card">' +
                    line(
                      'terminal',
                      l('Modifier le calcul du port', 'Change the shipping calculation'),
                    ) +
                    line(
                      'check',
                      l('Tester 49 €, 50 € et une promo', 'Test $49, $50 and a coupon'),
                      '',
                      1400,
                    ) +
                    '</div>' +
                    line(
                      'lock',
                      l('Aucune écriture avant accord', 'No edits before approval'),
                      '',
                      2300,
                      'caption',
                    ),
                  'layers',
                ),
              ),
              l(
                'Ce projet exige un plan. Le planificateur propose de corriger le calcul et de tester 49 €, 50 € et une promo. Léa demande un second avis et confirme son plafond de 0,75 $.',
                'This project requires a plan. The planner proposes testing $49, $50 and a coupon. Léa requests a second opinion and confirms its $0.75 limit.',
              ),
            ),
            planner,
            l('Avis demandé par Léa', 'Review requested by Léa'),
            consultant,
            'person',
          ),
          passOn(
            beat(
              'consult',
              'search',
              l('Avis', 'Opinion'),
              l(
                'Léa valide le plan après le second avis',
                'After the second opinion, Léa approves the plan',
              ),
              duet(
                chatWindow(
                  l,
                  chat(
                    l(
                      'Seuls le panier et ses tests doivent changer. Je lance ce plan ?',
                      'Only the cart and its tests need to change. Start this plan?',
                    ),
                    3300,
                  ) + reply(l('Je valide le plan.', 'I approve the plan.'), 7800),
                ),
                behind(
                  consultant,
                  line('lock', l('Lecture seule', 'Read only'), '', 0, 'caption') +
                    line('search', source(l), l('Calcul du port', 'Fee calculation'), 1100, 'mono') +
                    line('search', spec(l), l('Test à 49 €', 'Test at $49'), 2200, 'mono') +
                    seal(l('Deux fichiers suffisent', 'Only two files needed'), 3000),
                  'search',
                ),
              ),
              l(
                'Le consultant confirme que le calcul et son test suffisent. Dès que Léa valide le plan, Relais lance l’implémenteur.',
                'The consultant confirms the scope. Léa’s approval starts the implementer.',
              ),
            ),
            consultant,
            l('Plan validé par Léa', 'Plan approved by Léa'),
            agent,
            'person',
          ),
        ]
      : []),
    passOn(
      beat(
        'issue',
        'point',
        l('Alerte', 'Alert'),
        l('Une remise change le résultat du calcul', 'A coupon changes the answer'),
        duet(
          panel(
            l('Chez Léa', 'Léa’s desktop'),
            line('folder', homeFile(l), l('En cours', 'Editing')) +
              sample("module.exports = ''", 600) +
              '<div class="push" data-at="5950">' +
              line('point', l('Question · Port offert', 'Question · Free shipping')) +
              statement(l('Quel montant comparer à 50 € ?', 'Which amount counts toward $50?')) +
              '</div>',
            { shape: 'monitor', style: 'conversation' },
          ),
          behind(
            agent,
            coupon(l) +
              line(
                'help',
                l('Avant remise', 'Before discount'),
                l('52 € · port offert', '$52 · free'),
                2600,
              ) +
              line(
                'help',
                l('Après remise', 'After discount'),
                l('48 € · 5 € de port', '$48 · $5 fee'),
                3650,
              ) +
              line(
                'pause',
                l('L’agent attend la décision', 'Agent paused for a decision'),
                '',
                4650,
                'caption',
              ),
          ),
        ),
        l(
          'Le ticket ne précise pas si le seuil s’applique avant ou après remise. À 52 € le port serait offert, à 48 € il coûterait 5 €. L’agent s’arrête. La fenêtre Questions s’ouvre sur le bureau de Léa.',
          'The ticket does not say whether the threshold applies before or after discounts. Shipping is free at $52 but costs $5 at $48. The agent pauses. Questions opens on Léa’s desktop.',
        ),
      ),
      agent,
      l('Alerte automatique', 'Automatic alert'),
      'Léa',
    ),
    passOn(
      beat(
        'ask',
        'chat',
        l('Réponse', 'Reply'),
        l('Léa tranche dans la fenêtre Questions', 'Léa answers in the Questions window'),
        decision(l),
        l(
          'L’agent attend sans appeler Claude. Léa répond de retenir le montant après remise. Relais rattache sa réponse au ticket et réveille le même agent une seule fois.',
          'The agent waits without calling Claude. Léa chooses the discounted amount. Relais records her answer on the ticket and resumes the same agent once.',
        ),
      ),
      'Léa',
      l('Montant après remise', 'After discounts'),
      agent,
      'person',
    ),
    passOn(
      beat(
        'resume',
        'terminal',
        l('Code', 'Code'),
        l('La réponse de Léa devient une règle et un test', 'Léa’s answer becomes code and a test'),
        duet(
          panel(
            shippingTitle,
            line('refresh', l('Même session reprise', 'Same session resumed'), '', 0, 'caption') +
              chat(answer(l), 0, 'Léa', 'identical') +
              line(
                'arrow',
                l('48 € après remise', '$48 after discounts'),
                l('Port de 5 €', '$5 fee'),
                1700,
                'important',
              ),
            { shape: 'tickets', style: 'conversation' },
          ),
          behind(
            agent,
            fileName(source(l), l('Copie du ticket', 'Ticket worktree')) +
              diff(l) +
              sample('assert.equal(cost(52 - 4), 5)', 4800),
          ),
        ),
        l(
          'La réponse réveille uniquement l’implémenteur. Dans sa copie Git, il teste le montant après remise et ajoute le cas 52 € moins 4 €.',
          'The answer wakes only the implementer. In the ticket worktree the agent checks the discounted amount against $50 and adds a test for $52 minus $4.',
        ),
      ),
      agent,
      l('Calcul et test modifiés', 'Code and test changes'),
      gate,
    ),
    passOn(
      beat(
        'checks',
        'check',
        l('Tests', 'Tests'),
        l('Sans le brouillon, toute la suite passe', 'Without the draft, the entire suite passes'),
        duet(
          panel(
            shippingTitle,
            line('branch', l('Commit vérifié', 'Checked commit'), revision, 0, 'caption') +
              line('box', l('Panier', 'Cart'), l('3 cas réussis', '3 cases passed'), 5600) +
              line('check', homeTest(l), l('Réussi', 'Passed'), 6750, 'mono') +
              seal(l('Titre de main conservé', 'Home page title from main'), 7750),
            { shape: 'tickets', style: 'conversation' },
          ),
          behind(gate, results(l), 'terminal', spec(l)),
        ),
        l(
          'Relais exécute node --test. Le port coûte 5 € à 49 €, 0 € à 50 €, et 5 € à 48 € après remise. Le test de l’accueil passe aussi, car la copie utilise le titre enregistré dans main.',
          'Relais runs node --test. Shipping costs $5 at $49, nothing at $50 and $5 at $48 after discounts. The home page test also passes because this worktree has the committed title.',
        ),
      ),
      gate,
      l('Commit testé · ', 'Tested commit · ') + revision,
      sensitive ? reviewer : 'Léa',
    ),
    ...(sensitive
      ? [
          passOn(
            beat(
              'review',
              'eye',
              l('Revue', 'Review'),
              l(
                'La règle du projet exige une seconde lecture',
                'Project policy requires an independent review',
              ),
              duet(
                chatWindow(
                  l,
                  line('eye', l('Seconde lecture', 'Independent review'), revision, 0, 'caption') +
                    chat(
                      l(
                        'Le calcul et le test respectent ta réponse. Le seuil s’applique après la remise.',
                        'The code and test match your answer. The cutoff applies after the discount.',
                      ),
                      4700,
                      'Relais',
                      'agent-note',
                    ),
                ),
                behind(
                  reviewer,
                  fileName(spec(l)) +
                    sample('assert.equal(cost(52 - 4), 5)', 1200) +
                    line(
                      'search',
                      l('Seuil après remise', 'After discounts'),
                      l('48 € < 50 €', '$48 < $50'),
                      2500,
                    ) +
                    seal(l('Port de 5 € confirmé', '$5 shipping confirmed'), 3900),
                  'eye',
                ),
              ),
              l(
                'Le relecteur compare la demande, le code et le test. Il confirme que 52 € moins 4 € donne 48 €, donc 5 € de port.',
                'The reviewer compares the request, code and test. A $52 cart minus $4 is $48, so shipping costs $5.',
              ),
            ),
            reviewer,
            l('Revue validée', 'Review passed'),
            'Léa',
          ),
        ]
      : []),
    passOn(
      beat(
        'approve',
        'circle',
        l('Accord', 'Approval'),
        l('Léa vérifie les deux fichiers avant de valider', 'Léa checks both files before approving'),
        duet(
          chatWindow(
            l,
            chat(
              l(
                `Les tests passent. Intégrer le correctif ${revision} sans ton brouillon ?`,
                `Checks passed. Integrate cart fix ${revision} without your draft?`,
              ),
            ) + reply(delivery(l), 7500),
          ),
          behind(
            shippingTitle,
            line('check', source(l), l('Offert dès 50 €', 'Free from $50'), 650, 'mono') +
              line('check', spec(l), l('Remise couverte', 'Coupon tested'), 1650, 'mono') +
              line('lock', homeFile(l), l('Aucun changement', 'Unchanged'), 2750, 'mono') +
              line('branch', branch(l), '', 4200, 'mono'),
            'tickets',
            revision,
          ),
        ),
        l(
          `Le ticket relie la réponse, les changements et les tests à ${revision}. Léa confirme la livraison de ce seul commit vers la branche d’intégration.`,
          `The ticket links the reply, diff and checks to ${revision}. Léa approves just that commit for the integration branch.`,
        ),
      ),
      'Léa',
      l('Accord pour ', 'Approval for ') + revision,
      'Relais',
      'person',
    ),
    passOn(
      beat(
        'done',
        'branch',
        l('Résultat', 'Result'),
        l(
          'Le panier est corrigé. Léa retrouve son brouillon.',
          'The cart is fixed. Léa keeps her draft.',
        ),
        duet(
          panel(
            l('Dossier de Léa', 'Léa’s folder'),
            command('git status --short') +
              line(
                'edit',
                'M  ' + homeFile(l),
                l('Brouillon intact', 'Draft intact'),
                1250,
                'mono draft-row',
              ) +
              chat(
                l(
                  'Seul le panier a été intégré. main reste inchangée.',
                  'Only the cart fix landed. The main branch is unchanged.',
                ),
                3100,
              ),
            { shape: 'folder', style: 'conversation' },
          ),
          behind(
            l('Branche d’intégration', 'Integration branch'),
            receipt(l) + line('branch', branch(l), '', 4600, 'mono'),
            'box',
            revision,
          ),
        ),
        l(
          'Dans relais/boutique/integration, le panier passe de 55 € à 50 €. Le brouillon de l’accueil est toujours dans le dossier de Léa. Rien n’a été publié sur main.',
          'On relais/shop/integration, the cart drops from $55 to $50. The home page draft stays in Léa’s folder. Nothing has been published to main.',
        ),
      ),
      'Relais',
      l('Panier intégré', 'Cart integrated'),
      l('Fin du ticket', 'Ticket done'),
      'done',
    ),
  ];
}
function questions(l) {
  const home = (body) =>
    panel(l('Maison · Questions', 'Home · Questions'), body, { shape: 'point', style: 'conversation' });
  const work = (body) =>
    panel(l('Bureau · Agent', 'Work · Agent'), body, { shape: 'monitor', style: 'backstage' });
  return [
    {
      ...beat(
        'request',
        'monitor',
        l('Bureau', 'Work'),
        l('Léa confie la tâche à son poste du bureau', 'Léa starts the task on her work computer'),
        duet(
          panel(
            l('Maison · Terminal', 'Home · Terminal'),
            line('link', l('Compte de Léa', 'Léa’s account'), l('Service partagé', 'Shared service')) +
              command('claude-relais', 12400) +
              seal(l('Même projet ouvert', 'Same project open'), 14100, 'box'),
          ),
          panel(l('Bureau · Terminal', 'Work · Terminal'), terminalChat(l, shipping(l)), {
            style: 'terminal-pane backstage',
          }),
        ),
        l(
          'Léa démarre le travail au bureau. Chez elle, elle utilise le même compte et le même projet sur le service partagé.',
          'Léa starts work at the office. At home she opens the same project and account on the shared service.',
        ),
      ),
      goal: l(
        'Je lance la correction au bureau. Si l’agent hésite, je veux pouvoir lui répondre de chez moi.',
        'I’m starting the fix at work. If the agent needs input, I want to answer from home.',
      ),
    },
    beat(
      'ask',
      'point',
      l('Alerte', 'Alert'),
      l('L’agent du bureau prévient Léa chez elle', 'The agent at work notifies Léa at home'),
      duet(
        home(
          line(
            'link',
            l('Même compte · service partagé', 'Same account · shared service'),
            '',
            0,
            'caption',
          ) + chat(question(l), 3100, 'Agent', 'asking'),
        ),
        work(
          coupon(l) +
            line(
              'pause',
              l('Travail enregistré · en pause', 'Progress saved · paused'),
              '',
              2200,
              'important',
            ),
        ),
        'inbound',
        'point',
        2100,
      ),
      l(
        'L’agent du bureau s’arrête devant un panier remisé de 52 € à 48 €. Chez Léa, Relais est ouvert sur le même compte et le même service partagé. La fenêtre Questions apparaît automatiquement.',
        'The agent on the work computer pauses when a coupon reduces a $52 order to $48. With Relais open on the same account and service at home, the Questions window opens automatically.',
      ),
    ),
    beat(
      'pause',
      'pause',
      l('Attente', 'Waiting'),
      l('Dix minutes d’attente, aucun appel à Claude', 'Ten minutes of waiting, zero Claude calls'),
      duet(
        home(
          line('clock', l('Temps écoulé', 'Elapsed time')) +
            `<div class="dial"><strong data-minutes="10">10:00</strong></div>` +
            statement(l('Léa peut répondre plus tard.', 'Léa can answer later.')),
        ),
        work(
          line('pause', l('Appels à Claude pendant la pause', 'Claude calls while paused')) +
            `<div class="dial"><strong>0</strong></div>` +
            statement(
              l('Le service local attend un événement.', 'The local helper waits for an event.'),
            ),
        ),
      ),
      l(
        'Le service du bureau écoute les changements du ticket. Personne n’interroge Claude pendant ces dix minutes.',
        'The work computer listens for ticket changes. Nothing calls Claude in those ten minutes.',
      ),
    ),
    beat(
      'answer',
      'chat',
      l('Réponse', 'Answer'),
      l('La réponse de Léa repart vers le bureau', 'Léa’s reply travels back to work'),
      decision(l, true),
      l(
        'Léa répond dans la fenêtre Questions de son poste à la maison. Le service transmet sa décision au ticket Livraison du poste d’origine.',
        'Léa answers in the Questions window at home. The shared service sends the decision to the Shipping ticket on the original device.',
      ),
    ),
    beat(
      'resume',
      'refresh',
      l('Reprise', 'Resume'),
      l('Seul le poste qui a le code reprend le travail', 'Only the device with the code resumes work'),
      duet(
        home(
          seal(l('Réponse enregistrée', 'Answer saved'), 900) +
            statement(
              l(
                'Léa suit le ticket depuis chez elle. Les fichiers restent au bureau.',
                'Léa follows the ticket at home. The files stay at work.',
              ),
              2600,
            ),
        ),
        work(
          line('check', l('Fichiers et budget vérifiés', 'Files and budget checked')) +
            fileName(source(l)) +
            diff(l) +
            line(
              'refresh',
              l('Même session reprise une fois', 'Same session resumed once'),
              '',
              5000,
              'caption',
            ),
        ),
        'outbound',
        'refresh',
        700,
      ),
      l(
        'Le poste d’origine vérifie les fichiers et le budget. Seul l’implémenteur concerné reprend avec le montant après remise. La livraison demandera un accord distinct.',
        'The original device checks the files and budget. Only the relevant implementer resumes with the discounted amount. Delivery requires separate approval.',
      ),
    ),
  ];
}

function across(l) {
  const shop = l('Boutique', 'Shop');
  const free = l('Offert', 'Free');
  const workspace = (body) =>
    panel(l('Chat de l’espace', 'Workspace chat'), body, {
      shape: 'brand',
      style: 'conversation',
      hint: 'Studio',
    });
  const api = (body) => panel('API', body, { shape: 'box', style: 'direct', hint: 'f2ad3e6' });
  return [
    beat(
      'lead',
      'brand',
      l('Espace', 'Workspace'),
      l('Léa confirme l’ordre des deux tickets', 'Léa confirms which ticket comes first'),
      duet(
        workspace(
          chat(
            l(
              'L’API calcule le prix, puis la boutique l’affiche. Créer les deux tickets dans cet ordre ?',
              'The API calculates shipping, then the shop displays it. Create two tickets in that order?',
            ),
          ) + reply(l('Oui.', 'Yes.'), 6800),
        ),
        behind(
          l('Orchestrateur', 'Orchestrator'),
          line('tickets', l('API · calcul', 'API · calculation'), l('En premier', 'First')) +
            line(
              'tickets',
              l('Boutique · affichage', 'Shop · display'),
              l('Attend l’API', 'Waits for API'),
              1500,
            ) +
            line('link', l('Deux dépôts liés', 'Two linked repositories'), '', 7200, 'caption'),
          'layers',
          'Studio',
        ),
        'outbound',
        'tickets',
        7100,
      ),
      l(
        'L’orchestrateur de l’espace propose un ticket pour chaque dépôt. Léa confirme. La boutique doit attendre la livraison de l’API.',
        'The workspace orchestrator proposes a ticket for each repository. Léa agrees. The shop must wait for the API ticket to land.',
      ),
    ),
    beat(
      'api',
      'box',
      'API',
      l('L’API calcule le nouveau tarif', 'The API calculates the new fee'),
      duet(
        workspace(
          chat(
            l(
              'Le calcul passe les tests. Intégrer la version f2ad3e6 de l’API ?',
              'The calculation passed. Integrate API revision f2ad3e6?',
            ),
            3500,
          ) + reply(delivery(l), 8300),
        ),
        api(diff(l, false) + seal(l('Tests du seuil réussis', 'Cutoff tests passed'), 3200)),
        'inbound',
        'check',
        3250,
      ),
      l(
        'À 50 € d’achats l’API renvoie zéro. Les tests passent et Léa valide f2ad3e6.',
        'At $50 the API returns zero. The tests pass and Léa approves f2ad3e6.',
      ),
    ),
    beat(
      'contract',
      'link',
      l('Fiche', 'Contract'),
      l('La boutique reçoit la règle de l’API', 'The shop receives the API rule and revision'),
      duet(
        api(
          line('link', l('Fiche partagée', 'Shared contract')) +
            sample('{ "shipping": 0 }', 1200) +
            line(
              'lock',
              l('Le chat reste dans l’API', 'The API chat stays private'),
              '',
              2500,
              'caption',
            ),
        ),
        behind(
          shop,
          docket(
            l('Ticket · Affichage', 'Ticket · Display'),
            line('link', 'API', 'f2ad3e6', 2200) +
              line('box', l('Zéro signifie « Offert »', 'Zero means “Free”'), '', 3400),
          ) + seal(l('Dépendance satisfaite', 'Dependency met'), 4600),
          'tickets',
          '',
        ),
        'outbound',
        'link',
        1400,
      ),
      l(
        'La boutique reçoit une fiche. La version f2ad3e6 de l’API indique un port offert par la valeur zéro. Le reste de la conversation de l’API reste privé.',
        'The shop receives a contract. API revision f2ad3e6 uses zero for free shipping. The rest of the API chat stays private.',
      ),
    ),
    beat(
      'worker',
      'terminal',
      shop,
      l('L’agent de la boutique adapte le panier', 'The shop agent updates the cart'),
      duet(
        api(line('box', l('Articles', 'Items'), l('50 €', '$50')) + sample('{ "shipping": 0 }', 1100)),
        behind(
          shop,
          fileName(source(l)) +
            patch('price(shipping)', `shipping === 0 ? "${free}" : price(shipping)`) +
            seal(l('Port · Offert', 'Shipping · Free'), 4800),
          'terminal',
          l('Copie Git', 'Git copy'),
        ),
        'outbound',
        'box',
        850,
      ),
      l(
        'L’agent de la boutique affiche « Offert » lorsque l’API renvoie zéro pour le port.',
        'The shop agent displays “Free” when the API returns zero for shipping.',
      ),
    ),
    beat(
      'fix',
      'check',
      l('Test commun', 'Joint test'),
      l('Relais teste les deux versions ensemble', 'Relais tests both revisions together'),
      duet(
        workspace(
          chat(
            l(
              'Avec l’API livrée, le panier affiche bien le port offert. Intégrer la boutique a9c280b ?',
              'The cart shows free shipping with the delivered API. Integrate shop revision a9c280b?',
            ),
            4200,
          ) + reply(delivery(l), 8900),
        ),
        behind(
          l('Test commun', 'Joint test'),
          line('branch', 'API', 'f2ad3e6') +
            line('branch', shop, 'a9c280b', 900) +
            pass(l('Panier de 50 €', '$50 cart'), l('Port offert', 'Free shipping'), 3200),
          'check',
          'Local',
        ),
        'inbound',
        'check',
        3400,
      ),
      l(
        'Le test commun passe avec l’API f2ad3e6 et la boutique a9c280b. Léa valide ensuite la livraison de la boutique.',
        'The joint check passes for API f2ad3e6 and shop a9c280b. Léa then approves shop delivery.',
      ),
    ),
    beat(
      'done',
      'branch',
      l('Livraison', 'Delivery'),
      l('Deux dépôts, un seul prix pour le client', 'Two repositories, one price for the customer'),
      duet(
        workspace(
          seal('API · f2ad3e6', 1100) +
            seal(shop + ' · a9c280b', 2300) +
            chat(l('Les deux tickets sont livrés.', 'Both tickets are delivered.'), 4300),
        ),
        behind(shop, receipt(l, true), 'box', 'a9c280b'),
        'outbound',
        'branch',
        750,
      ),
      l(
        'Le client voit 50 € d’achats et le port offert. Chaque dépôt garde son propre historique.',
        'The customer sees $50 of items and free shipping. Each repository keeps its own history.',
      ),
    ),
  ];
}

function express(l) {
  const file = l('libelles.js', 'labels.js');
  const typo = l('Livraion', 'Shiping');
  const corrected = l('Livraison', 'Shipping');
  return [
    beat(
      'brief',
      'bolt',
      'Express',
      l('Une seule session suffit pour cette faute', 'One session is enough for this typo'),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'J’ai les deux mots et le fichier. Je peux corriger le texte sur un ticket express.',
              'I have both words and the file. I can make the edit on an express ticket.',
            ),
          ),
        ),
        behind(
          l('Orchestrateur', 'Orchestrator'),
          fileName(file) +
            patch(typo, corrected) +
            line('bolt', l('Aucun autre agent lancé', 'No extra agent started'), '', 4600, 'caption'),
          'bolt',
          'Express',
        ),
        'outbound',
        'tickets',
        1450,
      ),
      l(
        'L’orchestrateur donne le remplacement exact sur le ticket. Relais peut appliquer cette correction sans démarrer une autre session Claude.',
        'The orchestrator provides the exact edit on the ticket. Relais can apply it without opening another Claude session.',
      ),
    ),
    beat(
      'checks',
      'check',
      l('Tests', 'Tests'),
      l('Relais vérifie le texte puis lance les tests', 'Relais checks the text and runs the tests'),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'Le mot apparaît une seule fois. J’ai appliqué la correction dans la copie et lancé les tests.',
              'The word occurs once. I applied the change in the copy and started the tests.',
            ),
            2100,
          ),
        ),
        behind(
          l('Contrôles locaux', 'Local checks'),
          pass(typo, l('1 occurrence', '1 match'), 700) +
            pass(file, l('Corrigé', 'Fixed'), 1900) +
            pass('node --test', l('Réussi', 'Passed'), 4300),
          'check',
          'Express',
        ),
        'inbound',
        'check',
        4500,
      ),
      l(
        'Relais vérifie que le mot est unique, applique le remplacement et teste la copie. Si le remplacement échouait, un implémenteur pourrait reprendre le même ticket.',
        'Relais checks for a unique match, applies the change and tests the copy. If the edit failed, an implementer could pick up the same ticket.',
      ),
    ),
    beat(
      'done',
      'branch',
      l('Accord', 'Approval'),
      l('Même pour un mot, il reste une trace', 'Even a one-word change has a record'),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'Le libellé est corrigé et testé. Intégrer cette version ?',
              'The label is fixed and tested. Integrate this revision?',
            ),
          ) + reply(delivery(l), 5400),
        ),
        behind(
          l('Ticket · Libellé', 'Ticket · Label'),
          fileName(file) +
            patch(typo, corrected, 1300) +
            seal(l('Correction intégrée', 'Edit integrated'), 7000),
          'tickets',
          'Express',
        ),
        'outbound',
        'check',
        5650,
      ),
      l(
        'Léa confirme la livraison dans le chat. Le ticket conserve la correction et les contrôles.',
        'Léa approves delivery in chat. The ticket keeps the edit and checks.',
      ),
    ),
  ];
}

function begin(l, kind, prompt, id = 'request') {
  const fix = kind === 'express';
  const space = kind === 'cross';
  const role = l('Terminal de Léa', 'Léa’s terminal');
  const goal = fix
    ? l(
        'Le titre de mon panier contient une faute. Je veux corriger ce mot.',
        'My cart has a typo in the heading. I want to fix that one word.',
      )
    : space
      ? l(
          'À 50 €, je veux que l’API calcule le port gratuit et que le panier l’affiche.',
          'At $50 I want the API to set the fee to zero and the cart to show free shipping.',
        )
      : l(
          'On annonce la livraison gratuite dès 50 €. Avec 50 € d’achats, mon panier affiche encore 55 €.',
          'We advertise free shipping from $50. My $50 order still comes to $55.',
        );
  const before = fix
    ? fileName(l('libelles.js', 'labels.js')) +
      statement(l('Livraion', 'Shiping'), 0, 'typo-example') +
      line('search', l('Un « s » manque', 'Missing a “p”'), '', 2000, 'caption')
    : receipt(l, false, true) +
      line('arrow', l('Total attendu', 'Expected total'), l('50 €', '$50'), 1100, 'important');
  return {
    ...beat(
      id,
      'chat',
      l('Demande', 'Request'),
      space
        ? l('Léa ouvre son espace Studio', 'Léa opens her Studio workspace')
        : l('Léa écrit à l’orchestrateur', 'Léa messages the orchestrator'),
      duet(
        panel(l('Panier actuel', 'Current cart'), before, { shape: 'box', style: 'direct shop-window' }),
        panel(role, terminalChat(l, prompt, space), { shape: 'terminal', style: 'terminal-pane' }),
      ),
      goal +
        ' ' +
        l(
          'Léa lance claude-relais et envoie sa demande.',
          'Léa runs claude-relais and sends her request.',
        ),
    ),
    goal,
  };
}

export function story({ l }, kind) {
  switch (kind) {
    case 'overview':
      return [shipping(l), comparison(l)];
    case 'team':
    case 'protected':
      return [shipping(l), team(l, kind === 'protected')];
    case 'questions':
      return [shipping(l), questions(l)];
    case 'cross': {
      const request = l(
        'Dès 50 € d’achats, offre le port dans l’API et affiche-le dans la boutique. Teste les deux ensemble.',
        'Make shipping free from $50 in the API and show it in the shop. Test them together.',
      );
      return [request, [begin(l, kind, request), ...across(l)]];
    }
    case 'express': {
      const request = l(
        'Dans libelles.js, corrige « Livraion » en « Livraison ».',
        'In labels.js, change “Shiping” to “Shipping”.',
      );
      return [request, [begin(l, kind, request), ...express(l)]];
    }
    default:
      throw new Error('Unknown story ' + kind);
  }
}
