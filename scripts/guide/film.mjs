import { esc, icon } from './kit.mjs';
import { badge, portrait } from './illustrations.mjs';
import { story } from './story.mjs';

const euros = (text) => text.replaceAll(/(\d+) €/g, '$1 €');
const number = (n) => String(n).padStart(2, '0');

function duration({ title, art }) {
  // Read both panes at a comfortable pace. The last visible change must
  // have a full reading hold, even when the previous lines took longer.
  const words = (title + ' ' + art.replace(/<[^>]+>/g, ' '))
    .split(/\s+/)
    .filter((w) => /[\p{L}\d]/u.test(w)).length;
  const last = Math.max(
    art.includes('data-minutes') ? 7500 : 0,
    ...[...art.matchAll(/data-at="(\d+)"/g)].map((m) => Number(m[1])),
  );
  return Math.max(14000, last + 12500, Math.ceil(words / 2.8) * 1000 + 2000);
}

export function relay(k, kind = 'team') {
  const { l } = k;
  const [prompt, steps] = story(k, kind);
  const path = '~/Code/Studio' + (kind === 'cross' ? '' : l('/boutique', '/shop'));
  const subject = l('Léa, développeuse de la boutique', 'Léa, shop developer');
  const label = l('Exemple animé', 'Animated example');
  const { goal } = steps[0];
  const compose = kind === 'overview' ? ' data-type="350,5900"' : '';
  const cast =
    kind === 'team'
      ? {
          request: 'Léa',
          lead: l('Orchestrateur', 'Orchestrator'),
          plan: l('Planificateur', 'Planner'),
          consult: l('Consultant', 'Consultant'),
          ask: 'Léa',
          resume: l('Implémenteur', 'Implementer'),
          checks: l('Poste', 'Device'),
          review: l('Relecteur', 'Reviewer'),
          approve: 'Léa',
          done: 'Git',
        }
      : {};
  return `<section class="reel reel-${kind}" data-reel="${kind}" aria-label="${label}" ${kind === 'express' ? 'id="express" data-guide-anchor' : ''}>
    <div class="assignment">
      ${portrait}
      <div class="speaker"><b>${subject}</b><span>${icon('folder', 15)}${path}</span></div>
      <div class="prompt">
        ${goal ? `<q class="intention" aria-hidden="true">${euros(esc(goal))}</q>` : ''}
        <q class="message"${compose} data-utterance="request">${euros(esc(prompt))}</q>
      </div>
    </div>
    <div class="storyboard">
      <ol class="beats">
        ${steps
          .map(
            (beat, i) => `<li data-beat="${beat.id}" data-ms="${duration(beat)}">
          <div class="beat-head"><span class="voice">${euros(esc(beat.title))}</span><small aria-hidden="true">${number(i + 1)} / ${number(steps.length)}</small></div>
          <div class="work-scene" aria-hidden="true">${euros(beat.art)}</div>
          <div class="plain">${euros(esc(beat.text))}</div>
        </li>`,
          )
          .join('')}
      </ol>
      <div class="atlas" aria-hidden="true">
        <div class="route-thread"><div></div><i></i></div>
        ${steps.map(({ id, shape, label }) => `<div class="hub" data-node="${id}"><span class="model">${badge(shape)}<i>${icon('check', 14)}</i></span><span class="who">${esc(label)}${cast[id] ? `<small>${esc(cast[id])}</small>` : ''}</span></div>`).join('')}
      </div>
    </div>
    <div class="playline" aria-hidden="true"></div>
  </section>`;
}

export function film(k) {
  const { l, link, section, p } = k;
  return (
    `<span id="demo-question" data-guide-anchor></span>` +
    relay(k) +
    `<div class="after">${link('#questions', l('Suivre une question', 'Follow a question'))}${link('#cross-project', l('Voir deux projets travailler ensemble', 'See two projects work together'), 'branch')}</div>` +
    section(
      l('Faut-il quatre agents à chaque fois ?', 'Do I need four agents every time?'),
      p(
        l(
          'Ici, l’équipe de Léa impose un plan et une revue pour le panier. Léa ajoute un second avis. Un changement ordinaire peut aller directement à l’implémenteur.',
          'Léa’s team requires a plan and a review for cart changes. She also asks for a second opinion. Routine changes can go straight to the implementer.',
        ),
      ),
      k.list(
        [
          l('Au départ', 'At handoff'),
          l(
            'Chaque agent reçoit le ticket et les extraits utiles. Tu peux rejoindre sa session Claude Code dans Jaunt ou tmux.',
            'Agents get the ticket and relevant excerpts. You can join each Claude Code session in Jaunt or tmux.',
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
