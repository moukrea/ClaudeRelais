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
      hint: l('Session directe', 'Direct session'),
      style: 'direct stage-command',
    }),
    panel('claude-relais', delegated, {
      shape: 'brand',
      hint: l('Avec un agent', 'Delegated'),
      style: 'delegated stage-command',
    }),
  );

function opening(l) {
  const [direct, delegated] = routes(l);
  const a = l(
    'Claude modifie et teste les fichiers dans le dossier de Léa.',
    'Claude edits and tests the files in Léa’s folder.',
  );
  const b = l(
    'Relais crée un ticket. Un agent code dans une copie Git. Léa valide avant intégration.',
    'Relais opens a ticket. An agent edits a Git copy. Léa approves the change before it lands.',
  );
  return beat(
    'request',
    'chat',
    l('Demande', 'Request'),
    l('Où Claude modifie-t-il le code ?', 'Where does Claude edit the code?'),
    twoSessions(l, direct + statement(a), delegated + statement(b)),
    'claude · ' + a + ' claude-relais · ' + b,
  );
}

function comparison(l) {
  const revision = 'e6f4a13';
  return [
    opening(l),
    beat(
      'lead',
      'tickets',
      l('Contexte', 'Context'),
      l('Que lit Claude pour coder ?', 'What context does Claude get?'),
      twoSessions(
        l,
        line('search', source(l), 'return 5', 0, 'mono') +
          line('search', spec(l), l('49 € → 5 €', '$49 → $5'), 1300, 'mono') +
          chat(
            l(
              'J’ai trouvé le tarif fixe et le test existant.',
              'I found the fixed rate and the existing test.',
            ),
            2600,
            'Claude',
          ),
        docket(
          l('Ticket · Livraison', 'Ticket · Shipping'),
          line('box', l('Port offert dès 50 €', 'Free shipping from $50'), '', 1800) +
            line('terminal', source(l), spec(l), 3250),
        ) +
          statement(
            l(
              'L’agent reçoit le ticket sans l’historique du chat de Léa.',
              'The agent gets the ticket without Léa’s chat history.',
            ),
            4650,
          ),
      ),
      l(
        'Claude retrouve le tarif fixe et le test existant dans la même conversation. Avec Relais, une seconde session reçoit le ticket et les fichiers utiles sans l’historique du chat.',
        'Claude finds the fixed fee and existing test in the same conversation. With Relais, another session receives the ticket and relevant files without the chat history.',
      ),
    ),
    beat(
      'worker',
      'terminal',
      l('Code', 'Code'),
      l('Une règle, deux dossiers', 'Same edit, two different folders'),
      twoSessions(
        l,
        fileName(source(l), l('Dossier de Léa', 'Léa’s folder')) +
          diff(l, false) +
          chat(l('J’ai modifié ton fichier.', 'I edited your file.'), 4600, 'Claude'),
        fileName(source(l), l('Copie du ticket', 'Ticket worktree')) +
          diff(l, false) +
          chat(l('Ton dossier reste intact.', 'Your folder is untouched.'), 4600),
      ),
      l(
        'Dans les deux cas, le code renvoie 0 à partir de 50 € et 5 sinon. Claude écrit dans le dossier ouvert. L’agent Relais écrit dans sa copie Git.',
        'Both versions return 0 at $50 or more and 5 otherwise. Claude edits the current folder. The Relais agent edits its own Git copy.',
      ),
    ),
    beat(
      'checks',
      'check',
      l('Tests', 'Tests'),
      l('Deux tests pour le seuil de 50 €', 'The same tests check both prices'),
      twoSessions(
        l,
        results(l, false) +
          chat(l('Les deux tests passent.', 'Both tests pass in your folder.'), 4800, 'Claude'),
        results(l, false) +
          seal(l('Tests liés au commit ', 'Results linked to commit ') + revision, 4800, 'tickets'),
      ),
      l(
        'Dans les deux cas, le port coûte 5 € à 49 € et 0 € à 50 €. Claude affiche les résultats dans le chat. Relais les rattache aussi à la version e6f4a13.',
        'Both charge $5 at $49 and nothing at $50. Claude reports the results in chat. Relais also links them to revision e6f4a13.',
      ),
    ),
    beat(
      'approve',
      'eye',
      l('Accord', 'Approval'),
      l('Qui décide de garder le changement ?', 'Who decides whether to keep the edit?'),
      twoSessions(
        l,
        chat(l('Voici les deux fichiers à relire.', 'Here are both files for review.'), 0, 'Claude') +
          command('git diff --stat', 1300) +
          line('terminal', source(l), '+1 −1', 2600, 'mono') +
          line('terminal', spec(l), '+1', 3800, 'mono'),
        chat(
          l(
            'Les tests passent. Intégrer la version e6f4a13 ?',
            'Tests passed. Integrate revision e6f4a13?',
          ),
        ) + reply(delivery(l), 6100),
      ),
      l(
        'En direct, Léa peut relire les fichiers modifiés dans son dossier. Avec Relais, elle vérifie le changement et confirme la livraison de la version testée e6f4a13.',
        'In a direct session, Léa can review the edited files in her folder. With Relais, she checks the changes and approves tested revision e6f4a13.',
      ),
    ),
    beat(
      'done',
      'branch',
      l('Résultat', 'Result'),
      l('Le même panier passe de 55 € à 50 €', 'The same cart drops from $55 to $50'),
      twoSessions(
        l,
        receipt(l) +
          line('folder', l('Fichiers modifiés sur place', 'Files edited in place'), '', 4300, 'caption'),
        line('branch', branch(l), '', 0, 'mono') +
          seal(l('Ticket livré · ', 'Ticket delivered · ') + revision, 1700) +
          statement(
            l(
              'Le ticket garde le diff, les tests et l’accord de Léa. La branche main reste intacte.',
              'The ticket keeps the diff, tests and Léa’s approval. The main branch stays untouched.',
            ),
            3500,
          ),
      ),
      l(
        'Le nouveau total est de 50 € dans les deux cas. En direct, les fichiers de Léa ont changé. Relais a intégré le commit approuvé sur relais/boutique/integration. La branche main reste intacte.',
        'Both versions charge $50. In the direct session, Léa’s files have changed. Relais integrated the approved commit into relais/shop/integration. The main branch is untouched.',
      ),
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
    'exchange',
    'point',
  );
}
function team(l) {
  const agent = l('Implémenteur', 'Implementer');
  const revision = 'a9c280b';
  return [
    begin(l, 'team', shipping(l)),

    beat(
      'lead',
      'brand',
      l('Ticket', 'Ticket'),
      l(
        'L’orchestrateur repère les fichiers et ouvre un ticket',
        'The orchestrator finds the files and opens a ticket',
      ),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'J’ai trouvé le calcul du port. Je confie le ticket à un agent sur une copie Git. Tu peux continuer ici.',
              'I found the shipping rule. I’ll give the ticket to an agent in a Git copy. You can keep chatting here.',
            ),
            2400,
          ) +
            line(
              'lock',
              l('Panier protégé · plan requis', 'Protected cart · plan required'),
              '',
              6100,
              'important',
            ),
        ),
        behind(
          l('Orchestrateur', 'Orchestrator'),
          line('search', l('Calcul du port', 'Shipping rule'), source(l), 0, 'file-found') +
            line('search', l('Tests existants', 'Existing tests'), spec(l), 1300, 'file-found') +
            docket(
              l('Ticket · Livraison', 'Ticket · Shipping'),
              line('box', l('Port offert dès 50 €', 'Free shipping from $50'), '', 3750) +
                line('check', l('Seuil et promo à tester', 'Cutoff and coupon tests'), '', 5100),
              2800,
            ),
          'tickets',
          l('Boutique', 'Shop'),
        ),
        'outbound',
        'tickets',
        2100,
      ),
      l(
        'L’orchestrateur trouve panier.js et panier.test.js. Il transmet à l’agent la consigne et les fichiers utiles dans le ticket Livraison. Le panier est protégé, il faut un plan.',
        'The orchestrator finds cart.js and cart.test.js. The agent gets the rule and relevant files on the Shipping ticket. Cart changes require a plan in this shop.',
      ),
    ),
    beat(
      'plan',
      'layers',
      l('Plan', 'Plan'),
      l('Léa demande un second avis sur le plan', 'Léa asks for a second opinion on the plan'),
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
          l('Planificateur', 'Planner'),
          `<div class="plan-card">${line('terminal', l('Modifier le calcul du port', 'Change the shipping calculation'))}${line('check', l('Tester 49 €, 50 € et une promo', 'Test $49, $50 and a coupon'), '', 1400)}</div>` +
            line('lock', l('Fichiers inchangés', 'No files changed'), '', 2300, 'caption'),
          'layers',
        ),
        'inbound',
        'layers',
        1900,
      ),
      l(
        'Le planificateur propose de modifier le calcul et de tester 49 €, 50 € et une promo. Léa demande un second avis et confirme un plafond de 0,75 $.',
        'The planner proposes changing the calculation and testing $49, $50 and a coupon. Léa requests a second opinion and confirms a $0.75 limit.',
      ),
    ),
    beat(
      'consult',
      'search',
      l('Avis', 'Opinion'),
      l('Le consultant vérifie quels fichiers toucher', 'The consultant checks which files need edits'),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'Le consultant confirme que le panier et ses tests suffisent. Je lance ce plan ?',
              'The consultant confirms we only need the cart and its tests. Start this plan?',
            ),
            3300,
          ) + reply(l('Je valide le plan.', 'I approve the plan.'), 7800),
        ),
        behind(
          l('Consultant', 'Consultant'),
          line('lock', l('Lecture seule', 'Read only'), '', 0, 'caption') +
            line('search', source(l), l('Calcul du port', 'Fee calculation'), 1100, 'mono') +
            line('search', spec(l), l('Test à 49 €', 'Test at $49'), 2200, 'mono') +
            seal(l('Deux fichiers suffisent', 'Only two files needed'), 3000),
          'search',
        ),
        'inbound',
        'search',
        1800,
      ),
      l(
        'Le consultant lit panier.js et panier.test.js. Il confirme que le changement se limite à ces deux fichiers. Léa valide le plan dans le chat.',
        'The consultant reads cart.js and cart.test.js. Only those two files need to change. Léa approves the plan in chat.',
      ),
    ),
    beat(
      'ask',
      'point',
      l('Question', 'Question'),
      l('Une remise déclenche une question', 'A coupon changes the price. Léa gets an alert.'),
      decision(l),
      l(
        'L’implémenteur se met en pause. La fenêtre Questions s’ouvre automatiquement. Un panier de 52 € passe à 48 € après remise. Le port est-il offert ? Léa répond de retenir le montant après remise.',
        'The implementer pauses. The Questions window opens automatically. A coupon cuts a $52 order to $48. Is shipping free? Léa says to use the discounted amount.',
      ),
    ),
    beat(
      'resume',
      'terminal',
      l('Code', 'Code'),
      l('Sa réponse réveille uniquement l’implémenteur', 'Her reply wakes only the implementer'),
      duet(
        chatWindow(
          l,
          line('refresh', l('Ticket Livraison repris', 'Shipping ticket resumed'), '', 0, 'caption') +
            chat(
              l(
                'L’agent reprend avec ta réponse. À 48 € après remise, le port reste à 5 €.',
                'The agent resumed with your answer. At $48 after discounts, shipping still costs $5.',
              ),
              2100,
            ),
        ),
        behind(
          agent,
          fileName(source(l), l('Copie Git', 'Git copy')) +
            diff(l) +
            line('check', spec(l), l('Test promo ajouté', 'Coupon test added'), 5400, 'mono'),
        ),
        'outbound',
        'chat',
        850,
      ),
      l(
        'La réponse reprend la même session sur le même ticket. Dans sa copie Git, l’implémenteur compare le montant après remise à 50 € et ajoute le test de la promo.',
        'The same session resumes on the same ticket. In its Git copy the implementer compares the discounted amount to $50 and adds the coupon test.',
      ),
    ),
    beat(
      'checks',
      'check',
      l('Tests', 'Tests'),
      l('Le poste lance les tests du projet', 'The computer runs the project tests'),
      duet(
        chatWindow(
          l,
          line('tickets', l('Ticket · Livraison', 'Ticket · Shipping'), revision, 0, 'caption') +
            chat(
              l(
                'Les trois cas passent, promo comprise. Je joins les résultats à la version a9c280b.',
                'All three cases passed, including the coupon. I’ll attach the results to revision a9c280b.',
              ),
              6100,
            ),
        ),
        behind(l('Tests locaux', 'Local tests'), results(l), 'terminal', spec(l)),
        'inbound',
        'check',
        5300,
      ),
      l(
        'Le poste lance node --test. Le port coûte 5 € à 49 €, puis 0 € à 50 €. Après une remise de 4 € sur 52 €, le port reste à 5 €. Les résultats sont liés à a9c280b.',
        'The device runs node --test. Shipping is $5 at $49 and free at $50. After a $4 discount on $52, shipping costs $5. Results are linked to a9c280b.',
      ),
    ),
    beat(
      'review',
      'eye',
      l('Revue', 'Review'),
      l('Un autre agent contrôle la règle de Léa', 'Another agent checks Léa’s rule'),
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
          l('Relecteur', 'Reviewer'),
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
        'inbound',
        'eye',
        3650,
      ),
      l(
        'Le relecteur compare la demande, le code et le test. Il confirme que 52 € moins 4 € donne 48 €, donc 5 € de port.',
        'The reviewer compares the request, code and test. A $52 cart minus $4 is $48, so shipping costs $5.',
      ),
    ),
    beat(
      'approve',
      'circle',
      l('Accord', 'Approval'),
      l(
        'Léa valide la version qui a passé les tests',
        'Léa approves the revision that passed the tests',
      ),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'Voici les changements et les contrôles. Intégrer la version a9c280b ?',
              'Here are the changes and checks. Integrate revision a9c280b?',
            ),
          ) + reply(delivery(l), 7500),
        ),
        behind(
          l('Ticket · Livraison', 'Ticket · Shipping'),
          diff(l) + seal(l('3 cas vérifiés · revue validée', '3 cases passed · review passed'), 4200),
          'tickets',
          revision,
        ),
        'outbound',
        'check',
        7800,
      ),
      l(
        'Le ticket réunit le diff, les tests et la revue. Léa valide la livraison de la version a9c280b dans le chat.',
        'The ticket collects the diff, tests and review. In chat, Léa approves delivery of revision a9c280b.',
      ),
    ),
    beat(
      'done',
      'branch',
      l('Intégré', 'Merged'),
      l('Après intégration, le panier coûte 50 €', 'In the integrated version, the customer pays $50'),
      duet(
        chatWindow(
          l,
          chat(
            l(
              'J’ai intégré a9c280b. Ta branche main reste intacte.',
              'I integrated a9c280b. Your main branch is unchanged.',
            ),
          ) +
            line('branch', branch(l), '', 1400, 'mono') +
            seal(l('Ticket terminé', 'Shipping ticket delivered'), 4500),
        ),
        behind(l('Panier du client', 'Customer’s cart'), receipt(l), 'box', revision),
        'outbound',
        'branch',
        750,
      ),
      l(
        'Le port passe de 5 € à 0 €. La version validée rejoint relais/boutique/integration. La branche main reste intacte.',
        'Shipping drops from $5 to $0. The approved revision lands on relais/shop/integration. The main branch stays untouched.',
      ),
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
      return [shipping(l), team(l)];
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
