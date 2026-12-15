import { esc, icon } from './kit.mjs';
import { badge, portrait } from './illustrations.mjs';
import { story } from './story.mjs';

const euros = (text) => text.replaceAll(/(\d+) €/g, '$1 €');
const number = (n) => String(n).padStart(2, '0');

function timing({ title, art, id, relay }, composed) {
  // Leave time after the last result or line of dialogue. A chapter jump
  // goes directly to that complete frame, even when playback is paused.
  const words = (title + ' ' + art.replace(/<[^>]+>/g, ' '))
    .split(/\s+/)
    .filter((w) => /[\p{L}\d]/u.test(w)).length;
  const last = Math.max(
    composed,
    art.includes('data-minutes') ? 7500 : 0,
    ...[...art.matchAll(/data-at="(\d+)"/g)].map((m) => Number(m[1])),
  );
  // Sending the request, raising the question and sending its answer cause
  // a visible receipt in the same scene. Start each transfer before that receipt.
  const sendAt = { request: 10800, issue: 4650, ask: 9900 }[id] ?? last;
  const settled = Math.max(last + 1500, relay ? sendAt + 1300 : 0);
  return { settled, sendAt, ms: Math.max(14000, last + 11000, Math.ceil(words / 3.2) * 1000 + 1000) };
}

function handoff(l, step) {
  if (step.why) return `<div class="takeaway">${icon('arrow')}${euros(esc(l(...step.why)))}</div>`;
  if (!step.relay) return '';
  const { from, payload, to } = step.relay;
  return `<div class="handoff">
   <b>${esc(from)}</b><span class="parcel">
   <i></i><strong>${badge(step.shape)}${euros(esc(payload))}</strong><i></i><span class="pending" aria-hidden="true"></span>
   </span><b>${esc(to)}</b>
  </div>`;
}

export function controls(l, steps) {
  const prev = l('Précédent', 'Previous'),
    next = l('Suivant', 'Next');
  const play = l('Lecture', 'Play'),
    pause = 'Pause';
  const skip = (dir, name, arrow, key) =>
    `<button type="button" class="step-${dir}" data-move="${dir}" aria-keyshortcuts="${key}" aria-label="${name}" data-tip="${name}" data-tip-sub="${key === 'ArrowLeft' ? '←' : '→'}">${icon(arrow, 19)}<span>${name}</span></button>`;
  return `<div class="transport" role="group" aria-label="${l('Commandes de lecture', 'Playback controls')}">
    <div class="chapters" role="group" aria-label="${l('Aller à une étape', 'Jump to a step')}">
      ${steps.map(({ id, title, label, index: chapter }, index) => `<button type="button" class="hub" data-node="${id}" data-tip="${number(chapter ?? index + 1)} · ${esc(label)}" data-tip-sub="${euros(esc(title))}" aria-label="${number(chapter ?? index + 1)} · ${esc(label)} · ${euros(esc(title))}"><span class="chapter-number">${number(chapter ?? index + 1)}</span><span class="chapter-label">${esc(label)}</span></button>`).join('')}
    </div>
    <div class="player">
      ${skip('prev', prev, 'left', 'ArrowLeft')}
      <button type="button" class="toggle" data-move="toggle" aria-keyshortcuts="Space" aria-label="${pause}" data-tip="${pause}" data-tip-sub="${l('Espace', 'Space')}" data-play="${play}" data-pause="${pause}">
        ${icon('pause', 18)}${icon('play', 18)}<span>${pause}</span></button>
      <div class="ruler">
        <time>0:00</time><input type="range" min="0" max="1" value="0" step="0.1" aria-label="${l('Position de lecture', 'Playback position')}"><time>0:00</time>
      </div>
      ${skip('next', next, 'right', 'ArrowRight')}
    </div>
    <span class="announce" role="status" aria-atomic="true"></span>
  </div>`;
}

export function relay(k, kind = 'team') {
  const { l } = k;
  const [prompt, steps] = story(k, kind);
  const path = '~/Code/Studio' + (kind === 'cross' ? '' : l('/boutique', '/shop'));
  const subject = l('Léa, développeuse de la boutique', 'Léa, shop developer');
  const label = {
    team: l('La correction du panier', 'Shipping fix'),
    protected: l('Avec plan et revue', 'Plan and review'),
    express: l('Correction express', 'Express fix'),
    overview: l('Une demande, deux parcours', 'One request, two workflows'),
    cross: l('Deux projets liés', 'Two linked projects'),
    questions: l('Du bureau à la maison', 'From work to home'),
  }[kind];
  const { goal } = steps[0];
  const compose = kind === 'overview' ? ' data-type="350,5900"' : '';
  const anchor = ['express', 'protected'].includes(kind) ? kind : '';
  return `<section class="reel reel-${kind}" data-reel="${kind}" aria-label="${label}" ${anchor ? 'id="' + anchor + '" data-guide-anchor' : ''}>
    <div class="assignment">
      ${portrait}
      <div class="speaker"><b>${subject}</b><span>${icon('folder', 15)}${path}</span></div>
      <div class="prompt">
        ${goal ? `<q class="intention" aria-hidden="true">${euros(esc(goal))}</q>` : ''}
        <q class="message"${compose} data-utterance="request">${euros(esc(prompt))}</q>
      </div>
    </div>
    <ol class="beats">
    ${steps
      .map((step, i) => {
        const { settled, sendAt, ms } = timing(step, i === 0 && compose ? 5900 : 0);
        const mode = step.relay?.mode;
        const who =
          mode === 'person'
            ? 'Léa'
            : mode === 'done'
              ? l('Terminé', 'Done')
              : l('Automatique', 'Automatic');
        return `<li data-beat="${step.id}" data-ms="${ms}" data-settled="${settled}"${mode ? ' data-send-at="' + sendAt + '"' : ''}>
          <div class="beat-head">
            ${mode ? `<span class="actor ${mode}">${icon(mode === 'person' ? 'chat' : mode === 'done' ? 'check' : 'bolt', 15)}${who}</span>` : ''}
            <span class="voice">${euros(esc(step.title))}</span><small aria-hidden="true">${number(i + 1)} / ${number(steps.length)}</small>
          </div>
          <div class="work-scene" aria-hidden="true">${euros(step.art)}</div>
          ${handoff(l, step)}
          <div class="plain">${euros(esc(step.text))}</div>
        </li>`;
      })
      .join('')}
      </ol>
      ${controls(l, steps)}
    </section>`;
}

export function film(k) {
  const { l, link, section, p } = k;
  return (
    `<span id="demo-question" data-guide-anchor></span>` +
    relay(k) +
    `<div class="after">${link('#start', l('Comparer avec claude', 'Compare with claude'), 'layers')}${link('#protected', l('Avec tous les agents', 'With the full team'), 'people')}${link('#express', l('Correction express', 'Express fix'), 'bolt')}</div>` +
    section(
      l('Ce que Léa a fait elle-même', 'What Léa did herself'),
      k.list(
        [
          l('1. Demander', '1. Ask'),
          l(
            'Elle a décrit le tarif. L’orchestrateur a préparé un ticket pour le calcul et les tests.',
            'She described the price rule. The orchestrator made a ticket for the calculation and tests.',
          ),
        ],
        [
          l('2. Décider', '2. Decide'),
          l(
            'Elle a précisé le cas des remises. Sa réponse a relancé le bon agent sans autre commande.',
            'She clarified the coupon rule. Her reply resumed the right agent without another command.',
          ),
        ],
        [
          l('3. Valider', '3. Approve'),
          l(
            'Elle a relu deux fichiers et accepté le commit testé. Son brouillon reste local.',
            'She reviewed two files and approved the tested commit. Her draft is still local.',
          ),
        ],
      ),
      link(
        '#questions',
        l('Voir la question arriver sur un autre poste', 'Watch the question arrive on a second device'),
        'monitor',
      ),
      link('#cross-project', l('Passer d’un projet à l’autre', 'Work across projects'), 'branch'),
    ) +
    section(
      l('Et si le panier est protégé ?', 'What if the cart is protected?'),
      p(
        l(
          'Même problème, autre règle d’équipe. Le panier exige maintenant un plan avant toute modification et une revue après les tests. Léa demande aussi un avis facultatif.',
          'Same problem, different team policy. Cart changes now need a plan before edits and a review after tests. Léa also asks for an optional second opinion.',
        ),
      ),
    ) +
    relay(k, 'protected') +
    section(
      l('Et pour une faute de frappe ?', 'What about a typo?'),
      p(
        l(
          'Pour une correction précise sur un petit fichier, Relais peut appliquer la proposition du chat et lancer les tests sans démarrer d’autre agent. Si elle échoue, l’implémenteur reprend le ticket.',
          'For a precise edit in a small file, Relais can apply the change from chat and run checks without starting another agent. If it fails, the implementer picks up the ticket.',
        ),
      ),
    ) +
    relay(k, 'express') +
    `<div class="after">${link('#savings', l('Voir les mesures et leurs limites', 'See measurements and limits'), 'chart')}</div>`
  );
}
