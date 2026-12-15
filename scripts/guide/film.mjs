import { icon, esc } from './kit.mjs';
import { machine } from './illustrations.mjs';

// Each entry contains an actor, an action and a piece of concrete evidence.
// The complete story is ordinary HTML. Motion only highlights that same text.
export function reel(k, kind, heading, tag, beats, columns = 3, anchor = '') {
  const { l } = k;
  const count = String(beats.length).padStart(2, '0');
  return `<section class="reel reel-${kind}" data-reel="${kind}" aria-label="${esc(heading)}" ${anchor ? `id="${anchor}" data-guide-anchor` : ''}>
    <div class="reel-title"><strong>${icon('layers', 16)} ${esc(heading)}</strong><span>${esc(tag)}</span></div>
    <div class="atlas cols-${columns}" aria-hidden="true">
      <svg class="routes" fill="none" focusable="false"></svg>
      ${beats
        .map(
          ([id, art, glyph, title, sub], i) => `<div class="hub hub-${id}" data-node="${id}">
        <div class="model"><span class="lit"></span>${machine(art)}<i>${icon(glyph, 13)}</i></div>
        <span class="who">${esc(title)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}
      </div>`,
        )
        .join('')}
      <span class="signal"></span>
    </div>
    <ol class="beats">
    ${beats
      .map(
        (
          [id, , glyph, title, , text, example, duration],
          i,
        ) => `<li data-beat="${id}" data-ms="${duration || 3200}">
      <div class="beat-head">${icon(glyph, 16)}<b>${esc(title)}</b><span>${String(i + 1).padStart(2, '0')} / ${count}</span></div>
      <p>${k.text(text)}</p><div class="trace">${k.text(example)}</div>
    </li>`,
      )
      .join('')}
    </ol>
    <div class="playline" aria-hidden="true"></div>
  </section>`;
}

export function relay(k, kind = 'team') {
  const { l } = k;
  const cart = l('Boutique', 'Shop');
  return reel(
    k,
    kind,
    kind === 'team'
      ? l('Prix à zéro', 'Zero prices')
      : l('Du message à la livraison', 'From request to delivery'),
    cart + ' · R-8C47A02B1E',
    [
      [
        'request',
        'terminal',
        'chat',
        l('Ton message', 'Your message'),
        null,
        l(
          '« Garde les prix à zéro et distingue les articles sans prix. »',
          '“Keep zero prices visible and distinguish items with no price.”',
        ),
        l('`~/Studio/boutique`  ›  `claude-relais`', '`~/Studio/shop`  ›  `claude-relais`'),
      ],
      [
        'lead',
        'relais',
        'layers',
        l('Orchestrateur', 'Orchestrator'),
        null,
        l(
          'Depuis le dossier courant, Relais retrouve le projet, les droits et les tests.',
          'Relais uses your folder to find the project, permissions and checks.',
        ),
        l('Espace Studio  →  **Boutique**', 'Studio workspace  →  **Shop**'),
      ],
      [
        'brief',
        'inbox',
        'tickets',
        l('Ticket', 'Ticket'),
        null,
        l(
          'L’agent reçoit les critères et les fichiers utiles. Ton historique reste dans le chat.',
          'The agent gets the criteria and relevant files. Your chat history stays in the chat.',
        ),
        l(
          '`prix.cjs`  ·  `prix.test.cjs`  ·  **2 cas limites**',
          '`price.cjs`  ·  `price.test.cjs`  ·  **2 edge cases**',
        ),
      ],
      [
        'consult',
        'agent',
        'search',
        l('Consultant', 'Consultant'),
        l('Sur demande', 'On request'),
        l(
          'Une consultation en lecture seule retrouve la règle de prix du précédent ticket.',
          'A read-only consultation finds the pricing rule from an earlier ticket.',
        ),
        l(
          '`0`  →  **gratuit**    ·    `null`  →  prix inconnu',
          '`0`  →  **free**    ·    `null`  →  unknown price',
        ),
      ],
      [
        'plan',
        'agent',
        'lock',
        l('Planificateur', 'Planner'),
        l('Si sensible', 'If sensitive'),
        l(
          'Ici, le calcul du prix est sensible. Tu valides le plan avant la première modification.',
          'Pricing is marked sensitive here. You approve the plan before the first edit.',
        ),
        l(
          'Tests de prix  →  affichage  →  **plan accepté**',
          'Price tests  →  display  →  **plan approved**',
        ),
        3600,
      ],
      [
        'worker',
        'agent',
        'terminal',
        l('Implémenteur', 'Implementer'),
        null,
        l(
          'Il reproduit le défaut dans une copie Git isolée et cherche ce qui manque.',
          'It reproduces the defect in an isolated Git checkout and spots a missing rule.',
        ),
        l('`0`  →  `—`    ·    attendu **0,00 €**', '`0`  →  `—`    ·    expected **$0.00**'),
      ],
      [
        'ask',
        'inbox',
        'point',
        'Questions',
        l('Si besoin', 'If needed'),
        l(
          '« Quel texte afficher si le prix manque ? » La question arrive toute seule.',
          '“What should we show when a price is missing?” The question appears automatically.',
        ),
        l('Conseil de l’agent  ·  **Sur demande**', 'Agent recommendation  ·  **On request**'),
      ],
      [
        'resume',
        'agent',
        'refresh',
        l('Reprise', 'Resume'),
        null,
        l(
          'Dans cet exemple, Léa répond « Sur demande ». Seul l’agent bloqué reprend.',
          'In this example, Lea replies “On request”. Only the waiting agent resumes.',
        ),
        l(
          'Même ticket  ·  même poste  ·  **budget restant**',
          'Same ticket  ·  same device  ·  **remaining budget**',
        ),
      ],
      [
        'checks',
        'checks',
        'check',
        'Tests',
        null,
        l(
          'Relais exécute les tests du dépôt. En cas d’échec, il transmet l’erreur à l’implémenteur.',
          'Relais runs the repository checks. If one fails, it sends the failure back to the implementer.',
        ),
        l(
          '`0` → **0,00 €**   ·   `null` → **Sur demande**   ·   **3/3**',
          '`0` → **$0.00**   ·   `null` → **On request**   ·   **3/3**',
        ),
      ],
      [
        'review',
        'agent',
        'eye',
        l('Relecteur', 'Reviewer'),
        l('Selon le risque', 'By risk'),
        l(
          'Une session indépendante vérifie le diff et les cas limites. Un défaut renvoie le ticket en correction.',
          'A separate session checks the diff and edge cases. A defect sends the ticket back for correction.',
        ),
        l('`a9c280b`  ·  **revue favorable**', '`a9c280b`  ·  **review passed**'),
      ],
      [
        'approve',
        'board',
        'people',
        l('Ton accord', 'Approval'),
        null,
        l(
          'Léa examine les changements et valide ce commit précis dans la conversation.',
          'Lea inspects the changes and approves this exact commit in the conversation.',
        ),
        l('« Oui, j’ai relu et je valide. »  ·  `a9c280b`', '“I reviewed and approve.”  ·  `a9c280b`'),
      ],
      [
        'done',
        'delivery',
        'branch',
        l('Livraison', 'Delivery'),
        null,
        l(
          'Relais intègre le commit sur la branche locale prévue et conserve la preuve sur le ticket.',
          'Relais integrates the commit on the agreed local branch and saves the evidence on the ticket.',
        ),
        l(
          '`relais/boutique/integration`  ·  **main intacte**',
          '`relais/shop/integration`  ·  **main unchanged**',
        ),
        3900,
      ],
    ],
    4,
  );
}
export function film(k) {
  const { l, link } = k;
  return (
    `<span id="demo-question" data-guide-anchor></span>` +
    relay(k) +
    `<div class="after">${link('#questions', l('Recevoir les questions', 'Receive questions'))}${link('#cross-project', l('Voir deux projets travailler ensemble', 'See two projects work together'), 'branch')}</div>` +
    k.section(
      l('Et pour une petite correction ?', 'What about a small fix?'),
      k.p(
        l(
          'Quand le changement est précis et peu risqué, Express peut utiliser directement la correction du chat. Si elle ne suffit pas, un implémenteur prend le même ticket.',
          'For a precise, low-risk change, Express can use the edit from your chat directly. If it falls short, an implementer picks up the same ticket.',
        ),
      ),
    ) +
    reel(
      k,
      'express',
      'Express',
      l('Un fichier · même ticket', 'One file · same ticket'),
      [
        [
          'brief',
          'relais',
          'bolt',
          l('Correction', 'Edit'),
          null,
          l(
            'L’orchestrateur donne la modification exacte.',
            'The orchestrator supplies the exact edit.',
          ),
          l('`prix.cjs`  ·  `prix ?? null`', '`price.cjs`  ·  `price ?? null`'),
        ],
        [
          'checks',
          'checks',
          'check',
          'Tests',
          null,
          l(
            'Relais vérifie le contenu initial et teste le changement.',
            'Relais checks the original content and tests the change.',
          ),
          l('`node --test`  ·  **3/3 réussis**', '`node --test`  ·  **3/3 passed**'),
        ],
        [
          'done',
          'delivery',
          'branch',
          l('Livraison', 'Delivery'),
          null,
          l(
            'Dans cet exemple, Léa valide le diff. La preuve reste attachée au ticket.',
            'In this example, Lea approves the diff. The evidence stays on the ticket.',
          ),
          l('`8c7d67e`  ·  **branche d’intégration**', '`8c7d67e`  ·  **integration branch**'),
        ],
      ],
      3,
      'express',
    )
  );
}
