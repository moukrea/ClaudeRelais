// Every walkthrough uses the same track of six stations and one panel per
// step. A story only chooses which station is active and what the panel shows.
import { esc, icon } from './kit.mjs';

const order = ['you', 'ticket', 'agent', 'checks', 'approval', 'delivered'];
const shapes = {
  you: 'chat',
  ticket: 'tickets',
  agent: 'terminal',
  checks: 'check',
  approval: 'eye',
  delivered: 'box',
};

// The sentences a reader may type. tests/walkthrough.test.mjs sends them to
// the real command, so a bubble can never show words the product refuses.
export function script(lang) {
  const l = (fr, en) => (lang === 'en' ? en : fr);
  return {
    request: l(
      'Je veux la livraison gratuite dès 50 € d’achats. Garde les 5 € en dessous et teste les deux cas.',
      'Make shipping free on orders of $50 or more. Keep the $5 fee below that and test both cases.',
    ),
    background: l(
      'Fais-le en arrière-plan : livraison gratuite dès 50 € d’achats, 5 € en dessous, et un test pour les deux cas.',
      'Do this in the background: free shipping on orders of $50 or more, the $5 fee below that, and a test for both cases.',
    ),
    question: l(
      'Un panier de 52 € passe à 48 € après remise. Le port est offert ?',
      'A coupon cuts a $52 order to $48. Does it still ship free?',
    ),
    answer: l('Utilise le montant après remise.', 'Use the discounted amount.'),
    delivery: l('Je valide cette livraison.', 'I approve this delivery.'),
    yes: l('Oui.', 'Yes.'),
    price: l(
      'Corrige prix.js ici. Garde zéro et renvoie null si le prix manque. Ajoute un test pour zéro.',
      'Fix price.js here. Keep zero and return null for a missing price. Add a test for zero.',
    ),
    typo: l(
      'Dans libelles.js, corrige « Livraion » en « Livraison ».',
      'In labels.js, change “Shiping” to “Shipping”.',
    ),
    cross: l(
      'Dès 50 € d’achats, offre le port dans l’API et affiche-le dans la boutique. Teste les deux ensemble.',
      'Make shipping free from $50 in the API and show it in the shop. Test them together.',
    ),
    launch: l(
      'Fais des tickets de cette liste et lance-les.',
      'Turn this list into tickets and launch them.',
    ),
    offer: l(
      'Écris un ticket pour chacun de ces trois changements, propose-les à tous et lance-les.',
      'Write a ticket for each of these three changes, offer them to everyone and launch them.',
    ),
  };
}

function stories(k) {
  const { l, lang, text, fine } = k;
  const say = script(lang);
  const you = l('Toi', 'You'),
    lea = l('Léa', 'Lea');
  const cart = l('panier.js', 'cart.js'),
    cartTest = l('panier.test.js', 'cart.test.js'),
    home = l('accueil.js', 'home.js'),
    shop = l('boutique', 'shop');
  const price = l('prix.js', 'price.js');
  const integration = `relais/${shop}/integration`;
  const passed = l('réussi', 'passed'),
    changed = l('modifié', 'changed');
  const free = l('Livraison gratuite dès 50 €', 'Free shipping from $50');
  const zero = l('Garder les prix à zéro', 'Keep zero prices'),
    total = l('Total du panier', 'Total of the cart'),
    exporting = l('Export du panier', 'Export the cart'),
    gratis = l('Afficher « Gratuit »', 'Show “Free”');
  // Small, concrete objects. Each panel shows one or two of them.
  const bubble = (who, words, tone = '') =>
    `<div class="w-bubble ${tone}"><b>${esc(who)}</b><span>${fine(esc(words))}</span></div>`;
  const row = (label, value, tone = '') =>
    `<div class="w-row ${tone}">${tone === 'ok' ? icon('check', 15) : ''}<span>${text(label)}</span><b>${text(value)}</b></div>`;
  const card = (shape, title, ...rows) =>
    `<div class="w-card"><div class="w-cap">${icon(shape, 16)}<b>${fine(esc(title))}</b></div>${rows.join('')}</div>`;
  const pair = (...cards) => `<div class="w-pair">${cards.join('')}</div>`;
  const action = (label, primary = false) =>
    `<span class="w-action${primary ? ' primary' : ''}">${esc(label)}</span>`;
  const tests = (...rows) =>
    card('check', l('Contrôles', 'Checks'), ...rows.map(([n, v]) => row(n, v ?? passed, 'ok')));
  const copy = (...rows) => card('folder', l('Copie du ticket', 'The ticket’s copy'), ...rows);
  const form = row(l('Accord', 'Approval'), 'No → Yes');
  const diff = (file, before, after, ...rows) =>
    `<div class="w-card w-diff"><div class="w-cap">${icon('tickets', 16)}<b>${file}</b></div><code class="minus">− ${before}</code><code class="plus">+ ${after}</code>${rows.join('')}</div>`;
  const misspelt = [l('libelles.js', 'labels.js'), l('Livraion', 'Shiping'), l('Livraison', 'Shipping')];
  // By default the conversation itself does the work.
  const chat = { agent: 'Chat' };

  return {
    fix: {
      title: l('Un correctif, du message à la livraison', 'A fix, from your message to delivery'),
      lede: l(
        'Tu veux la livraison gratuite dès 50 €. Tu as un brouillon en cours dans le même dossier.',
        'You want free shipping from $50. You have a draft in progress in the same folder.',
      ),
      names: chat,
      steps: [
        [
          'you',
          l('Tu décris ce que tu veux', 'You say what you want'),
          l(
            'Dans le chat de `claude-relais`, avec tes mots. Aucune commande à apprendre.',
            'In the `claude-relais` chat, in your own words. No command to learn.',
          ),
          bubble(you, say.request, 'mine'),
        ],
        [
          'ticket',
          l('Relais en fait un ticket', 'Relais turns it into a ticket'),
          l(
            'Il s’ouvre tout seul et garde tes mots. Il reste là si tu fermes le chat.',
            'It opens by itself and keeps your own words. It stays when you close the chat.',
          ),
          card(
            'tickets',
            free,
            row(l('Ta demande', 'Your request'), l('gardée mot pour mot', 'kept word for word')),
            row(l('Copie du projet', 'Copy of the project'), l('créée', 'created'), 'ok'),
          ),
        ],
        [
          'agent',
          l('Claude code dans une copie du projet', 'Claude codes in a copy of the project'),
          l(
            'C’est la même conversation : elle sait déjà ce que vous avez dit. Ton dossier ne bouge pas.',
            'It is the same conversation, so it knows what you discussed. Your folder is untouched.',
          ),
          pair(
            card(
              'folder',
              l('Ton dossier', 'Your folder'),
              row(home, l('brouillon intact', 'draft untouched')),
            ),
            copy(row(cart, changed), row(cartTest, changed)),
          ),
        ],
        [
          'checks',
          l('Relais lance les contrôles', 'Relais runs the checks'),
          l(
            'À la fin de la réponse, les tests du projet tournent dans la copie, sans ton brouillon. Un test rouge repart dans la conversation.',
            'When the reply ends, the project’s tests run in the copy, without your draft. A failing test goes back to the conversation.',
          ),
          tests(['node --test'], ['node --check ' + cart]),
        ],
        [
          'approval',
          l('Tu relis et tu donnes ton accord', 'You review and approve'),
          l(
            'Le changement complet s’ouvre dans ton navigateur. Le formulaire du terminal part sur **No** : choisis **Yes** pour livrer.',
            'The full change opens in your browser. The form in the terminal starts at **No**: choose **Yes** to deliver.',
          ),
          card(
            'eye',
            l('2 fichiers modifiés', '2 files changed'),
            row(cart, '+1 −1'),
            row(cartTest, '+9'),
            form,
          ),
        ],
        [
          'delivered',
          l('C’est livré, ton brouillon est intact', 'Delivered, and your draft is intact'),
          l(
            'Le commit testé arrive sur une branche d’intégration. `main` ne bouge pas : la fusion finale reste ta décision.',
            'The tested commit lands on an integration branch. `main` does not move: the final merge stays your call.',
          ),
          card('branch', integration, row('a41c9e2', free, 'ok')) +
            card(
              'folder',
              l('Ton dossier', 'Your folder'),
              row(home, l('brouillon toujours là', 'draft still there')),
            ),
        ],
      ],
    },
    here: {
      title: l('Quand un test échoue', 'When a test fails'),
      lede: l(
        'Un prix à zéro disparaît. La première correction casse autre chose : la conversation la reprend avant de te demander ton accord.',
        'A zero price disappears. The first fix breaks something else: the conversation corrects it before asking for your approval.',
      ),
      names: chat,
      steps: [
        [
          'you',
          l('Tu décris le cas à corriger', 'Describe the failing case'),
          l(
            'La conversation connaît déjà le calcul des prix. Tu gardes ton modèle et ton effort habituels.',
            'The conversation already knows the price calculation. You keep your usual model and effort.',
          ),
          bubble(you, say.price, 'mine'),
        ],
        [
          'ticket',
          l('Relais isole les fichiers', 'Relais isolates the change'),
          l(
            'Le ticket a sa propre copie Git. La conversation y travaille avec ce qu’elle a déjà lu. Tes fichiers en cours restent en place.',
            'The ticket gets a separate Git worktree. The conversation reuses what it has read. Your current files stay in place.',
          ),
          copy(
            row(price, 'p || null'),
            row(l('Test existant', 'Existing test'), l('absent → null', 'missing → null')),
          ),
        ],
        [
          'agent',
          l('Le chat essaie une correction', 'Chat tries a fix'),
          l(
            'La première tentative affiche bien zéro. La conversation ajoute le test demandé et termine sa réponse.',
            'The first attempt shows zero. The conversation adds the requested test and ends its reply.',
          ),
          card(
            'terminal',
            price,
            row(l('Essai', 'Attempt'), '`p || 0`'),
            row(l('Nouveau test', 'New test'), '0 → 0'),
          ),
        ],
        [
          'checks',
          l('Un test bloque la livraison', 'A check blocks delivery'),
          l(
            'Un prix absent vaut maintenant zéro. Relais rend la sortie du test et le même dossier à la conversation. Le ticket reste en cours.',
            'A missing price now becomes zero. Relais returns the failure and the same worktree to the conversation. The ticket stays open.',
          ),
          card(
            'point',
            'node --test',
            row(l('Zéro', 'Zero'), '0 → 0', 'ok'),
            row(l('Prix absent', 'Missing price'), l('0 au lieu de null', '0 instead of null'), 'bad'),
          ),
        ],
        [
          'agent',
          l('La conversation corrige, Relais revérifie', 'Chat fixes it, Relais checks again'),
          l(
            'Le changement conserve zéro et réserve null aux valeurs absentes. Les contrôles passent. Relais prépare le commit.',
            'The fix keeps zero and returns null for missing values. Both checks pass. Relais prepares the commit.',
          ),
          card(
            'terminal',
            price,
            row(l('Correction', 'Fix'), '`p ?? null`'),
            row('0', '0', 'ok'),
            row(l('Absent', 'Missing'), 'null', 'ok'),
          ),
        ],
        [
          'approval',
          l('Tu relis avant de valider', 'Review before approving'),
          l(
            'La revue complète s’ouvre sur ton poste. Vérifie les deux fichiers, les contrôles et la cible, puis choisis **Yes**.',
            'The full review opens on your computer. Check both files, the checks and the target, then choose **Yes**.',
          ),
          card(
            'eye',
            integration,
            row('node --test', passed, 'ok'),
            row(l('Commit relu', 'Reviewed commit'), 'fb5e782cb292'),
            form,
          ),
        ],
        [
          'delivered',
          l('Le commit relu est intégré', 'The reviewed commit lands'),
          l(
            'Le commit rejoint la branche locale. Tu peux poursuivre la conversation, sans autre message d’accord.',
            'The commit lands on the local branch. You can go on with the conversation, without another approval message.',
          ),
          card(
            'branch',
            integration,
            row('fb5e782cb292', l('intégré', 'integrated'), 'ok'),
            row('main', l('inchangée', 'unchanged')),
          ),
        ],
      ],
    },
    sensitive: {
      title: l('Un fichier sensible : une relecture en plus', 'A sensitive file: one more review'),
      lede: l(
        'Le projet déclare le panier sensible. Pour la même livraison gratuite, un second agent relit le changement.',
        'The project marks the cart as sensitive. For the same free shipping, a second agent reviews the change.',
      ),
      names: chat,
      steps: [
        [
          'you',
          l('Tu demandes comme d’habitude', 'You ask as usual'),
          l(
            'Tu n’as rien de spécial à écrire. Relais reconnaît le fichier.',
            'There is nothing special to type. Relais recognises the file.',
          ),
          bubble(you, say.request, 'mine'),
        ],
        [
          'agent',
          l('Claude change le fichier dans la copie', 'Claude changes the file in the copy'),
          l('Comme pour n’importe quel ticket.', 'As for any other ticket.'),
          copy(row(cart, l('sensible, modifié', 'sensitive, changed')), row(cartTest, changed)),
        ],
        [
          'checks',
          l('Après les tests, une revue indépendante', 'After the tests, an independent review'),
          l(
            'Un second agent relit. Ce n’est pas lui qui a écrit le code. Ses remarques repartent dans la conversation.',
            'A second agent reviews. It did not write the code. Its remarks go back to the conversation.',
          ),
          tests(
            ['node --test'],
            [l('Relecture indépendante', 'Independent review'), l('validée', 'approved')],
          ),
        ],
        [
          'approval',
          l('Tu lis la relecture et le changement', 'You read the review and the change'),
          l(
            'Les deux s’affichent sous la réponse. Rien n’est livré avant ton accord.',
            'Both appear under the reply. Nothing is delivered before you approve.',
          ),
          card(
            'eye',
            l('Relecture indépendante', 'Independent review'),
            row(l('Défauts', 'Defects'), l('aucun', 'none'), 'ok'),
            row(cart, '+1 −1'),
          ) + bubble(you, say.yes, 'mine'),
        ],
        [
          'delivered',
          l('Le commit relu est livré', 'The reviewed commit is delivered'),
          l(
            'Le ticket garde la demande, la relecture, les contrôles et ton accord.',
            'The ticket keeps the request, the review, the checks and your approval.',
          ),
          card('branch', integration, row('c07b1fd', free, 'ok')),
        ],
      ],
    },
    typo: {
      title: l('Une faute de frappe', 'A typo'),
      lede: l(
        'Même un mot passe par les tests et laisse une trace. Tu réponds dans le terminal, sans autre message.',
        'Even one word goes through the tests and leaves a record. You answer in the terminal, without another message.',
      ),
      names: chat,
      steps: [
        [
          'you',
          l('Tu nommes le fichier et la correction', 'You name the file and the fix'),
          l(
            'Plus la demande est précise, plus le chemin est court.',
            'The more precise the request, the shorter the path.',
          ),
          bubble(you, say.typo, 'mine'),
        ],
        [
          'agent',
          l('Claude corrige la ligne dans la copie', 'Claude fixes the line in the copy'),
          l(
            'Le ticket s’est ouvert tout seul. Ton dossier ne bouge pas.',
            'The ticket opened by itself. Your folder is untouched.',
          ),
          diff(...misspelt),
        ],
        [
          'checks',
          l('Les tests passent à la fin de la réponse', 'The tests run when the reply ends'),
          l(
            'Un échec repart dans la conversation, qui corrige.',
            'A failure goes back to the conversation, which fixes it.',
          ),
          tests(['node --test']),
        ],
        [
          'approval',
          l(
            'Le terminal montre la ligne avant et après',
            'The terminal shows the line before and after',
          ),
          l(
            'Choisis **Yes** et c’est livré. Le ticket garde la demande, les contrôles et le commit.',
            'Choose **Yes** and it is delivered. The ticket keeps the request, the checks and the commit.',
          ),
          diff(...misspelt, form),
        ],
      ],
    },
    question: {
      title: l('Quand l’agent a une question', 'When the agent has a question'),
      lede: l(
        'Tu laisses un travail en arrière-plan. L’agent tombe sur un cas que tu n’as pas précisé.',
        'You leave some work in the background. The agent meets a case you did not specify.',
      ),
      steps: [
        [
          'you',
          l('Tu confies le travail à un agent', 'You hand the work to an agent'),
          l(
            'Demande-le « en arrière-plan ». Un agent séparé prend le ticket et tu continues à discuter.',
            'Ask for it “in the background”. A separate agent takes the ticket and you go on talking.',
          ),
          bubble(you, say.background, 'mine'),
        ],
        [
          'agent',
          l('L’agent s’arrête au lieu de deviner', 'The agent stops instead of guessing'),
          l(
            'Il pose sa question et s’arrête. Le poste garde la question en attente. Le chat peut la présenter en un tour.',
            'It asks its question and stops. The device keeps the question pending. Chat can present it in one turn.',
          ),
          bubble('Agent', say.question, 'asking'),
        ],
        [
          'you',
          l('La question te rejoint là où tu es', 'The question reaches you wherever you are'),
          l(
            'Au bureau, la fenêtre **Questions** s’ouvre. Ailleurs, avec un service partagé, la question t’attend sur le tableau de bord.',
            'At your desk the **Questions** window opens. Elsewhere, with a shared service, the question waits on the dashboard.',
          ),
          pair(
            card(
              'monitor',
              l('Bureau', 'Work'),
              row(l('Le code est ici', 'The code is here'), l('en attente', 'waiting')),
            ),
            card(
              'inbox',
              l('Maison', 'Home'),
              row(l('Tableau de bord', 'Dashboard'), l('1 question', '1 question')),
            ),
          ),
        ],
        [
          'you',
          l('Tu réponds en une phrase', 'You answer in one sentence'),
          l(
            'Ta réponse est enregistrée dans le ticket. Tu n’as rien d’autre à lancer.',
            'Your answer is saved on the ticket. There is nothing else to start.',
          ),
          bubble('Agent', say.question, 'asking') + bubble(you, say.answer, 'mine'),
        ],
        [
          'agent',
          l('Le poste qui a le code reprend', 'The device with the code resumes'),
          l(
            'L’agent repart dans la même copie avec ta réponse. Ensuite : contrôles, accord, livraison.',
            'The agent goes on in the same copy with your answer. Then: checks, approval, delivery.',
          ),
          pair(
            card(
              'monitor',
              l('Bureau', 'Work'),
              row(l('Copie du ticket', 'The ticket’s copy'), l('reprise', 'resumed'), 'ok'),
            ),
            card(
              'inbox',
              l('Maison', 'Home'),
              row(l('Session lancée', 'Session started'), l('aucune', 'none')),
            ),
          ),
        ],
      ],
    },
    approve: {
      title: l('Donner son accord depuis le tableau de bord', 'Approve from the dashboard'),
      lede: l(
        'Tu n’es pas dans le chat. Le ticket t’attend sur le tableau de bord, et même sur un autre appareil avec un service partagé.',
        'You are out of the chat. The ticket waits on the dashboard, and even on another device with a shared service.',
      ),
      before: ['you', 'ticket', 'agent'],
      steps: [
        [
          'checks',
          l('Le travail est fait, les contrôles passent', 'The work is done and the checks pass'),
          l(
            'Le ticket attend ton accord. Tant que tu n’as rien dit, rien n’est livré.',
            'The ticket waits for your approval. Until you speak, nothing is delivered.',
          ),
          tests(['node --test']) +
            card(
              'tickets',
              free,
              row(l('État', 'Status'), l('attend ton accord', 'waits for your approval')),
            ),
        ],
        [
          'approval',
          l('Tu décides depuis le tableau de bord', 'You decide from the dashboard'),
          l(
            'Ouvre le ticket dans **À traiter**. Tu approuves, ou tu écris une correction. La page ne montre pas le code : lis-le avant avec `claude-relais diff`.',
            'Open the ticket under **Inbox**. You approve, or you write a correction. The page does not show the code: read it first with `claude-relais diff`.',
          ),
          card(
            'inbox',
            l('À traiter · Livraison gratuite dès 50 €', 'Inbox · Free shipping from $50'),
            row(l('Contrôles', 'Checks'), passed, 'ok'),
            row(l('Fichiers modifiés', 'Changed files'), '2'),
            `<div class="w-actions">${action(l('Approuver la livraison', 'Approve the delivery'), true)}${action(l('Demander une correction', 'Ask for a correction'))}</div>`,
          ),
        ],
        [
          'delivered',
          l('Le poste qui a le code livre', 'The device with the code delivers'),
          l(
            'Ton accord est appliqué par le poste qui détient le ticket, dès que Relais y tourne. Le code, lui, ne passe jamais par le tableau de bord.',
            'Your approval is applied by the device holding the ticket, as soon as Relais runs there. The code itself never goes through the dashboard.',
          ),
          pair(
            card(
              'inbox',
              l('Tableau de bord', 'Dashboard'),
              row(l('Accord', 'Approval'), l('donné', 'given'), 'ok'),
            ),
            card(
              'monitor',
              l('Poste qui a le code', 'Device with the code'),
              row('a41c9e2', l('livré', 'delivered'), 'ok'),
            ),
          ),
        ],
      ],
    },
    report: {
      title: l('Un ticket sans code', 'A ticket without code'),
      lede: l(
        'Une analyse, un audit, une recherche : le résultat attendu est un texte, pas un commit.',
        'An analysis, an audit, some research: the expected result is a text, not a commit.',
      ),
      skip: ['checks'],
      steps: [
        [
          'you',
          l('Tu demandes un rapport', 'You ask for a report'),
          l(
            'Dis que tu attends un écrit et que le travail se fait en arrière-plan.',
            'Say that you expect a written result and that the work happens in the background.',
          ),
          bubble(
            you,
            l(
              'Analyse pourquoi le calcul du port est lent et écris-moi un rapport, dans un ticket en arrière-plan.',
              'Analyse why the shipping calculation is slow and write me a report, in a background ticket.',
            ),
            'mine',
          ),
        ],
        [
          'ticket',
          l('Le ticket attend un rapport', 'The ticket expects a report'),
          l(
            'Pas de fichier à modifier, pas de test à passer. En ligne de commande, c’est `--proof report`.',
            'No file to change, no test to pass. On the command line this is `--proof report`.',
          ),
          card(
            'tickets',
            l('Pourquoi le calcul du port est lent', 'Why the shipping calculation is slow'),
            row(l('Preuve', 'Evidence'), l('Rapport écrit', 'Written report')),
            row(l('Fichiers', 'Files'), l('aucun', 'none')),
          ),
        ],
        [
          'agent',
          l('L’agent lit, et ne modifie rien', 'The agent reads and changes nothing'),
          l(
            'Il travaille dans sa copie. S’il change un fichier, Relais refuse le rapport.',
            'It works in its copy. If it changes a file, Relais refuses the report.',
          ),
          copy(
            row(l('Fichiers modifiés', 'Changed files'), '0', 'ok'),
            row(l('Rapport', 'Report'), l('rédigé', 'written'), 'ok'),
          ),
        ],
        [
          'approval',
          l('Tu lis le rapport et tu l’approuves', 'You read the report and approve it'),
          l(
            'Il s’affiche dans le chat et sur le tableau de bord. Tu peux aussi demander une correction.',
            'It shows in the chat and on the dashboard. You can also ask for a correction.',
          ),
          `<div class="w-card w-doc"><div class="w-cap">${icon('book', 16)}<b>${l('Rapport', 'Report')}</b></div><i></i><i></i><i></i><div class="w-actions">${action(l('Approuver le rapport', 'Approve the report'), true)}${action(l('Demander une correction', 'Ask for a correction'))}</div></div>`,
        ],
        [
          'delivered',
          l('Le ticket est clos, sans commit', 'The ticket is closed, with no commit'),
          l(
            'Rien n’est modifié ni livré dans le code. Le rapport reste dans le ticket.',
            'Nothing is changed or delivered in the code. The report stays on the ticket.',
          ),
          card(
            'tickets',
            l('Pourquoi le calcul du port est lent', 'Why the shipping calculation is slow'),
            row(l('Livraison', 'Delivery'), l('Rapport', 'Report'), 'ok'),
            row('Commit', l('aucun', 'none')),
          ),
        ],
      ],
    },
    cross: {
      title: l('Deux projets liés', 'Two linked projects'),
      lede: l(
        'L’API calcule le port, la boutique l’affiche. Tu fais la demande une seule fois, depuis l’espace qui les réunit.',
        'The API computes shipping, the shop displays it. You ask once, from the workspace that holds both.',
      ),
      steps: [
        [
          'you',
          l('Une demande pour deux dépôts', 'One request for two repositories'),
          l(
            'Ouvre `claude-relais` à la racine de l’espace et nomme les projets concernés.',
            'Open `claude-relais` at the workspace root and name the projects involved.',
          ),
          bubble(you, say.cross, 'mine'),
        ],
        [
          'ticket',
          l('Un ticket par projet, dans l’ordre', 'One ticket per project, in order'),
          l(
            'Relais propose l’ordre et attend ton accord avant de lancer quoi que ce soit.',
            'Relais proposes the order and waits for your go-ahead before starting anything.',
          ),
          card(
            'tickets',
            l('Deux tickets liés', 'Two linked tickets'),
            row('1 · api', l('calculer le port', 'compute shipping')),
            row('2 · ' + shop, l('afficher le port, après l’API', 'display shipping, after the API')),
          ) + bubble(you, say.yes, 'mine'),
        ],
        [
          'delivered',
          l('Premier tour : l’API', 'First lap: the API'),
          l(
            'Le ticket de l’API fait tout le parcours : agent, contrôles, ton accord, livraison.',
            'The API ticket goes the whole way: agent, checks, your approval, delivery.',
          ),
          card('branch', 'api', row('a41c9e2', l('livré', 'delivered'), 'ok')) +
            bubble(you, say.delivery, 'mine'),
        ],
        [
          'agent',
          l('La boutique part de l’API livrée', 'The shop starts from the delivered API'),
          l(
            'Son agent reçoit la note commune, le résumé du ticket de l’API, ses fichiers et le commit livré. Pas tes conversations.',
            'Its agent gets the shared note, the summary of the API ticket, its files and the delivered commit. Not your conversations.',
          ),
          card(
            'link',
            l('Ce que reçoit l’agent de la boutique', 'What the shop agent receives'),
            row(l('Note commune', 'Shared note'), l('port offert dès 50 €', 'free shipping from $50')),
            row(l('Version de l’API', 'API revision'), 'a41c9e2'),
          ),
        ],
        [
          'checks',
          l('Relais teste les deux versions ensemble', 'Relais tests both revisions together'),
          l(
            'Le test de la boutique tourne avec les fichiers de l’API au commit livré. S’il échoue, la boutique n’est pas livrée.',
            'The shop test runs with the API files at the delivered commit. If it fails, the shop is not delivered.',
          ),
          tests([shop + ' · npm test'], [shop + ' + api@a41c9e2']),
        ],
        [
          'delivered',
          l('Deux dépôts, un seul prix', 'Two repositories, one price'),
          l(
            'Tu valides la boutique. Chaque dépôt a son commit testé, livré dans le bon ordre.',
            'You approve the shop. Each repository has its tested commit, delivered in the right order.',
          ),
          card(
            'branch',
            l('Livrés', 'Delivered'),
            row('api', 'a41c9e2', 'ok'),
            row(shop, '7d03b55', 'ok'),
          ) + bubble(you, say.delivery, 'mine'),
        ],
      ],
    },
    auto: {
      title: l('Une liste qui avance sans toi', 'A list that goes on without you'),
      lede: l(
        'Ce poste est réglé pour travailler seul, et le projet laisse ses contrôles valider. Ce soir, tu lances quatre tickets.',
        'This device is set up to work alone, and the project lets its checks approve. Tonight you launch four tickets.',
      ),
      steps: [
        [
          'you',
          l('Tu lances la liste, puis tu fermes', 'You launch the list, then close'),
          l(
            'Un ticket que personne n’a lancé ne part jamais seul. Une fois lancé, il attend son tour.',
            'A ticket that nobody launched never starts alone. Once launched, it waits for its turn.',
          ),
          bubble(you, say.launch, 'mine'),
        ],
        [
          'ticket',
          l('Relais fixe l’ordre', 'Relais sets the order'),
          l(
            'La priorité, puis l’ancienneté. Deux tickets qui changent les mêmes fichiers passent l’un après l’autre.',
            'Priority, then age. Two tickets that change the same files go one after the other.',
          ),
          card(
            'tickets',
            l('La file', 'The queue'),
            row(zero, l('Prochain', 'Next')),
            row(total, l('Prochain', 'Next')),
            row(exporting, l('Attend · mêmes fichiers', 'Waits · same files')),
            row(gratis, l('Attend · les prix à zéro', 'Waits · the zero prices')),
          ),
        ],
        [
          'agent',
          l('Le poste travaille, dans une limite', 'The device works, within a limit'),
          l(
            'Le service ouvre une session par ticket, chacune dans sa copie. Il ne démarre plus rien quand le budget du jour est pris.',
            'The service opens one session per ticket, each in its own copy. It starts nothing more once the day’s budget is taken.',
          ),
          card(
            'monitor',
            l('Ce poste', 'This device'),
            row(l('Places prises', 'Places taken'), '2/3'),
            row(l('Budget du jour', 'Daily budget'), l('20 $ au plus', '$20 at most')),
          ),
        ],
        [
          'checks',
          l('Les contrôles décident', 'The checks decide'),
          l(
            'Un test rouge repart vers l’agent, deux fois au plus. Un fichier sensible ou un long changement passe aussi par une relecture.',
            'A failing test goes back to the agent, twice at most. A sensitive file or a long change also gets a review.',
          ),
          tests(['npm test']) +
            card(
              'eye',
              l('Validé par', 'Approved by'),
              row(l('Règle du projet', 'The project’s rule'), l('ses contrôles', 'its checks'), 'ok'),
            ),
        ],
        [
          'delivered',
          l('Livré, et le suivant démarre', 'Delivered, and the next one starts'),
          l(
            'Le commit vérifié est poussé sur la branche de base. Le ticket qui l’attendait part de cette version.',
            'The checked commit is pushed to the base branch. The ticket that waited for it starts from this version.',
          ),
          card('branch', 'main', row('a41c9e2', zero, 'ok')) +
            card('tickets', l('La file', 'The queue'), row(gratis, l('Démarre', 'Starts'))),
        ],
        [
          'approval',
          l(
            'Un doute t’attend, sans bloquer le reste',
            'A doubt waits for you, without blocking the rest',
          ),
          l(
            'L’agent pose sa question et libère sa place. Les autres tickets continuent.',
            'The agent asks its question and frees its place. The other tickets go on.',
          ),
          card(
            'inbox',
            l('À traiter', 'Inbox'),
            row(exporting, l('1 question', '1 question')),
            row(total, l('livré', 'delivered'), 'ok'),
          ),
        ],
        [
          'you',
          l('Le matin, tu réponds et tu lis le bilan', 'In the morning you answer and read the result'),
          l(
            '`claude-relais status --plan` dit ce qui reste. Réponds à la question : le travail repart où il en était.',
            '`claude-relais status --plan` says what is left. Answer the question: the work goes on where it stopped.',
          ),
          card(
            'tickets',
            l('Pendant la nuit', 'Overnight'),
            row(l('Livrés', 'Delivered'), '3', 'ok'),
            row(l('Attend ta réponse', 'Waits for your answer'), '1'),
          ),
        ],
      ],
    },
    team: {
      title: l('Un ticket pour quelqu’un', 'A ticket for someone'),
      lede: l(
        'Sam répartit le travail, Léa le fait sur son poste. Seul le ticket est partagé.',
        'Sam hands out the work, Lea does it on another device. Only the ticket is shared.',
      ),
      names: { you: l('L’équipe', 'The team') },
      steps: [
        [
          'you',
          l('Sam prépare un ticket pour Léa', 'Sam prepares a ticket for Lea'),
          l(
            'Un responsable du projet peut attribuer un ticket avant qu’il soit pris.',
            'A project manager can assign a ticket before it is claimed.',
          ),
          bubble(
            'Sam',
            l(
              'Prépare un ticket pour que src/prix.cjs conserve un prix de zéro. Attribue-le à Léa, son compte est lea.',
              'Prepare a ticket for keeping zero prices in src/price.cjs. Assign it to Lea, account lea.',
            ),
            'mine',
          ),
        ],
        [
          'ticket',
          l('Le ticket dit qui s’en occupe', 'The ticket says who does the work'),
          l(
            'Toute l’équipe voit son état sur le service partagé. Pas le code, pas les conversations.',
            'The whole team sees its status on the shared service. Not the code, not the conversations.',
          ),
          card(
            'tickets',
            l('Conserver un prix de zéro', 'Keep zero prices'),
            row(l('Attribué à', 'Assignee'), lea),
            row(l('État', 'Status'), l('à faire', 'to do')),
          ),
        ],
        [
          'agent',
          l('Le travail tourne sur le poste de Léa', 'The work runs on Lea’s device'),
          l(
            'Léa lance `claude-relais` dans son clone. Le code, les tests et la conversation y restent.',
            'Lea runs `claude-relais` in their clone. The code, the tests and the conversation stay there.',
          ),
          bubble(
            lea,
            l(
              'Retrouve le ticket qui m’est attribué sur les prix à zéro. Lance-le et montre-moi le résultat après les tests.',
              'Find the ticket assigned to me about zero prices. Start it and show me the result after the checks.',
            ),
            'mine',
          ),
        ],
        [
          'approval',
          l('Léa relit, puis publie', 'Lea reviews, then publishes'),
          l(
            'Avec une forge configurée, « publie » ouvre la demande de fusion. C’est Git qui transporte le code.',
            'With a Git host configured, “publish” opens the merge request. Git carries the code.',
          ),
          bubble(lea, l('Publie.', 'Publish.'), 'mine') +
            card(
              'branch',
              l('Demande de fusion', 'Merge request'),
              row(l('Sur la forge', 'On the Git host'), l('ouverte', 'open'), 'ok'),
            ),
        ],
        [
          'delivered',
          l('Quelqu’un fusionne, le ticket suit', 'Someone merges, the ticket follows'),
          l(
            'Une personne fusionne sur la forge. Léa demande à Relais de vérifier, et le ticket se met à jour pour tous.',
            'A person merges on the Git host. Lea asks Relais to check it, and the ticket is updated for everyone.',
          ),
          card(
            'tickets',
            l('Conserver un prix de zéro', 'Keep zero prices'),
            row(l('Demande de fusion', 'Merge request'), l('fusionnée', 'merged'), 'ok'),
            row(l('État', 'Status'), l('livré', 'delivered'), 'ok'),
          ),
        ],
      ],
    },
    list: {
      title: l('Une liste pour toute l’équipe', 'One list for the whole team'),
      lede: l(
        'Sam propose trois tickets à tous. Les postes de Léa et de Camille prennent ce qui est libre, sans se marcher dessus.',
        'Sam offers three tickets to everyone. The devices of Lea and Camille take what is free, without stepping on each other.',
      ),
      names: { you: l('L’équipe', 'The team') },
      steps: [
        [
          'you',
          l('Sam propose les tickets et les lance', 'Sam offers the tickets and launches them'),
          l(
            'Il faut être responsable du projet. Personne n’est nommé : le travail ira au premier poste libre.',
            'This takes a manager of the project. Nobody is named: the work goes to the first free device.',
          ),
          bubble('Sam', say.offer, 'mine'),
        ],
        [
          'ticket',
          l('Le premier poste libre prend un ticket', 'The first free device takes a ticket'),
          l(
            'Il y met le nom de sa personne et les autres passent au suivant. Aucun ticket n’est fait deux fois.',
            'It puts its person’s name on it and the others move on. No ticket is done twice.',
          ),
          card(
            'tickets',
            l('Proposés à tous', 'Offered to everyone'),
            row(zero, lea),
            row(total, 'Camille'),
            row(gratis, l('Attend · les prix à zéro', 'Waits · the zero prices')),
          ),
        ],
        [
          'agent',
          l('Chaque poste fait le sien', 'Each device does its own'),
          l(
            'Avec les accès et le quota de sa personne. Le travail part de ce que contient la branche distante.',
            'With the access and quota of its person. The work starts from what the remote branch holds.',
          ),
          pair(
            card('monitor', l('Poste de Léa', 'Lea’s device'), row(zero, l('en cours', 'running'))),
            card(
              'monitor',
              l('Poste de Camille', 'Camille’s device'),
              row(total, l('en cours', 'running')),
            ),
          ),
        ],
        [
          'delivered',
          l('Ce qui est vérifié est poussé', 'What is checked is pushed'),
          l(
            'Le commit rejoint la branche commune. Relais y reprend d’abord ce que les autres ont poussé, puis revérifie.',
            'The commit joins the common branch. Relais first takes in what others pushed, then checks again.',
          ),
          card('branch', 'main', row('a41c9e2', zero, 'ok')),
        ],
        [
          'agent',
          l('Le ticket qui attendait démarre ailleurs', 'The waiting ticket starts on another device'),
          l(
            'Camille a une place libre : son poste continue à partir du travail de Léa.',
            'Camille’s device has a free place: it goes on from the work Lea’s device pushed.',
          ),
          pair(
            card('monitor', l('Poste de Léa', 'Lea’s device'), row(zero, l('livré', 'delivered'), 'ok')),
            card(
              'monitor',
              l('Poste de Camille', 'Camille’s device'),
              row(total, l('livré', 'delivered'), 'ok'),
              row(gratis, l('en cours', 'running')),
            ),
          ),
        ],
        [
          'you',
          l('Sam suit la liste et répond', 'Sam follows the list and answers'),
          l(
            'Une question va à qui tient le ticket. Sam peut répondre aussi, depuis son poste ou le tableau de bord.',
            'A question goes to whoever holds the ticket. Sam can answer too, from their device or the dashboard.',
          ),
          card(
            'inbox',
            l('La liste', 'The list'),
            row(l('Livrés', 'Delivered'), '2', 'ok'),
            row(l('En cours', 'Running'), '1'),
          ),
        ],
      ],
    },
  };
}

export const kinds = [
  'fix',
  'here',
  'sensitive',
  'typo',
  'question',
  'approve',
  'report',
  'cross',
  'auto',
  'team',
  'list',
];

// Without scripts every step is a readable numbered list. The script turns
// the same markup into one panel at a time.
export function walk(k, kind, id = '') {
  const { l, text } = k;
  const story = stories(k)[kind];
  if (!story) throw new Error('Unknown walkthrough ' + kind);
  const names = {
    you: l('Toi', 'You'),
    ticket: 'Ticket',
    agent: 'Agent',
    checks: l('Contrôles', 'Checks'),
    approval: l('Accord', 'Approval'),
    delivered: l('Livré', 'Delivered'),
    ...story.names,
  };
  const skip = story.skip ?? [],
    before = story.before ?? [];
  const total = story.steps.length;
  const track = order
    .map(
      (s) =>
        `<li data-station="${s}"${skip.includes(s) ? ' class="skipped"' : ''}${before.includes(s) ? ' data-before' : ''}><span>${icon(shapes[s], 18)}</span><b>${esc(names[s])}</b></li>`,
    )
    .join('');
  const steps = story.steps
    .map(
      ([at, title, body, art], i) => `<li data-at="${order.indexOf(at)}">
      <div class="walk-text">
        <small>${i + 1} / ${total} · ${esc(names[at])}</small>
        <h3>${text(title)}</h3>
        <p>${text(body)}</p>
      </div>
      <div class="walk-art">${art}</div>
    </li>`,
    )
    .join('');
  const prev = l('Précédent', 'Previous'),
    next = l('Suivant', 'Next');
  return `<section class="walk" data-walk="${kind}"${id ? ` id="${id}" data-guide-anchor` : ''} aria-label="${esc(story.title)}">
  <div class="walk-head"><h2>${text(story.title)}</h2><p>${text(story.lede)}</p></div>
  <div class="walk-track" aria-hidden="true"><ol>${track}</ol><i class="walk-baton"></i></div>
  <ol class="walk-steps">${steps}</ol>
  <div class="walk-nav" hidden>
    <button type="button" class="walk-prev" aria-label="${prev}">${icon('left', 18)}<span>${prev}</span></button>
    <button type="button" class="walk-play" data-play="${l('Lire', 'Play')}" data-pause="Pause" data-again="${l('Revoir', 'Replay')}">${icon('pause', 16)}${icon('play', 16)}${icon('refresh', 16)}<span>Pause</span></button>
    <span class="walk-dots" role="group" aria-label="${l('Aller à une étape', 'Jump to a step')}">${story.steps
      .map(
        ([, title], i) =>
          `<button type="button" aria-label="${i + 1} · ${esc(title)}" data-tip="${i + 1} · ${esc(title)}"></button>`,
      )
      .join('')}</span>
    <button type="button" class="walk-next" aria-label="${next}"><span>${next}</span>${icon('right', 18)}</button>
    <span class="walk-status srOnly" role="status"></span>
  </div>
</section>`;
}

// The local-draft chapter compares two ways of making the same edit.
export function compare(k) {
  const { l } = k;
  const side = (shape, title, rows, verdict, tone) =>
    `<div class="w-card"><div class="w-cap">${icon(shape, 16)}<b>${esc(title)}</b></div>${rows
      .map(([name, value]) => `<div class="w-row"><span>${esc(name)}</span><b>${esc(value)}</b></div>`)
      .join(
        '',
      )}<div class="w-row ${tone}">${icon(tone === 'ok' ? 'check' : 'point', 15)}<span>node --test</span><b>${esc(verdict)}</b></div></div>`;
  const cart = l('panier.js', 'cart.js'),
    home = l('accueil.js', 'home.js');
  return `<div class="w-pair w-compare">${side(
    'terminal',
    l('claude, dans ton dossier', 'claude, in your folder'),
    [
      [cart, l('corrigé', 'fixed')],
      [home, l('brouillon, titre vide', 'draft, empty title')],
    ],
    l('échec : titre manquant', 'fails: missing title'),
    'bad',
  )}${side(
    'tickets',
    l('claude-relais, dans une copie', 'claude-relais, in a copy'),
    [
      [cart, l('corrigé', 'fixed')],
      [home, l('version de main', 'the version on main')],
    ],
    l('réussi', 'passed'),
    'ok',
  )}</div>`;
}
