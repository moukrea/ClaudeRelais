// Every walkthrough uses the same track of six stations and one panel per
// step. A story only chooses which station is active and what the panel shows.
import { readFileSync } from 'node:fs';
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
const nbsp = (text) => text.replaceAll(/(\d) (€|%|\$)/g, '$1 $2');

// The sentences a reader may type. tests/walkthrough.test.mjs sends them to
// the real command, so a bubble can never show words the product refuses.
export function script(lang) {
  const l = (fr, en) => (lang === 'en' ? en : fr);
  return {
    request: l(
      'Je veux la livraison gratuite dès 50 € d’achats. Garde les 5 € en dessous et teste les deux cas.',
      'Make shipping free on orders of $50 or more. Keep the $5 fee below that and test both cases.',
    ),
    question: l(
      'Un panier de 52 € passe à 48 € après remise. Le port est offert ?',
      'A coupon cuts a $52 order to $48. Does it still ship free?',
    ),
    answer: l('Utilise le montant après remise.', 'Use the discounted amount.'),
    opinion: l('Demande un second avis.', 'Get a second opinion.'),
    plan: l('Je valide le plan.', 'I approve the plan.'),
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
  };
}

function stories(k) {
  const { l, lang, text } = k;
  const say = script(lang);
  const you = l('Toi', 'You');
  const cart = l('panier.js', 'cart.js'),
    cartTest = l('panier.test.js', 'cart.test.js'),
    home = l('accueil.js', 'home.js'),
    shop = l('boutique', 'shop');
  const price = l('prix.js', 'price.js');
  const passed = l('réussi', 'passed'),
    changed = l('modifié', 'changed');
  // Small, concrete objects. Each panel shows one or two of them.
  const bubble = (who, words, tone = '') =>
    `<div class="w-bubble ${tone}"><b>${esc(who)}</b><span>${nbsp(esc(words))}</span></div>`;
  const row = (label, value, tone = '') =>
    `<div class="w-row ${tone}">${tone === 'ok' ? icon('check', 15) : ''}<span>${nbsp(text(label))}</span><b>${nbsp(text(value))}</b></div>`;
  const card = (shape, title, ...rows) =>
    `<div class="w-card"><div class="w-cap">${icon(shape, 16)}<b>${nbsp(esc(title))}</b></div>${rows.join('')}</div>`;
  const pair = (...cards) => `<div class="w-pair">${cards.join('')}</div>`;
  const action = (label, primary = false) =>
    `<span class="w-action${primary ? ' primary' : ''}">${esc(label)}</span>`;
  const tests = (...rows) =>
    card('check', l('Contrôles', 'Checks'), ...rows.map(([n, v]) => row(n, v ?? passed, 'ok')));
  const copy = (...rows) => card('folder', l('Copie de l’agent', 'The agent’s copy'), ...rows);

  return {
    here: {
      title: l('Un ticket dans la conversation', 'A ticket in the conversation'),
      lede: l(
        'Un prix à zéro disparaît. Tu suis la correction dans le chat, du premier test raté à l’accord local.',
        'A zero price disappears. Follow the fix in chat from a failed check to local approval.',
      ),
      names: { agent: 'Chat' },
      steps: [
        [
          'you',
          l('Tu décris le cas à corriger', 'Describe the failing case'),
          l(
            'La conversation connaît déjà le calcul des prix. Tu peux continuer ici sans choisir de modèle ni d’effort.',
            'The conversation already knows the price calculation. Keep going here without choosing a model or effort.',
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
          card(
            'folder',
            l('Copie du ticket', 'Ticket worktree'),
            row(price, 'p || null'),
            row(l('Test existant', 'Existing test'), l('absent → null', 'missing → null')),
          ),
        ],
        [
          'agent',
          l('Le chat essaie une correction', 'Chat tries a fix'),
          l(
            'La première tentative affiche bien zéro. La conversation ajoute le test demandé puis passe la main à Relais pour les contrôles du projet.',
            'The first attempt shows zero. The conversation adds the requested test and asks Relais to run the project checks.',
          ),
          card(
            'terminal',
            price,
            row(l('Essai', 'Attempt'), 'p || 0'),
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
          l('La conversation corrige et vérifie', 'Chat fixes it and checks again'),
          l(
            'Le changement conserve zéro et réserve null aux valeurs absentes. Les contrôles passent. Relais prépare le commit.',
            'The fix keeps zero and returns null for missing values. Both checks pass. Relais prepares the commit.',
          ),
          card(
            'terminal',
            price,
            row(l('Correction', 'Fix'), 'p ?? null'),
            row('0', '0', 'ok'),
            row(l('Absent', 'Missing'), 'null', 'ok'),
          ),
        ],
        [
          'approval',
          l('Tu relis avant de valider', 'Review before approving'),
          l(
            'La revue complète s’ouvre sur ton poste. Vérifie les deux fichiers, les contrôles et la cible. Le formulaire attend sur **No**. Tu choisis **Yes** puis tu valides.',
            'The full review opens locally. Inspect both files, the checks and the target. The form starts at **No**. Choose **Yes** and confirm.',
          ),
          card(
            'eye',
            'relais/' + shop + '/integration',
            row('node --test', passed, 'ok'),
            row(l('Commit relu', 'Reviewed commit'), 'fb5e782cb292'),
            row(l('Accord', 'Approval'), 'No → Yes'),
          ),
        ],
        [
          'delivered',
          l('Le commit relu est intégré', 'The reviewed commit lands'),
          l(
            'Relais vérifie à nouveau la base et la révision du ticket. Le commit rejoint la branche locale. Tu peux poursuivre la conversation sans message d’accord supplémentaire.',
            'Relais checks the base and ticket revision again. The commit lands on the local branch. You can continue without another approval message.',
          ),
          card(
            'branch',
            'relais/' + shop + '/integration',
            row('fb5e782cb292', l('intégré', 'integrated'), 'ok'),
            row('main', l('inchangée', 'unchanged')),
          ),
        ],
      ],
    },
    fix: {
      title: l('Un correctif, du message à la livraison', 'A fix, from your message to delivery'),
      lede: l(
        'Tu veux la livraison gratuite dès 50 €. Tu as un brouillon en cours dans le même dossier.',
        'You want free shipping from $50. You have a draft in progress in the same folder.',
      ),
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
            'Le ticket garde la demande, ce qui prouvera que c’est réussi et les fichiers concernés. Il reste là si tu fermes le chat.',
            'The ticket keeps the request, what will prove it works and the files involved. It stays when you close the chat.',
          ),
          card(
            'tickets',
            l('Livraison gratuite dès 50 €', 'Free shipping from $50'),
            row(
              l('Réussi si', 'Done when'),
              l('49 € paie 5 €, 50 € ne paie rien', '$49 pays $5, $50 pays nothing'),
            ),
            row(l('Fichiers', 'Files'), cart + ', ' + cartTest),
          ),
        ],
        [
          'agent',
          l('Un agent code dans une copie du projet', 'An agent codes in a copy of the project'),
          l(
            'Il reçoit le ticket, pas ta conversation. Ton dossier ne bouge pas : ton brouillon reste comme tu l’as laissé.',
            'It gets the ticket, not your conversation. Your folder is untouched: your draft stays as you left it.',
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
            'Les tests du projet tournent dans la copie de l’agent, sans ton brouillon. S’ils échouent, rien n’est livré.',
            'The project’s tests run in the agent’s copy, without your draft. If they fail, nothing is delivered.',
          ),
          tests(['node --test'], ['node --check ' + cart]),
        ],
        [
          'approval',
          l('Tu relis et tu donnes ton accord', 'You review and approve'),
          l(
            'Relais te montre les fichiers modifiés et les contrôles réussis. Par défaut, rien n’est livré sans ton oui.',
            'Relais shows the changed files and the passed checks. By default nothing is delivered without your yes.',
          ),
          card(
            'eye',
            l('2 fichiers modifiés', '2 files changed'),
            row(cart, '+1 −1'),
            row(cartTest, '+9'),
          ) + bubble(you, say.delivery, 'mine'),
        ],
        [
          'delivered',
          l('C’est livré, ton brouillon est intact', 'Delivered, and your draft is intact'),
          l(
            'Le commit testé arrive sur une branche d’intégration. `main` ne bouge pas : la fusion finale reste ta décision.',
            'The tested commit lands on an integration branch. `main` does not move: the final merge stays your call.',
          ),
          card(
            'branch',
            `relais/${shop}/integration`,
            row('a41c9e2', l('Livraison gratuite dès 50 €', 'Free shipping from $50'), 'ok'),
          ) +
            card(
              'folder',
              l('Ton dossier', 'Your folder'),
              row(home, l('brouillon toujours là', 'draft still there')),
            ),
        ],
      ],
    },
    question: {
      title: l('Quand l’agent a une question', 'When the agent has a question'),
      lede: l(
        'Tu as demandé la livraison gratuite dès 50 €. L’agent tombe sur un cas que tu n’as pas précisé.',
        'You asked for free shipping from $50. The agent meets a case you did not specify.',
      ),
      before: ['you', 'ticket'],
      steps: [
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
            'La même session reprend avec ta réponse, là où elle s’était arrêtée. Ensuite : contrôles, accord, livraison.',
            'The same session resumes with your answer, where it stopped. Then: checks, approval, delivery.',
          ),
          pair(
            card(
              'monitor',
              l('Bureau', 'Work'),
              row(l('Même session', 'Same session'), l('reprise', 'resumed'), 'ok'),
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
        'Tu n’es pas dans le chat, ou pas sur le poste qui a le code. Le ticket t’attend sur le tableau de bord.',
        'You are out of the chat, or away from the device with the code. The ticket waits on the dashboard.',
      ),
      before: ['you', 'ticket', 'agent'],
      steps: [
        [
          'checks',
          l('L’agent a fini, les contrôles passent', 'The agent is done and the checks pass'),
          l(
            'Le ticket attend ton accord. Tant que tu n’as rien dit, rien n’est livré.',
            'The ticket waits for your approval. Until you speak, nothing is delivered.',
          ),
          tests(['node --test']) +
            card(
              'tickets',
              l('Livraison gratuite dès 50 €', 'Free shipping from $50'),
              row(l('État', 'Status'), l('attend ton accord', 'waits for your approval')),
            ),
        ],
        [
          'approval',
          l('Tu décides depuis le tableau de bord', 'You decide from the dashboard'),
          l(
            'Dans l’app ou le navigateur, ouvre le ticket dans **À traiter**. Tu approuves, ou tu demandes une correction qui repart vers l’agent.',
            'In the app or the browser, open the ticket under **Inbox**. You approve, or you ask for a correction that goes back to the agent.',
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
            'Dis clairement que tu attends un écrit et qu’aucun fichier ne doit changer.',
            'Say plainly that you expect a written result and that no file may change.',
          ),
          bubble(
            you,
            l(
              'Analyse pourquoi le calcul du port est lent et rends-moi un rapport. Ne modifie aucun fichier.',
              'Analyse why the shipping calculation is slow and give me a report. Do not change any file.',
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
            'Son agent reçoit la règle publiée par l’API et le commit livré. Pas le reste du code, pas tes conversations.',
            'Its agent gets the rule published by the API and the delivered commit. Not the rest of the code, not your conversations.',
          ),
          card(
            'link',
            l('Ce que reçoit l’agent de la boutique', 'What the shop agent receives'),
            row(l('Règle de l’API', 'API rule'), l('port offert dès 50 €', 'free shipping from $50')),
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
    team: {
      title: l('À plusieurs sur un projet', 'Several people on one project'),
      lede: l(
        'Sam répartit le travail, Léa le fait sur son poste. Seul le ticket est partagé.',
        'Sam hands out the work, Léa does it on her device. Only the ticket is shared.',
      ),
      names: { you: l('L’équipe', 'The team') },
      steps: [
        [
          'you',
          l('Sam prépare un ticket pour Léa', 'Sam prepares a ticket for Léa'),
          l(
            'Un responsable du projet peut attribuer un ticket avant qu’il soit pris.',
            'A project manager can assign a ticket before it is claimed.',
          ),
          bubble(
            'Sam',
            l(
              'Prépare un ticket pour que src/prix.cjs conserve un prix de zéro. Attribue-le à Léa, son compte est lea.',
              'Prepare a ticket for keeping zero prices in src/price.cjs. Assign it to Léa, account lea.',
            ),
            'mine',
          ),
        ],
        [
          'ticket',
          l('Le ticket dit qui travaille, et où', 'The ticket says who works, and where'),
          l(
            'Toute l’équipe voit son état sur le service partagé. Pas le code, pas les conversations.',
            'The whole team sees its status on the shared service. Not the code, not the conversations.',
          ),
          card(
            'tickets',
            l('Conserver un prix de zéro', 'Keep zero prices'),
            row(l('Attribué à', 'Assignee'), 'Léa'),
            row(l('Poste', 'Device'), l('portable de Léa', 'Léa’s laptop')),
          ),
        ],
        [
          'agent',
          l('Le travail tourne sur le poste de Léa', 'The work runs on Léa’s device'),
          l(
            'Léa lance `claude-relais` dans son clone. L’agent, les tests et la conversation restent chez elle.',
            'Léa runs `claude-relais` in her clone. The agent, the tests and the conversation stay with her.',
          ),
          bubble(
            'Léa',
            l(
              'Retrouve le ticket qui m’est attribué sur les prix à zéro. Lance-le et montre-moi le résultat après les tests.',
              'Find the ticket assigned to me about zero prices. Start it and show me the result after the checks.',
            ),
            'mine',
          ),
        ],
        [
          'approval',
          l('Léa relit, puis publie', 'Léa reviews, then publishes'),
          l(
            'Avec une forge configurée, « publie » ouvre la demande de fusion. C’est Git qui transporte le code.',
            'With a Git host configured, “publish” opens the merge request. Git carries the code.',
          ),
          bubble('Léa', l('Publie.', 'Publish.'), 'mine') +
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
            'Une personne fusionne sur la forge. Relais le vérifie depuis le poste de Léa et met le ticket à jour pour tous.',
            'A person merges on the Git host. Relais checks it from Léa’s device and updates the ticket for everyone.',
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
    plan: {
      title: l('Un fichier sensible : plan, puis revue', 'A sensitive file: plan, then review'),
      lede: l(
        'Le projet protège le panier et demande un plan. Pour la même livraison gratuite, deux garde-fous s’ajoutent.',
        'The project protects the cart and asks for a plan. For the same free shipping, two safeguards are added.',
      ),
      before: ['you'],
      steps: [
        [
          'ticket',
          l('Avant de coder, un plan', 'A plan before any code'),
          l(
            'Sur un fichier protégé, un agent propose d’abord ce qu’il compte changer et tester.',
            'On a protected file, an agent first proposes what it means to change and test.',
          ),
          card(
            'tickets',
            'Plan',
            row(l('Changer', 'Change'), l('le seuil dans ' + cart, 'the threshold in ' + cart)),
            row(l('Tester', 'Test'), l('49 €, 50 € et avec remise', '$49, $50 and with a coupon')),
          ),
        ],
        [
          'you',
          l('Tu valides ce plan précis', 'You approve this exact plan'),
          l(
            `Tu peux aussi le corriger. Ou écrire « ${say.opinion} » avant de répondre.`,
            `You can also correct it. Or write “${say.opinion}” before you reply.`,
          ),
          bubble(you, say.plan, 'mine'),
        ],
        [
          'agent',
          l('L’agent applique le plan validé', 'The agent applies the approved plan'),
          l(
            'Il code dans sa copie, comme pour n’importe quel ticket.',
            'It codes in its copy, as for any other ticket.',
          ),
          copy(row(cart, changed), row(cartTest, changed)),
        ],
        [
          'checks',
          l('Après les tests, une revue indépendante', 'After the tests, an independent review'),
          l(
            'Un autre agent relit le changement. Ce n’est pas lui qui a écrit le code.',
            'Another agent reviews the change. It did not write the code.',
          ),
          tests(
            ['node --test'],
            [l('Revue indépendante', 'Independent review'), l('validée', 'approved')],
          ),
        ],
        [
          'approval',
          l('Puis ton accord, comme d’habitude', 'Then your approval, as usual'),
          l(
            'Tu vois le plan, les contrôles et la revue avant de livrer.',
            'You see the plan, the checks and the review before delivering.',
          ),
          bubble(you, say.delivery, 'mine'),
        ],
      ],
    },
    express: {
      title: l('Une faute de frappe', 'A typo'),
      lede: l(
        'Pour un mot dans un petit fichier, lancer un agent serait disproportionné.',
        'For one word in a small file, starting an agent would be out of proportion.',
      ),
      skip: ['agent'],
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
          'ticket',
          l('Le chat fournit la correction avec le ticket', 'The chat supplies the fix with the ticket'),
          l(
            'Fichier court, propre et sans risque : aucun autre agent ne démarre.',
            'A short, clean, low-risk file: no other agent starts.',
          ),
          `<div class="w-card w-diff"><div class="w-cap">${icon('tickets', 16)}<b>${l('libelles.js', 'labels.js')}</b></div><code class="minus">− ${l('Livraion', 'Shiping')}</code><code class="plus">+ ${l('Livraison', 'Shipping')}</code></div>`,
        ],
        [
          'checks',
          l('Relais applique la ligne et lance les tests', 'Relais applies the line and runs the tests'),
          l(
            'Si la correction ne s’applique pas ou si un test échoue, un agent reprend le ticket.',
            'If the fix does not apply or a test fails, an agent picks up the ticket.',
          ),
          tests([l('Correction appliquée', 'Fix applied'), l('1 ligne', '1 line')], ['node --test']),
        ],
        [
          'approval',
          l('Tu valides : même un mot laisse une trace', 'You approve: even one word leaves a record'),
          l(
            'Le ticket garde la demande, les contrôles et le commit.',
            'The ticket keeps the request, the checks and the commit.',
          ),
          bubble(you, say.delivery, 'mine'),
        ],
      ],
    },
  };
}

export const kinds = [
  'here',
  'fix',
  'question',
  'approve',
  'report',
  'cross',
  'team',
  'plan',
  'express',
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
        <h3>${nbsp(text(title))}</h3>
        <p>${nbsp(text(body))}</p>
      </div>
      <div class="walk-art">${art}</div>
    </li>`,
    )
    .join('');
  const prev = l('Précédent', 'Previous'),
    next = l('Suivant', 'Next');
  return `<section class="walk" data-walk="${kind}"${id ? ` id="${id}" data-guide-anchor` : ''} aria-label="${esc(story.title)}">
  <div class="walk-head"><h2>${nbsp(text(story.title))}</h2><p>${nbsp(text(story.lede))}</p></div>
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

// The savings chapter states the three published pairs as a plain table.
export function measured(k) {
  const { l, lang } = k;
  const { rows } = JSON.parse(
    readFileSync(new URL('../../docs/benchmarks/conversation.json', import.meta.url)),
  );
  const pairs = rows
    .filter((r) => r.arm === 'direct')
    .map((d) => [d, rows.find((r) => r.trial === d.trial && r.arm === 'relais')]);
  if (rows.length !== 6 || pairs.length !== 3 || pairs.some(([d, r]) => !r || r.tokens >= d.tokens))
    throw new Error('Review the savings table against the published conversation trials');
  const n = (v) => v.toLocaleString(lang);
  const usd = (v) => {
    const s = v.toLocaleString(lang, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
    return l(s + ' $', '$' + s);
  };
  const cut = (d, r) =>
    '−' +
    (100 * (1 - r / d)).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) +
    l(' %', '%');
  return `<div class="tableWrap"><table class="measures">
  <thead><tr><th>${l('Essai', 'Trial')}</th><th>Claude Code</th><th>Claude Relais</th><th>${l('Écart', 'Change')}</th></tr></thead>
  <tbody>${pairs
    .map(
      ([d, r]) =>
        `<tr><th>${d.trial}</th><td>${n(d.tokens)} tokens<small>${usd(d.usd)}</small></td><td>${n(r.tokens)} tokens<small>${usd(r.usd)}</small></td><td>${cut(d.tokens, r.tokens)}<small>${cut(d.usd, r.usd)}</small></td></tr>`,
    )
    .join('')}</tbody></table></div>`;
}
