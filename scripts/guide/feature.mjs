import { controls } from './film.mjs';
import { esc, icon } from './kit.mjs';
import { priceStory } from './price.mjs';
import { overnightStory } from './overnight.mjs';

export const anchors = {
  start: {
    'claude-code': 'launch',
    'price-demo': 'gift',
    'short-path': 'paths',
    'express-ticket': 'patch',
    'same-code': 'same',
    'token-count': 'tokens',
    'measured-cost': 'cost',
    'extra-turn': 'overhead',
  },
  demo: {
    'shipping-request': 'mission',
    'native-tools': 'native',
    'work-plan': 'plan',
    'shipping-rule': 'block',
    'agent-brief': 'brief',
    'question-routes': 'alerts',
    overnight: 'night',
    'remote-reply': 'wake',
    'api-approval': 'api',
    'shared-contract': 'share',
    'joint-check': 'joint',
    'automatic-fix': 'fix',
    outcome: 'receipt',
  },
};

export function markers(section) {
  return Object.entries(anchors[section])
    .map(
      ([id, target]) =>
        `<span class="film-anchor" id="${id}" data-guide-anchor data-feature-target="${target}"></span>`,
    )
    .join('');
}
// The index doubles as a compact account of the overnight job. Use the
// film's timestamps and targets so following a link cannot change the story.
export function itinerary(k) {
  const { l } = k;
  const byBeat = new Map(overnightStory(k).map((s) => [s.id, s]));
  const rows = [
    [
      'shipping-request',
      'chat',
      l(
        'Léa veut le port offert dès 50 € dans l’API et la boutique.',
        'Léa wants free shipping from $50 across the API and shop.',
      ),
    ],
    [
      'work-plan',
      'tickets',
      l(
        'Léa autorise deux tickets. Seul l’agent API démarre.',
        'Léa approves two tickets. Only the API agent starts.',
      ),
    ],
    [
      'question-routes',
      'point',
      l(
        'L’API demande si le port reste offert après la remise de 52 € à 48 €.',
        'The API asks if shipping stays free after a coupon cuts $52 to $48.',
      ),
    ],
    [
      'overnight',
      'moon',
      l(
        '14 h de pause, chat fermé. Aucun appel à Claude.',
        'Chat closed for 14 hours. No calls to Claude.',
      ),
    ],
    [
      'remote-reply',
      'refresh',
      l(
        'Léa répond de chez elle « Après remise ». L’API reprend au bureau.',
        'Léa chooses “After discounts” at home. Work resumes at the office.',
      ),
    ],
    [
      'api-approval',
      'check',
      l(
        'Léa valide le calcul. La boutique peut démarrer.',
        'Léa approves the calculation. The shop can start.',
      ),
    ],
    [
      'shared-contract',
      'people',
      l(
        'La boutique lit la règle de Noé « zéro signifie offert ».',
        'The shop reads Noé’s rule “zero means free”.',
      ),
    ],
    [
      'joint-check',
      'lock',
      l(
        'Chaque projet passe ses tests. Ensemble, ils donnent 55 € au lieu de 50 €.',
        'Both projects pass in isolation. Together they charge $55 instead of $50.',
      ),
    ],
    [
      'automatic-fix',
      'edit',
      l(
        'Le même agent corrige le total. Le test passe.',
        'The same agent fixes the total. The check passes.',
      ),
    ],
    [
      'outcome',
      'branch',
      l(
        'Léa valide le total de 50 €. Chaque projet garde son commit.',
        'Léa approves the $50 total. Each project keeps its own commit.',
      ),
    ],
  ];
  return `<nav class="film-index" aria-label="${l('Revoir une scène', 'Replay a scene')}">${rows
    .map(([link, glyph, label]) => {
      const { id, stamp } = byBeat.get(anchors.demo[link]);
      return `<a href="#${link}" data-chapter="${id}"><span>${id === 'night' ? l('Nuit', 'Night') : stamp}</span><i>${icon(glyph, 16)}</i><span>${esc(label).replaceAll(/(\d+) €/g, '$1 €')}</span>${icon('play', 15)}</a>`;
    })
    .join('')}</nav>`;
}

// The forward button names the destination, not an action on behalf of Léa.
// None of the simulated approvals in the illustrations are controls.
const transitions = {
  gift: ['Comparer les méthodes', 'Compare approaches'],
  paths: ['Comparer les appels', 'Compare model calls'],
  patch: ['Suivre le ticket', 'Follow the ticket'],
  same: ['Vérifier le résultat', 'Check the result'],
  tokens: ['Compter les tokens', 'Count the tokens'],
  cost: ['Comparer les coûts', 'Compare costs'],
  overhead: ['Voir le contre-exemple', 'See the counterexample'],
  mission: ['Suivre deux projets', 'Follow two projects'],
  native: ['Voir le rôle de Relais', 'See what Relais adds'],
  plan: ['Voir les deux tickets', 'See both tickets'],
  brief: ['Ouvrir le ticket API', 'Open the API ticket'],
  block: ['Voir le cas ambigu', 'See the edge case'],
  alerts: ['Suivre l’alerte', 'Follow the alert'],
  night: ['Avancer de 14 h', 'Skip ahead 14 h'],
  wake: ['Suivre la réponse', 'Follow the reply'],
  api: ['Voir les tests API', 'See the API tests'],
  share: ['Passer à la boutique', 'Follow the shop'],
  joint: ['Voir le test commun', 'See the joint test'],
  fix: ['Voir le correctif', 'See the fix'],
  receipt: ['Voir le bilan', 'See the outcome'],
};

export function feature(k) {
  const { l } = k;
  const acts = [
    [l('Un petit correctif', 'A small fix'), 'chart', priceStory(k)],
    [l('Une nuit, deux projets', 'Overnight, two projects'), 'moon', overnightStory(k)],
  ];
  const all = acts.flatMap(([, , steps], act) =>
    steps.map((s, i) => ({
      ...s,
      act,
      index: i + 1,
      forward: s.id === 'launch' ? '' : l(...transitions[s.id]),
    })),
  );
  const picker = `<div class="f-switch" data-rail="film" role="group" aria-label="${l('Choisir un exemple', 'Choose an example')}">
    ${acts.map(([label, shape, steps], i) => `<button data-part="${i}" aria-pressed="${i === 0}" data-tip="${label}" data-tip-sub="${steps[0].title}">${icon(shape, 17)}<span>${label}</span></button>`).join('')}</div>`;
  const timeline = all
    .map(({ act, id, label, index, title, stamp, description, fact, caption, art, ledger }) => {
      const ends = [...art.matchAll(/data-(?:type|tween|at)="([\d,]+)"/g)].map(([, s]) =>
        Number(s.split(',').at(-1)),
      );
      const last = Math.max(...ends, ledger?.at(-1)[0] ?? 0);
      const ms = Math.ceil((last + 650) / 100) * 100;
      const purpose =
        id === 'launch'
          ? l('Dans ton projet', 'In your project')
          : id === 'patch'
            ? l('Exemple', 'Example')
            : act === 0
              ? l('Mesure', 'Measured')
              : l('Scénario', 'Scenario');
      const status = ledger
        ? `<div class="f-ledger">${[1, 2]
            .map((i) => {
              const changes = ledger
                .filter((r, j) => !j || r[i] !== ledger[j - 1][i])
                .map((r) => [r[0], r[i]]);
              return `<div><b>${i === 2 ? l('Boutique', 'Shop') : 'API'} · ${30 + i}</b><span data-status="${esc(JSON.stringify(changes))}">${esc(changes[0][1])}</span></div>`;
            })
            .join('')}</div>`
        : '';
      return `<li class="f-scene" data-act="${act}" data-beat="${id}" data-ms="${ms}">
    <div class="f-heading">
      <span class="f-scene-meta"><span>${purpose} · ${esc(stamp)}</span><b>${index} / ${acts[act][2].length} · ${esc(label)}</b></span>
      <strong class="voice">${esc(title)}</strong>
    </div>
    <div class="f-stage" aria-hidden="true">${status}<div class="f-visual">${art}</div></div>
    <div class="f-description">${esc(description)}</div>
    <div class="f-caption"><span class="f-comment"><b>${esc(fact)}</b> ${esc(caption).replace('claude-relais', '<code>claude-relais</code>')}</span></div>
    </li>`;
    })
    .join('');
  return `<section class="feature" data-reel="feature" aria-label="${l('Claude Relais en deux exemples', 'Two worked Claude Relais examples')}">
    ${picker}
    <ol class="f-scenes">${timeline}</ol>
    ${controls(l, all)}
  </section>`.replaceAll(/(\d+) ([€$])/g, '$1 $2');
}
