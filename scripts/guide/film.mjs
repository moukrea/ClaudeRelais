import { icon, esc } from './kit.mjs';
import { journey } from './illustrations.mjs';
import { channelLinks } from './questions.mjs';

// Each story uses the same timeline and transport. Decisions are explicit
// stops. Rehearsing an alternative must change the checks, diff and commit.
function story({ l }, express) {
  const shop = l('boutique', 'shop'),
    file = express ? l('src/prix.cjs', 'src/price.cjs') : l('src/etiquette.js', 'src/label.js');
  const target = 'relais/' + shop + '/integration';
  const zero = l('Gratuit', 'Free');
  const missing = l('Sur demande', 'On request');
  const response = `<span data-result>${missing}</span>`;
  const sha = express ? '8c7d67e' : '<span data-sha>0e1ad45</span>';
  const branch = `<span class="git-ref">${icon('branch', 15)}<span>${target}</span></span>`;
  const title = express
    ? l('Conserver un prix à zéro', 'Preserve a zero price')
    : l('Prix des articles gratuits', 'Free item prices');
  const ticket = express ? 'R-B2F97A0301' : 'R-8C47A02B1E';
  const ask = express
    ? l(
        'Dans src/prix.cjs, garde le zéro et renvoie null si le prix manque. Lance les tests.',
        'In src/price.cjs, keep zero and return null for missing prices. Run the tests.',
      )
    : l(
        'Sur les fiches produit, affiche « Gratuit » pour les articles à 0 €.',
        'Show “Free” on the product page when an item costs €0.',
      );
  const check = (v, answer, time) =>
    `<div data-at="${time}" class="test-case"><code>${v}</code>${icon('arrow', 15)}<b>${answer}</b>${icon('circle', 17)}</div>`;
  const acts = [
    {
      id: 'request',
      name: l('Demande', 'Request'),
      glyph: 'terminal',
      run: 5500,
      heading: l('Tu parles à Relais', 'You talk to Relais'),
      caption: l(
        'Le dossier courant désigne le projet. Une commande suffit.',
        'The current folder selects the project. One command is enough.',
      ),
      body: `<div class="sim-terminal">
        <div class="sim-path">${icon('folder', 16)} ~/Code/Studio/${shop}</div>
        <div class="sim-call"><b>❯</b> <span data-type="0:750">claude-relais</span></div>
        <div class="sim-prompt" data-at="780">${icon('chat', 17)}<span data-type="860:1900">${ask}</span></div>
      </div>`,
      flights: '0:chat:2750:1750',
    },
    {
      id: 'brief',
      name: l('Ticket', 'Ticket'),
      glyph: 'tickets',
      run: 5100,
      heading: express
        ? l('La correction tient en une ligne', 'A one-line fix')
        : l('L’agent reçoit un ticket ciblé', 'A focused ticket for the agent'),
      caption: express
        ? l(
            'Relais applique la ligne proposée dans une copie Git séparée. Aucun autre agent ne démarre.',
            'Relais applies the proposed line in a separate checkout. No extra agent starts.',
          )
        : l(
            'L’agent reçoit le résultat attendu, les fichiers et les contrôles. La conversation reste chez l’orchestrateur.',
            'The agent gets a goal, files and checks. The conversation stays with the orchestrator.',
          ),
      body: `<div class="ticket-press">
        <div class="receipt" data-at="80" data-print>
          <div class="stub-main"><span class="receipt-id">${ticket}<b>${express ? 'Express' : l('Délégué', 'Delegated')}</b></span>
          <strong data-at="380">${title}</strong>
          <div class="scope" data-at="800">${icon('folder', 15)}${file} <span>·</span> node --test</div></div>
          <div class="stub-end"><span class="barcode"></span>${shop}</div>
        </div></div>`,
      flights: express ? '1:bolt:1830:1850' : '1:tickets:1830:1850',
    },
  ];
  if (!express)
    acts.push({
      id: 'question',
      name: l('Question', 'Question'),
      glyph: 'help',
      run: 3450,
      gate: true,
      heading: l('L’agent attend ton choix', 'The agent needs your input'),
      caption: l(
        'Réponds dans le chat avec 1, 2 ou tes consignes. Où voir la question ?',
        'Reply in chat with 1, 2 or your own instructions. Where can you see the question?',
      ),
      body: `<div class="decision">
      <strong>${l('Et si le produit n’a pas de prix renseigné ?', 'What if the item has no price set?')}</strong>
      <div class="decision-options" role="group" aria-label="${l('Ta réponse', 'Your reply')}">
        <button aria-keyshortcuts="1" data-answer="0" data-value="${missing}" data-at="1920"><kbd>1</kbd><b>${missing}</b><small>${l('Recommandé', 'Recommended')}</small></button>
        <button aria-keyshortcuts="2" data-answer="1" data-value="—" data-at="2090"><kbd>2</kbd><b>${l('Un tiret « — »', 'A dash “—”')}</b></button>
      </div>
    </div>`,
      flights: '3:help:0:1150 2:help:1170:1150',
    });
  const result = express ? 'null' : response;
  acts.push(
    {
      id: 'tests',
      name: l('Tests', 'Tests'),
      glyph: 'check',
      run: express ? 4500 : 5500,
      heading: express
        ? l('Relais vérifie la correction', 'Relais checks the fix')
        : l('Le même ticket reprend', 'The same ticket resumes'),
      caption: express
        ? l(
            'Si les tests échouent, un agent peut reprendre le même ticket dans le budget restant.',
            'If checks fail, an agent can take over the same ticket within the remaining budget.',
          )
        : l(
            'Ta réponse est enregistrée. L’agent termine le code et Relais lance les tests du projet.',
            'Your answer is saved. The agent finishes the code and Relais runs the project checks.',
          ),
      body: `<div class="run-checks">
        <div class="run-title">${icon('terminal', 17)} node --test <span data-at="${express ? 2000 : 3200}">3 / 3</span></div>
        <div class="test-grid">${check('0', express ? '0' : zero, express ? 400 : 1550)}
        ${check(express ? l('absent', 'missing') : 'null', result, express ? 900 : 2050)}
        ${check('12', express ? '12' : l('12 €', '€12'), express ? 1400 : 2600)}</div>
      </div>`,
      flights: express ? '3:check:2250:1650' : '0:chat:0:790 1:chat:820:870 3:check:3200:1490',
    },
    {
      id: 'approval',
      name: l('Accord', 'Approval'),
      glyph: 'eye',
      run: 3400,
      gate: true,
      heading: l('Relis le diff et la destination', 'Review the diff and target'),
      caption: express
        ? l(
            'Dans le terminal, passe de No à Yes avec Espace et confirme. Dans le chat, réponds « oui » à cette seule livraison.',
            'In the terminal, press Space to switch from No to Yes and confirm. In chat, reply “yes” to this delivery alone.',
          )
        : l(
            'Pour intégrer ce commit, réponds « oui » dans le chat. Ta réponse précédente concernait seulement le prix.',
            'Reply “yes” in chat to integrate this commit. Your previous answer only covered the price.',
          ),
      body: `<div class="patch">
        <div class="patch-title"><span>${file}</span><b>${icon('check', 15)} node --test</b></div>
        <div class="diff-code">
          <code data-at="220">− ${express ? 'product.price || null' : 'return price ? money(price) : "—"'}</code>
          ${
            express
              ? '<code data-at="570">+ product.price ?? null</code>'
              : `<code data-at="570">+ if (price == null) return "${response}"</code><code data-at="830">+ return price === 0 ? "${zero}" : money(price)</code>`
          }
        </div>
        <div class="approval-row" data-at="1290">${branch}<button data-approve>${icon('check', 16)}${l('Intégrer', 'Integrate')} ${sha}</button></div>
      </div>`,
      flights: '2:check:50:1320',
    },
    {
      id: 'delivery',
      name: l('Livraison', 'Delivery'),
      glyph: 'branch',
      run: 4300,
      heading: l('Livré sur la branche locale', 'Delivered to the local branch'),
      caption: l(
        'Le ticket conserve le commit et les tests. Tu choisis quand fusionner dans main.',
        'The ticket keeps the commit and test results. You decide when to merge into main.',
      ),
      body: `<div class="delivery-map">
        <svg viewBox="0 0 124 90" aria-hidden="true">
          <path d="M7 17H115" stroke="#969792" stroke-width="3"/>
          <path class="fork" pathLength="1" d="M36 17C64 17 42 73 79 73H111" fill="none" stroke="#67d298" stroke-width="3"/>
          ${[12, 36, 74, 108].map((x) => `<circle cx="${x}" cy="17" r="6" stroke="#a9aba6" stroke-width="3" fill="#222226"/>`).join('')}
          <g data-at="1510"><circle cx="108" cy="73" r="15" fill="#67d298" opacity=".22"/><circle cx="108" cy="73" r="8" fill="#67d298"/></g>
        </svg>
        <div class="git-rows"><div><code>main</code><span>${l('Intacte', 'Unchanged')}</span></div>
        <div data-at="1270"><code>${target}</code><span>${icon('check', 15)} ${sha}</span></div></div>
      </div>`,
      flights: '0:check:0:790 1:branch:810:850 3:check:1970:830 2:check:2810:830',
    },
  );
  const mode = express ? 'express' : 'agent';
  return `<div class="story" data-route="${mode}" ${express ? 'hidden' : ''}>
    <div class="acts">
    ${acts
      .map(
        (
          a,
          i,
        ) => `<section class="act act-${a.id}" data-act="${a.id}" data-time="${a.run}" data-path="${a.flights}" ${a.gate ? 'data-gate' : ''} ${i ? 'hidden' : ''}>
      <div class="prop">${a.body}</div>
      <div class="narration"><h2>${esc(a.heading)}</h2><p>${esc(a.caption)}</p>${a.id === 'question' ? channelLinks(l) : ''}</div>
    </section>`,
      )
      .join('')}
    </div>
    <div class="chapters" role="group" aria-label="${l('Étapes du ticket', 'Ticket stages')}">
      ${acts.map((a, i) => `<button data-scene="${i}" data-tip="${a.name}" aria-label="${a.name}" aria-pressed="${!i}"><span class="meter"><i></i></span>${icon(a.glyph, 15)}<span class="cue-label">${a.name}</span></button>`).join('')}
    </div>
  </div>`;
}

export function film(k) {
  const { l, link } = k;
  const control = (key, glyph, label) =>
    `<button type="button" class="iconBtn" data-${key} data-tip="${label}" aria-label="${label}">${icon(glyph, 18)}</button>`;
  return `<span id="express" data-guide-anchor></span><span id="demo-question" data-guide-anchor></span><div data-film data-mode="agent" class="cinema">
    <div class="film-head">
      <div class="tabs" data-rail role="group" aria-label="${l('Parcours', 'Route')}">
        <button data-mode="agent" aria-pressed="true">${icon('chat', 16)}${l('Avec un agent', 'With an agent')}</button>
        <button data-mode="express" aria-pressed="false">${icon('bolt', 16)}Express</button>
      </div>
      <span class="simulation">${l('Simulation · sans quota', 'Simulation · no quota')}</span>
    </div>
    <div class="theatre">
      ${journey([
        ['terminal', l('Ton chat', 'Your chat')],
        ['relais', 'Relais'],
        [
          'agent',
          `<span data-agent>Agent</span><span data-express>${l('Contrôles', 'Checks')}</span>`,
          'checks',
        ],
      ])}
      ${story(k, false)}
      ${story(k, true)}
    </div>
    <div class="transport">
      <button data-play>${icon('play', 16)}${l('Lire', 'Play')}</button>
      ${control('prev', 'left', l('Étape précédente', 'Previous step'))}
      ${control('next', 'right', l('Étape suivante', 'Next step'))}
      <span class="position" aria-hidden="true"></span>
      <span class="grow"></span>
      <button data-speed class="iconBtn" data-tip="${l('Vitesse de lecture', 'Playback speed')}" aria-label="${l('Vitesse de lecture', 'Playback speed')} 1×">1×</button>
      ${control('reset', 'refresh', l('Recommencer', 'Start over'))}
    </div>
    <span class="srOnly" role="status" data-caption></span>
  </div>
  <div class="film-transcript">${k.steps(
    [
      l('Demande', 'Request'),
      k.p(
        l(
          'Dans le dossier boutique, tape `claude-relais`. Demande à afficher « Gratuit » pour les articles à 0 €.',
          'In the shop folder, type `claude-relais`. Ask to show “Free” on items priced at €0.',
        ),
      ),
    ],
    [
      l('Ticket', 'Ticket'),
      k.p(
        l(
          'Relais transmet à l’agent le but, les fichiers utiles et les contrôles du projet.',
          'Relais sends the goal, relevant files and project checks to the agent.',
        ),
      ),
    ],
    [
      l('Question', 'Question'),
      k.p(
        l(
          'Un prix manque. L’agent s’arrête. Choisis « Sur demande » ou « — » dans le chat.',
          'A price is missing. The agent stops. Choose “On request” or “—” in chat.',
        ),
      ),
    ],
    [
      l('Tests', 'Checks'),
      k.p(
        l(
          'Le travail reprend sur le même ticket. Relais vérifie zéro, le prix manquant et un prix ordinaire.',
          'Work resumes on the same ticket. Relais checks zero, a missing price and a regular price.',
        ),
      ),
    ],
    [
      l('Accord', 'Approval'),
      k.p(
        l(
          'Relis le diff, les tests, le commit et la branche cible avant de valider.',
          'Read the diff, tests, commit and target branch before approving.',
        ),
      ),
    ],
    [
      l('Livraison', 'Delivery'),
      k.p(
        l(
          'Le commit est intégré dans `relais/boutique/integration`. La branche `main` reste intacte.',
          'The commit lands on `relais/shop/integration`. The `main` branch stays untouched.',
        ),
      ),
    ],
  )}${k.note(l('En Express, Relais peut appliquer une ligne fournie par l’orchestrateur sans lancer un autre agent. Le ticket, les tests et l’accord restent les mêmes.', 'With Express, Relais can apply a line supplied by the orchestrator without another agent. The same ticket, checks and approval apply.'))}</div>
  <div class="after">${link('#questions', l('Où arrive la question ?', 'Where does the question appear?'))}${link('#cross-project', l('Démo sur deux projets', 'Two-project demo'), 'branch')}${link('#review', l('Comprendre les accords', 'Understand approvals'))}${link('#chat', l('Essayer dans mon projet', 'Try it in my project'))}</div>`;
}
