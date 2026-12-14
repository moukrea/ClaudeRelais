import type { Dashboard, Detail, List, Ticket } from '../core/types.js';
import { icon as i } from './icons.js';
import { tr, messages as msg, proofName, reasonName, routeName, num, qty, date, money } from './i18n.js';
import {
  badge,
  button,
  copyCommand,
  owner,
  pending,
  projectTag,
  safe,
  select,
  timestamp,
  val,
} from './ui.js';

const states = () =>
  [
    ['', tr('Tous', 'All')],
    ['open', tr('Ouverts', 'Open')],
    ['working,review,landing', tr('En cours', 'In progress')],
    ['waiting,paused,approval', tr('En attente', 'Waiting')],
    ['delivered', tr('Livrés', 'Delivered')],
    ['retired', tr('Retirés', 'Retired')],
  ] as [string, string][];
export function filters(open: boolean) {
  const count = ['route', 'risk', 'order'].filter(val).length;
  const period = Number(val('days'));
  return `<div class="tools">
    <div class="states pills" role="group" aria-label="${tr('États', 'States')}">
     ${states()
       .map(
         ([v, label]) =>
           `<button data-state="${v}" aria-pressed="${v === val('state')}">${label}<span class="n">–</span></button>`,
       )
       .join('')}
    </div>
    <div class="search-group"><label class="search">${i('search')}
      <input id="search" type="search" maxlength="299" aria-label="${tr('Rechercher', 'Search')}" placeholder="${tr('Rechercher un ticket…', 'Search tickets…')}" value="${safe(val('q'))}"><kbd>/</kbd>
    </label><button class="secondary" data-action="filters" aria-expanded="${open}" aria-controls="filters">${i('filter', 16)} ${tr('Filtres', 'Filters')}${count ? `<span class="n hot">${count}</span>` : ''}</button></div>
  </div>
  <div id="filters" ${open ? '' : 'hidden'}>
    ${select('route', tr('Parcours', 'Route'), [
      ['', tr('Tous les parcours', 'All routes')],
      ['express', 'Express'],
      ['delegated', routeName('delegated')],
    ])}
    ${select('risk', tr('Risque', 'Risk'), [
      ['', tr('Tous les risques', 'All risks')],
      ['low', tr('Risque bas', 'Low risk')],
      ['high', tr('Risque haut', 'High risk')],
    ])}
    ${select(
      'order',
      tr('Trier', 'Sort'),
      [
        ['', tr('Plus récents', 'Most recent')],
        ['priority', tr('Priorité', 'Priority')],
      ],
      'sort',
    )}
    <button class="textlink" data-action="clear">${tr('Effacer les filtres', 'Clear filters')}</button>
  </div>
  ${period > 0 ? `<button class="textlink period" data-action="period">${tr('Créés depuis ' + period + ' jours', 'Created in the last ' + period + ' days')} · ${tr('Effacer', 'Clear')} ${i('close', 13)}</button>` : ''}
  <section id="rows" aria-label="Tickets" aria-busy="true">${pending()}</section>`;
}
function row(t: Ticket, m: Dashboard) {
  const project = m.projects.find((p) => p.id === t.project);
  return `<button class="row" data-ticket="${safe(t.id)}">
    <span class="ticketCol"><strong>${safe(t.title)}</strong>
      <span class="meta"><span class="mono">${safe(t.id)}</span>${t.route === 'express' ? `<span class="express">${i('bolt', 12)} Express</span>` : ''}</span>
    </span>
    <span class="projectCol">${projectTag(project)}</span>
    <span class="stateCol">${badge(t)}</span>
    <span class="ownerCol ${t.assignee === '*' && !t.claim ? 'muted' : ''}">${owner(t)}${t.claim ? `<small>${safe(t.claim.label)}</small>` : ''}</span>
    ${timestamp(t.updated)}${i('right', 15)}
  </button>`;
}
export function rows(data: List, m: Dashboard) {
  const all = Object.values(data.counts).reduce((a, b) => a + b, 0);
  document.querySelectorAll<HTMLButtonElement>('[data-state]').forEach((el) => {
    const state = el.dataset.state;
    const count = state ? state.split(',').reduce((a, k) => a + (data.counts[k] ?? 0), 0) : all;
    const counter = el.querySelector('span')!;
    counter.textContent = num(count);
    counter.classList.toggle('large', count >= 100);
  });
  const result = tr('sur', 'of') + ' ' + qty(data.total, 'ticket');
  if (!data.tickets.length) {
    const filtered = ['q', 'route', 'state', 'risk', 'days', 'offset'].some(val);
    const inbox = val('inbox') === '1';
    return `<div class="empty"><span class="tile-icon">${i(inbox ? 'inbox' : 'tickets', 24)}</span>
      <h2>${filtered ? tr('Aucun résultat', 'No results') : inbox ? tr('Aucune réponse attendue', 'You’re all caught up') : tr('Aucun ticket à afficher', 'No tickets yet')}</h2>
      <p>${
        filtered
          ? tr(
              'Essayez un autre projet ou modifiez vos filtres.',
              'Try another project or adjust your filters.',
            )
          : inbox
            ? tr(
                'Les prochaines questions et demandes de validation apparaîtront ici.',
                'Questions and approval requests will appear here.',
              )
            : tr(
                'Les tickets créés depuis le terminal apparaîtront ici.',
                'Tickets created in the terminal will appear here.',
              )
      }</p>
      ${
        filtered
          ? `<button class="secondary" data-action="clear">${tr('Effacer les filtres', 'Clear filters')}</button>`
          : inbox || val('project')
            ? `<button class="secondary" data-action="all">${tr('Tous les tickets', 'All tickets')}</button>`
            : ''
      }
    </div>`;
  }
  return `<div class="panel table"><div class="row th" aria-hidden="true"><span>Ticket</span><span>${tr('Projet', 'Project')}</span>
    <span>${tr('État', 'Status')}</span><span>${tr('Attribué à', 'Assignee')}</span><span>${tr('Activité', 'Updated')}</span></div>
   ${data.tickets.map((t) => row(t, m)).join('')}</div>
   ${
     data.total > data.tickets.length
       ? `<div class="pages"><span>${num(data.offset + 1)}–${num(data.offset + data.tickets.length)} ${result}</span>
    <div>${button(tr('Page précédente', 'Previous page'), 'left', 'prev')}${button(tr('Page suivante', 'Next page'), 'right', 'next')}</div></div>`
       : ''
   }`;
}
const events: Record<string, [string, string]> = {
  migrate: ['Historique importé', 'History imported'],
  create: ['Création', 'Created'],
  launch: ['Lancement', 'Launched'],
  claim: ['Prise', 'Claimed'],
  edit: ['Modification', 'Edited'],
  resume: ['Reprise', 'Resumed'],
  retire: ['Retrait', 'Retired'],
  stop: ['Arrêt', 'Stopped'],
  plan: ['Plan', 'Plan'],
  ask: ['Question', 'Question'],
  answer: ['Réponse', 'Answer'],
  review: ['Relecture', 'Review'],
  submit: ['Preuve', 'Evidence'],
  approve: ['Accord', 'Approved'],
  correct: ['Correction', 'Correction'],
  incident: ['Incident', 'Incident'],
  usage: ['Consommation', 'Usage'],
  published: ['Publication', 'Published'],
  merged: ['Fusion', 'Merged'],
  land: ['Livraison', 'Delivered'],
  release: ['Prise rendue', 'Released'],
  reopen: ['Réouverture', 'Reopened'],
  note: ['Note', 'Note'],
};
function section(title: string, html: string) {
  return `<section class="block"><h3>${title}</h3>${html}</section>`;
}
function paragraph(text: string) {
  return `<p>${safe(text)}</p>`;
}
function fact(name: string, v: string) {
  return `<dt>${name}</dt><dd>${v}</dd>`;
}
function link(id: string) {
  return `<button class="textlink" data-ticket="${safe(id)}">${safe(id)}</button>`;
}
export function ticketHeader(id: string) {
  return `<header class="dialogbar">${i('tickets', 19)}<span class="mono">${safe(id)}</span>${button(tr('Copier le lien', 'Copy link'), 'link', 'copy')}${button(msg.close(), 'close', 'close')}</header><div role="status" class="toast" hidden></div>`;
}
function proof(t: Ticket) {
  const e = t.evidence;
  if (!e) return '';
  return section(
    tr('Vérification', 'Verification'),
    paragraph(e.summary) +
      `<code>${safe(e.sha)}</code>` +
      paragraph(e.gates.join(' · ')) +
      (e.review ? paragraph(tr('Relecture', 'Review') + ' · ' + e.review) : '') +
      (e.approval ? paragraph(tr('Validation', 'Approval') + ' · ' + e.approval) : '') +
      (e.assumptions.length
        ? paragraph(tr('Hypothèses', 'Assumptions') + ' · ' + e.assumptions.join('\n'))
        : '') +
      (t.delivery ? paragraph(tr('Livraison', 'Delivery') + ' · ' + t.delivery) : '') +
      `<details><summary>${tr('Fichiers modifiés', 'Changed files')} (${e.files.length})</summary>${paragraph(e.files.join('\n'))}</details>`,
  );
}
function consumption(t: Ticket) {
  const u = t.usage;
  if (!u.requests && !u.usd && !t.calls?.partial) return '';
  return section(
    tr('Consommation mesurée', 'Measured usage'),
    `<dl>
    ${t.calls?.patch ? fact(tr('Correction directe', 'Direct patch'), t.calls.worker ? tr('Reprise avec outils', 'Retried with tools') : tr('Tentée', 'Attempted')) : ''}
    ${fact(tr('Requêtes', 'Requests'), num(u.requests))}
    ${fact(tr('Entrée et sortie', 'Input and output'), num(u.input) + ' / ' + num(u.output))}
    ${fact(tr('Cache relu', 'Cache reads'), num(u.read))}
    ${fact(tr('Cache écrit', 'Cache writes'), num(u.write5 + u.write60))}
    ${fact(tr('Pic de contexte', 'Peak context'), u.peak ? num(u.peak) : '—')}
    ${fact(tr('Équivalent API', 'API equivalent'), money(u.usd))}</dl>
    ${t.calls?.partial ? paragraph(tr('Le coût d’au moins une session reste à confirmer.', 'At least one session has no confirmed cost.')) : ''}`,
  );
}

export function detail(d: Detail, m: Dashboard) {
  const t = d.ticket;
  const project = m.projects.find((p) => p.id === t.project);
  const links = t.depends.map(link).join(' ');
  return `<div class="inside">
    <div class="tags">${badge(t)}<span class="projectCol">${projectTag(project)}</span></div>
    <h2 id="ticketTitle">${safe(t.title)}</h2>
    ${
      t.stale
        ? `<section class="callout"><h3>${tr('Poste sans signal', 'No signal from device')}</h3>
      <p>${tr('La prise reste réservée jusqu’à vérification. Dernier signal le ', 'The ticket stays reserved until checked. Last seen ')}${date(t.lastSeen!)}.</p></section>`
        : ''
    }
    ${
      t.point
        ? `<section class="callout"><h3>${i('point')}${reasonName(t.point.kind)}</h3>${paragraph(t.point.text)}
       ${t.point.recommendation ? paragraph(t.point.recommendation) : ''}
       ${t.point.choices.length ? `<ol>${t.point.choices.map((c) => `<li>${safe(c)}</li>`).join('')}</ol>` : ''}
       ${
         m.source === 'demo'
           ? `<small>${tr('Ticket fictif. Sur un vrai projet, vous répondez depuis le terminal.', 'Sample ticket. On a real project, reply in the terminal.')}</small>`
           : `<small>${tr('Consultez les options dans le terminal du projet.', 'Check your options in the project terminal.')}</small>
          ${copyCommand('claude-relais show ' + t.id)}`
       }</section>`
        : ''
    }
    <dl>${fact(tr('Attribué à', 'Assignee'), owner(t) + (t.claim ? ' · ' + safe(t.claim.label) : ''))}
    ${fact(tr('Sujet', 'Topic'), safe(t.topic) || '—')}
    ${t.bundle ? fact(tr('Chantier', 'Bundle'), link(t.bundle) + tr(' · étape ', ' · step ') + t.step + '/' + t.steps) : ''}
    ${fact(tr('Parcours', 'Route'), routeName(t.route))}
    ${fact(tr('Risque', 'Risk'), t.risk === 'high' ? tr('Haut', 'High') : tr('Bas', 'Low'))}
    ${fact(tr('Priorité', 'Priority'), 'P' + t.priority)}
    ${fact(tr('Preuve', 'Evidence'), proofName(t.proof))}
    ${fact(tr('Ouverture', 'Opened'), date(t.created) + ' · ' + safe(t.author))}
    ${t.external ? fact(tr('Référence', 'Reference'), safe(t.external)) : ''}
    ${
      t.depends.length || t.hidden
        ? fact(
            tr('Dépendances', 'Dependencies'),
            links +
              (t.hidden ? ' ' + t.hidden + tr(' hors périmètre', ' outside your scope') : '') +
              ' · ' +
              t.blocked +
              tr(' à livrer', ' pending'),
          )
        : ''
    }
    ${t.link && /^https:\/\//.test(t.link) ? fact(tr('Forge', 'Repository'), `<a href="${safe(t.link)}" target="_blank" rel="noopener noreferrer">${tr('Ouvrir la demande de fusion', 'Open merge request')}</a>`) : ''}</dl>
    ${section(tr('Critères', 'Acceptance criteria'), paragraph(t.criteria))}
    ${t.design ? section(tr('Conception', 'Design'), paragraph(t.design)) : ''}
    ${t.scope.length ? section(tr('Périmètre', 'Scope'), t.scope.map((f) => `<code>${safe(f)}</code>`).join(' ')) : ''}
    ${t.plan ? section('Plan', paragraph(t.plan)) : ''}
    ${
      t.findings?.length
        ? section(
            tr('Découvertes hors périmètre', 'Findings outside scope'),
            t.findings
              .map((item, k) => {
                const follow = d.followups?.[k + 1];
                return (
                  paragraph(k + 1 + ' · ' + item) +
                  (follow ? tr('Suivi dans ', 'Tracked in ') + link(follow) : '')
                );
              })
              .join(''),
          )
        : ''
    }
    ${proof(t)}${consumption(t)}
    ${section(
      tr('Activité', 'Activity'),
      `<ul class="timeline">${d.events
        .filter((ev) => ev.action !== 'usage')
        .map((ev) => {
          const labels = events[ev.action];
          return `<li><strong>${labels ? tr(...labels) : safe(ev.action)}</strong><small>${safe(ev.actor)} · ${safe(ev.device)} · ${date(ev.at)}</small>
        ${paragraph(ev.action === 'migrate' ? tr('Copie du magasin local', 'Copied from local storage') : ev.detail)}</li>`;
        })
        .join('')}</ul>`,
    )}
  </div>`;
}
