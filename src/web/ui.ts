import { icon as i } from './icons.js';
import { tr, messages, stateName, date, ago } from './i18n.js';
import { intermediate, type Project, type Ticket } from '../core/types.js';

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
export const safe = (value: unknown) =>
  String(value ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export const val = (key: string) => new URLSearchParams(location.search).get(key) ?? '';
export const brand =
  '<div class="brand"><span class="mark"><span></span></span><span>Claude Relais</span></div>';
export const legal = () =>
  `<footer>${tr(
    'Claude Relais est un outil indépendant, sans affiliation, soutien ni parrainage d’Anthropic. Claude et Claude Code sont des marques d’Anthropic.',
    'Claude Relais is an independent tool, unaffiliated with Anthropic and neither endorsed nor sponsored by it. Claude and Claude Code are trademarks of Anthropic.',
  )}</footer>`;
export type Glyph = Parameters<typeof i>[0];
export function button(label: string, icon: Glyph, action: string, extra = '') {
  return `<button type="button" class="icon ${extra}" data-tip="${safe(label)}" aria-label="${safe(label)}" data-action="${action}">${i(icon, 18)}</button>`;
}
export function select(
  key: string,
  label: string,
  items: [string, string][],
  glyph?: Glyph,
  selected = val(key),
) {
  return `<span data-picker class="select ${selected && selected !== '0' ? 'set' : ''}">${glyph ? i(glyph, 16) : ''}
    <select id="${key}" data-filter="${key}" aria-label="${safe(label)}">${items.map(([k, v]) => `<option value="${safe(k)}" ${k === selected ? 'selected' : ''}>${safe(v)}</option>`).join('')}</select>${i('down', 15)}</span>`;
}
export function projectIcon(p?: Project) {
  const k = [...(p?.id ?? '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 65521, 1) % 8;
  return `<span aria-hidden="true" class="project-badge hue${k}">${safe(Array.from(p?.name ?? '')[0]?.toUpperCase() ?? '·')}</span>`;
}
export function projectTag(p?: Project) {
  return `${projectIcon(p)}<span class="ellipsis">${safe(p?.name ?? tr('Projet', 'Project'))}</span>`;
}
export function badge(t: Ticket) {
  const state =
    t.point?.kind === 'request'
      ? 'waiting'
      : t.stale
        ? 'paused'
        : t.state === 'open' && t.blocked
          ? 'blocked'
          : t.ready
            ? 'ready'
            : t.state;
  const label =
    t.point?.kind === 'request'
      ? tr('Demande', 'Request')
      : t.state === 'paused' && !t.point && t.lastAnswer
        ? tr('Répondu', 'Answered')
        : t.needsAccess
          ? tr('Accès requis', 'Needs access')
          : t.stale
            ? tr('Sans signal', 'No signal')
            : state === 'blocked'
              ? tr('Bloqué', 'Blocked')
              : state === 'ready'
                ? tr('Prêt', 'Ready')
                : state === 'delivered' && intermediate(t)
                  ? tr('Assemblé', 'Assembled')
                  : stateName(t.state);
  return `<span class="status ${safe(state)}">${state === 'delivered' ? i('check', 13) : '<b></b>'}${safe(label)}</span>`;
}
export function owner(t: Ticket) {
  return safe(t.claim?.account ?? (t.assignee === '*' ? tr('Non attribué', 'Unassigned') : t.assignee));
}
export function timestamp(n: number) {
  return `<time data-tip="${date(n)}" datetime="${new Date(n).toISOString()}">${ago(n)}</time>`;
}
export function copyCommand(command: string) {
  return `<div class="command"><code>${safe(command)}</code>${button(tr('Copier la commande', 'Copy command'), 'copy', 'copyCommand')}</div>`;
}
export function copyMessage(message: string) {
  return `<div class="command chatline"><span>${safe(message)}</span>${button(tr('Copier le message', 'Copy message'), 'copy', 'copyMessage')}</div>`;
}
export function noProjects(admin: boolean) {
  return `<section class="empty"><span class="tile-icon">${i('layers', 24)}</span><h2>${tr('Aucun projet accessible', 'No projects yet')}</h2>
  ${
    admin
      ? `<p>${tr('Ouvrez un terminal dans un dépôt de confiance ou le dossier parent de vos projets.', 'Open a terminal in a trusted repository or the parent folder of your projects.')}</p>
        ${copyCommand('claude-relais')}
        <p>${tr('Dans la conversation, demandez la configuration. Vérifiez la proposition avant de confirmer, puis actualisez cette page.', 'Ask for setup in the conversation. Review the proposal before confirming, then refresh this page.')}</p>
        ${copyMessage(tr('Propose une configuration pour ce dossier avec les projets et leurs contrôles.', 'Suggest a setup for this folder with the projects and their checks.'))}`
      : `<p>${tr('Demandez à un responsable de vous accorder la lecture d’un projet, puis actualisez cette page.', 'Ask a project manager for read access, then refresh this page.')}</p>`
  }
  </section>`;
}
export const pending = () => `<div class="pending" role="status">${messages.loading()}</div>`;
