import { approver, decisionText, eventText, heldFiles, stageName } from '../core/types.js';
import { language } from './i18n.js';
import type { Dashboard, Detail, List, Media, Ticket } from '../core/types.js';
import { icon as i } from './icons.js';
import { tr, messages as msg, proofName, reasonName, routeName, num, qty, date, money } from './i18n.js';
import {
  badge,
  button,
  copyCommand,
  copyMessage,
  owner,
  pending,
  projectTag,
  safe,
  select,
  timestamp,
  val,
} from './ui.js';

const touched = (files: string[]) => files.reduce((n, file) => n + heldFiles(file), 0);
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
  const grouping = val('topic') || val('workspacePlan');
  const count = ['route', 'risk', 'order'].filter(val).length;
  const period = Number(val('days'));
  return `<div class="tools">
    <div class="states pills" data-rail="states" role="group" aria-label="${tr('États', 'States')}">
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
  ${grouping ? `<button class="textlink period" data-action="unlink">${tr('Effacer', 'Clear')} · ${safe(grouping)} ${i('close', 14)}</button>` : ''}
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
      <span class="meta"><span class="mono">${safe(t.id)}</span>${t.workspacePlan ? `<span class="express">${i('layers', 12)} ${t.workspacePlan.position}/${t.workspacePlan.size}</span>` : t.route === 'express' ? `<span class="express">${i('bolt', 12)} Express</span>` : ''}</span>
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
    const filtered = ['q', 'route', 'state', 'risk', 'days', 'offset', 'topic', 'workspacePlan'].some(
      val,
    );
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
  const contents =
    val('inbox') === '1' && !val('topic')
      ? Array.from(
          Map.groupBy(data.tickets, (t) => t.topic),
          ([topic, items]) =>
            `<button type="button" class="topic-group" data-topic="${safe(topic)}" data-tip="${tr('Filtrer ce sujet', 'Filter by topic')}">${i('layers', 15)} <strong>${safe(topic === 'General' ? tr('Général', 'General') : topic)}</strong><span>${num(items.length)}</span>${i('right', 13)}</button>` +
            items.map((t) => row(t, m)).join(''),
        ).join('')
      : data.tickets.map((t) => row(t, m)).join('');
  return `<div class="panel table"><div class="row th" aria-hidden="true"><span>Ticket</span><span>${tr('Projet', 'Project')}</span>
    <span>${tr('État', 'Status')}</span><span>${tr('Attribué à', 'Assignee')}</span><span>${tr('Activité', 'Updated')}</span></div>
   ${contents}</div>
   ${
     data.total > data.tickets.length
       ? `<div class="pages"><span>${num(data.offset + 1)}–${num(data.offset + data.tickets.length)} ${result}</span>
    <div>${button(tr('Page précédente', 'Previous page'), 'left', 'prev')}${button(tr('Page suivante', 'Next page'), 'right', 'next')}</div></div>`
       : ''
   }`;
}
function section(title: string, html: string) {
  return `<section class="block"><h3>${title}</h3>${html}</section>`;
}
function paragraph(text: string) {
  return `<p>${safe(text)}</p>`;
}
/** The images and the sound a question shows, read from the service itself. */
const shown = (t: Ticket) =>
  gallery(t.point?.media ?? [], (n) => `/api/tickets/${t.id}/media/${n}?rev=${t.rev}`);
function gallery(media: Media[], at: (n: number) => string) {
  const parts = media.map((m) => {
    const url = at(m.n);
    return m.type.startsWith('image/')
      ? `<a href="${url}" target="_blank" rel="noopener"><img loading="lazy" src="${url}" alt="${safe(m.name)}"></a>`
      : `<audio controls preload="metadata" src="${url}" aria-label="${safe(m.name)}"></audio>`;
  });
  return parts.length ? `<div class="media">${parts.join('')}</div>` : '';
}
function fact(name: string, v: string) {
  return `<dt>${name}</dt><dd>${v}</dd>`;
}
function link(id: string) {
  return `<button class="textlink" data-ticket="${safe(id)}">${safe(id)}</button>`;
}
/** What an open ticket waits for, beside its dependencies and its date. */
function turn(t: Ticket) {
  if (!t.started) return tr('Pas encore demandé', 'Not asked for yet');
  if (t.overlap)
    return (
      tr('Après ', 'After ') +
      link(t.overlap) +
      tr(', qui change les mêmes fichiers', ', which changes the same files')
    );
  if (t.assignee === '*') return tr('Demandé, pour qui le prendra', 'Asked for, for whoever takes it');
  return tr('Demandé', 'Asked for');
}
export function ticketHeader(id: string) {
  return `<header class="dialogbar">${i('tickets', 19)}<span class="mono">${safe(id)}</span>${button(tr('Copier le lien', 'Copy link'), 'link', 'copy')}${button(msg.close(), 'close', 'close')}</header><div role="status" class="toast" hidden></div>`;
}
/** What the signed-in person can settle here. The service checks again. */
function decision(t: Ticket, m: Dashboard) {
  const p = t.point;
  const role = m.projects.find((x) => x.id === t.project)?.role;
  const halted = t.state === 'paused' && !t.blocked;
  if (!(p || halted) || m.readOnly || m.source === 'demo' || !role || role === 'reader') return '';
  const me = m.actor.account;
  const holder = t.claim?.account === me;
  const owns = role === 'manager' || t.author === me || holder;
  // Taken from the list everyone shares, it is worked on for its author.
  const theirs = holder || (!!t.offered && owns);
  // What a person does by hand goes on when they say so.
  const allowed = halted
    ? t.assignee === me || ((theirs || role === 'manager') && !t.claim?.manual)
    : p?.audience === 'manager'
      ? role === 'manager'
      : p?.audience === 'holder'
        ? theirs
        : owns;
  const kind = halted ? 'halted' : p!.kind;
  if (!allowed || !['question', 'plan', 'delivery', 'halted'].includes(kind)) return '';
  const send = (label: string, action: string, style = 'primary') =>
    `<button type="button" class="${style}" data-decide="${action}">${label}</button>`;
  const text = (label: string) =>
    `<textarea maxlength="12000" rows="3" autocomplete="off" aria-label="${label}" placeholder="${label}…"></textarea>`;
  // Filled by the page: what is chosen here outlives a live update.
  const join = `<div class="joins"><label class="join">${i('clip', 15)}<span>${tr('Joindre une image ou un son', 'Attach an image or a sound')}</span><input type="file" multiple accept="image/*,audio/*"></label><ul></ul></div>`;
  const where = t.claim?.label ? safe(t.claim.label) : tr('le poste de travail', 'the working device');
  let body = '';
  if (halted) {
    const asked = (p?.until ?? 0) > Date.now();
    // Answered or sent back, it goes on by itself. Still there a minute later,
    // it did not.
    if (!asked && t.resumeRequested && Date.now() - t.updated < 60_000) return '';
    const turn = `${where}${tr(', si les tickets de ce projet y démarrent seuls.', ', if the tickets of this project start by themselves there.')}`;
    body = asked
      ? `<small>${tr('Reprise demandée. Le travail reprend à son tour sur ', 'Resumption requested. Work goes on in its turn on ')}${turn}</small>`
      : `<div class="sends">${send(tr('Reprendre', 'Go on'), 'launch')}</div>
      <small>${tr('Le travail reprend à son tour sur ', 'Work goes on in its turn on ')}${turn}</small>`;
  } else if (kind === 'question') {
    const labels = decisionText(p!, language()).choices;
    body =
      (labels.length
        ? `<div class="options" role="radiogroup" aria-label="${tr('Réponses proposées', 'Suggested answers')}">${labels
            .map(
              (c, k) =>
                `<label><input type="radio" name="choice" value="${k}"><span>${safe(c)}</span></label>`,
            )
            .join('')}</div>`
        : '') +
      text(
        labels.length
          ? tr('Ou écris ta réponse', 'Or write your answer')
          : tr('Ta réponse', 'Your answer'),
      ) +
      join +
      `<div class="sends">${send(tr('Répondre', 'Answer'), 'answer')}</div>
      <small>${tr('Le travail reprend sur ', 'Work resumes on ')}${where}${tr(' dès que Relais y tourne.', ' as soon as Relais runs there.')}</small>`;
  } else if (kind === 'plan') {
    body =
      text(tr('Remarque, obligatoire pour refuser', 'Comment, required to refuse')) +
      `<div class="sends">${send(tr('Approuver le plan', 'Approve the plan'), 'plan')}${send(tr('Refuser', 'Refuse'), 'refuse', 'secondary')}</div>`;
  } else if (t.evidence?.report) {
    body =
      `<pre class="report">${safe(t.evidence.report)}</pre>
      <p>${tr('Ton accord clôt le ticket : rien n’est modifié ni livré dans le code.', 'Your approval closes the ticket: nothing is changed or delivered in the code.')}</p>` +
      text(tr('Correction à demander', 'Correction to ask for')) +
      join +
      `<div class="sends">${send(tr('Approuver le rapport', 'Approve the report'), 'approve')}${send(tr('Demander une correction', 'Ask for a correction'), 'correct', 'secondary')}</div>`;
  } else if (t.evidence) {
    const n = touched(t.evidence.files);
    body =
      `<p>${tr('Le tableau ne montre pas le diff : le code reste sur les postes. Tu valides le commit vérifié ', 'The dashboard does not show the diff: code stays on the devices. You approve the verified commit ')}<code>${safe(t.evidence.sha.slice(0, 12))}</code> · ${num(n)} ${n === 1 ? tr('fichier', 'file') : tr('fichiers', 'files')}. ${tr('Pour le lire sur ', 'To read it on ')}${where}</p>` +
      copyCommand('claude-relais diff ' + t.id) +
      text(tr('Correction à demander', 'Correction to ask for')) +
      join +
      `<div class="sends">${send(tr('Approuver la livraison', 'Approve the delivery'), 'approve')}${send(tr('Demander une correction', 'Ask for a correction'), 'correct', 'secondary')}</div>
      <small>${tr('La livraison part de ', 'Delivery starts from ')}${where}${tr(' dès que Relais y tourne.', ' as soon as Relais runs there.')}</small>`;
  }
  return body
    ? `<div class="decide" data-id="${t.id}" data-kind="${kind}" data-rev="${t.rev}"${t.evidence ? ` data-sha="${safe(t.evidence.sha)}"` : ''}${t.evidence?.report ? ' data-report' : ''}>${body}</div>`
    : '';
}
function proof(t: Ticket, deciding: boolean) {
  const e = t.evidence;
  if (!e) return '';
  // A ticket without code: its result is the text, shown as written. While
  // the person decides, the text sits with the decision.
  if (e.report)
    return section(
      tr('Rapport', 'Report'),
      paragraph(e.summary) +
        (deciding ? '' : `<pre class="report">${safe(e.report)}</pre>`) +
        (e.approval
          ? paragraph(tr('Validation', 'Approval') + ' · ' + approver(e.approval, language() === 'fr'))
          : '') +
        (e.assumptions.length
          ? paragraph(tr('Hypothèses', 'Assumptions') + ' · ' + e.assumptions.join('\n'))
          : ''),
    );
  return section(
    tr('Vérification', 'Verification'),
    paragraph(e.summary) +
      (e.inline
        ? paragraph(
            tr(
              'Correction fournie dans la conversation. Aucun appel supplémentaire pour le code.',
              'Edit supplied in chat. No separate model call for code.',
            ),
          )
        : '') +
      `<code>${safe(e.sha)}</code>` +
      (e.peers?.length
        ? paragraph(tr('Preuve d’ensemble', 'Joint verification')) +
          e.peers.map((p) => `<code>${safe(p.project)} · ${safe(p.sha)}</code>`).join(' ')
        : '') +
      paragraph(
        [
          ...e.gates.map((g) =>
            g === 'regression' ? tr('Non-régression', 'Regression') : tr('Contrôle', 'Check'),
          ),
          ...(e.commands ?? []),
        ].join(' · '),
      ) +
      (e.later
        ? paragraph(
            tr(
              'Son contrôle complet est celui du ticket avec lequel il est livré.',
              'Its full check is that of the ticket it lands with.',
            ),
          )
        : '') +
      (e.review ? paragraph(tr('Relecture', 'Review') + ' · ' + e.review) : '') +
      (e.approval
        ? paragraph(tr('Validation', 'Approval') + ' · ' + approver(e.approval, language() === 'fr'))
        : '') +
      (e.known?.length
        ? paragraph(tr('Déjà en échec avant', 'Already failing before') + ' · ' + e.known.join('\n'))
        : '') +
      (e.assumptions.length
        ? paragraph(tr('Hypothèses', 'Assumptions') + ' · ' + e.assumptions.join('\n'))
        : '') +
      (t.delivery ? paragraph(tr('Livraison', 'Delivery') + ' · ' + t.delivery) : '') +
      `<details><summary>${tr('Fichiers modifiés', 'Changed files')} (${touched(e.files)})</summary>${paragraph(e.files.join('\n'))}</details>`,
  );
}
// What each step of a ticket has cost, in the order they run.
const steps = [
  ['patch', 'dont correction directe', 'of which direct patch'],
  ['plan', 'dont plan', 'of which plan'],
  ['worker', 'dont travail', 'of which work'],
  ['review', 'dont relecture', 'of which review'],
] as const;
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
    ${fact(tr('Équivalent API', 'API equivalent'), money(u.usd))}
    ${steps
      .filter(([role]) => t.costs?.[role]?.requests)
      .map(([role, fr, en]) => {
        const { requests, usd, waits } = t.costs![role]!;
        return fact(
          tr(fr, en),
          num(requests) +
            tr(' req. · ', ' req. · ') +
            money(usd) +
            (waits
              ? '<br><small>' +
                num(waits) +
                tr(' pour garder le cache pendant une commande', ' to keep the cache during a command') +
                '</small>'
              : ''),
        );
      })
      .join('')}</dl>
    ${t.calls?.partial ? paragraph(tr('Le coût d’au moins une session reste à confirmer.', 'At least one session has no confirmed cost.')) : ''}`,
  );
}

export function detail(d: Detail, m: Dashboard) {
  const t = d.ticket;
  const project = m.projects.find((p) => p.id === t.project);
  const links = t.depends
    .map((id) => {
      const condition = t.conditions?.find((c) => c.id === id);
      return link(id) + (condition ? ' · ' + stageName(condition.stage, language() === 'fr') : '');
    })
    .join(' ');
  const form = decision(t, m);
  // A device looks after it: nobody is asked for anything.
  const busy = !form && t.point?.kind === 'forge' && (t.point.until ?? 0) > Date.now();
  return `<div class="inside">
    <div class="tags">${badge(t)}<span class="projectCol">${projectTag(project)}</span></div>
    <h2 id="ticketTitle">${safe(t.title)}</h2>
    ${
      t.withdrawn || t.waitingOnRequest
        ? `<section class="callout"><h3>${t.withdrawn ? tr('Dépendance retirée', 'Dependency retired') : t.blocked ? tr('Demande en attente', 'Request pending') : tr('Dépendance livrée', 'Dependency delivered')}</h3>
    ${paragraph(t.withdrawn ? tr('Redéfinis le besoin avec Relais avant de reprendre.', 'Revise the requirement with Relais before resuming.') : t.blocked ? tr('Le projet destinataire doit livrer son ticket.', 'The receiving project must deliver its ticket.') : tr('La reprise peut avoir lieu sur le poste d’origine.', 'Work can resume on the original device.'))}${t.point || t.lastAnswer ? '' : form}</section>`
        : ''
    }
    ${
      t.stale
        ? `<section class="callout"><h3>${tr('Poste sans signal', 'No signal from device')}</h3>
      <p>${tr('La prise reste réservée jusqu’à vérification. Dernier signal le ', 'The ticket stays reserved until checked. Last seen ')}${date(t.lastSeen!)}.</p></section>`
        : ''
    }
    ${
      t.point
        ? `<section class="callout"><h3>${i('point')}${reasonName(t.point.kind)}</h3>${paragraph(decisionText(t.point, language()).text)}${shown(t)}
       ${t.point.audience === 'manager' || t.point.kind === 'request' ? paragraph(tr('Décision d’un responsable du projet', 'For a project manager')) : t.point.audience === 'holder' ? paragraph(tr('Question technique pour ', 'Technical question for ') + (t.claim?.account ?? '')) : ''}
       ${t.point.recommendation ? paragraph(tr('Conseil de l’agent · ', 'Agent’s advice · ') + t.point.recommendation) : ''}
       ${
         t.point.choices.length && !form && !busy
           ? `<ol>${decisionText(t.point, language())
               .choices.map((c) => `<li>${safe(c)}</li>`)
               .join('')}</ol>`
           : ''
       }
       ${
         busy
           ? ''
           : m.source === 'demo'
             ? `<small>${tr('Ticket fictif. Sur un vrai projet, vous répondez ici ou dans la conversation.', 'Sample ticket. On a real project, reply here or in the conversation.')}</small>`
             : form ||
               `<small>${tr('Dans la conversation claude-relais du projet, demandez', 'In the project’s claude-relais conversation, ask')}</small>
          ${copyMessage(tr('Montre-moi la décision en attente sur ' + t.id + '.', 'Show me the pending decision on ' + t.id + '.'))}`
       }</section>`
        : ''
    }
    ${t.state === 'paused' && !t.point && t.lastAnswer ? `<section class="callout"><h3>${tr('Réponse reçue', 'Reply received')}</h3>${paragraph(t.lastAnswer)}${form || `<small>${tr('Reprise sur le poste de travail', 'Resume on the working device')} · ${safe(t.claim?.label)}</small>`}</section>` : ''}
    <dl>${fact(tr('Attribué à', 'Assignee'), owner(t) + (t.claim ? ' · ' + safe(t.claim.label) : ''))}
    ${fact(tr('Sujet', 'Topic'), `<button class="textlink" data-topic="${safe(t.topic)}">${safe(t.topic === 'General' ? tr('Général', 'General') : t.topic)}</button>`)}
    ${t.workspacePlan ? fact(tr('Chantier d’espace', 'Workspace plan'), `<button class="textlink" data-workspace-plan="${safe(t.workspacePlan.id)}">${safe(t.workspacePlan.id)} · ${t.workspacePlan.position}/${t.workspacePlan.size}</button>`) : ''}
    ${t.uses?.length ? fact(tr('Interfaces', 'Interfaces'), safe(t.uses.join(' · '))) : ''}
    ${t.milestones?.map((m) => fact(stageName(m.stage, language() === 'fr'), safe(m.reference) + ' · ' + (m.auto ? tr('Par Relais, depuis le poste de ', 'By Relais, from a device of ') : tr('Attesté par ', 'Attested by ')) + safe(m.by))).join('') ?? ''}
    ${t.point?.kind === 'request' ? fact(tr('Projet demandeur', 'Requesting project'), safe(t.origin.slice(8))) : ''}
    ${t.needsAccess ? fact(tr('Test final', 'Final check'), tr('Accès à tous les projets requis', 'Access to every project required')) : ''}
    ${t.outside?.length ? fact(tr('Suivi externe', 'External status'), t.outside.map((s) => ({ pending: tr('À trier', 'Pending review'), accepted: tr('En attente', 'Pending'), delivered: tr('Livré', 'Delivered'), withdrawn: tr('Retiré', 'Withdrawn') })[s]).join(' · ')) : ''}
    ${t.bundle ? fact(tr('Chantier', 'Bundle'), link(t.bundle) + tr(' · étape ', ' · step ') + t.step + '/' + t.steps) : ''}
    ${fact(tr('Parcours', 'Route'), routeName(t.route))}
    ${fact(tr('Risque', 'Risk'), t.risk === 'high' ? tr('Haut', 'High') : tr('Bas', 'Low'))}
    ${fact(tr('Priorité', 'Priority'), 'P' + t.priority)}
    ${fact(tr('Preuve', 'Evidence'), proofName(t.proof))}
    ${fact(tr('Ouverture', 'Opened'), date(t.created) + ' · ' + safe(t.author))}
    ${t.state === 'open' && !t.point ? fact(tr('Départ', 'Start'), turn(t)) : ''}
    ${t.state === 'open' && (t.notBefore ?? 0) > Date.now() ? fact(tr('Pas avant', 'Not before'), date(t.notBefore!)) : ''}
    ${t.external ? fact(tr('Référence', 'Reference'), safe(t.external)) : ''}
    ${t.model || t.effort ? fact(tr('Modèle', 'Model'), safe([t.model, t.effort].filter(Boolean).join(' · '))) : ''}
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
    ${t.on?.length ? fact(tr('Construit sur', 'Built on'), t.on.map(link).join(' ')) : ''}
    ${t.point?.with ? fact(tr('Livré avec', 'Lands with'), link(t.point.with)) : ''}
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
    ${proof(t, !!form)}${consumption(t)}
    ${section(
      tr('Activité', 'Activity'),
      `<ul class="timeline">${d.events
        .filter((ev) => ev.action !== 'usage')
        .map((ev) => {
          const event = eventText(ev.action, ev.detail, language());
          return `<li><strong>${safe(event.name)}</strong><small>${safe(ev.actor)} · ${safe(ev.device)} · ${date(ev.at)}</small>
        ${paragraph(event.detail)}${gallery(
          (d.files ?? []).filter((f) => f.rev === ev.rev),
          (n) => `/api/tickets/${t.id}/files/${n}`,
        )}</li>`;
        })
        .join('')}</ul>`,
    )}
  </div>`;
}
