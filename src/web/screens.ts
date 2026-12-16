import type { Dashboard, ProjectSummary } from '../core/types.js';
import { icon as i } from './icons.js';
import { prefs, accents, tr, messages as msg, roleName, qty, num } from './i18n.js';
import {
  brand,
  button,
  copyCommand,
  legal,
  pending,
  projectIcon,
  safe,
  select,
  val,
  type Glyph,
} from './ui.js';

export function signIn(warning: string) {
  return `<header class="bar">${brand}${button(msg.settings(), 'settings', 'settings')}</header>
  <main class="login"><div class="card">
   <span class="tile-icon">${i('lock', 24)}</span>
   <h1>${tr('Accéder aux tickets', 'Sign in to Claude Relais')}</h1>
   <p>${tr('Utilisez le code à usage unique de votre terminal ou celui que votre équipe vous a envoyé.', 'Use the one-time code from your terminal or the one your team sent you.')}</p>
   <form id="login">
    <label for="code">${tr('Code de connexion', 'Sign-in code')}</label>
    <input id="code" name="code" autocomplete="one-time-code" spellcheck="false" placeholder="${tr('Collez votre code', 'Paste your code')}" required maxlength="128" type="password">
    <div role="alert" id="loginerror">${safe(warning)}</div>
    <button class="primary" type="submit">${tr('Se connecter', 'Sign in')} ${i('arrow')}</button>
   </form>
   <div class="loginhelp">${tr('Déjà dans claude-relais ? Demandez « Ouvre le tableau de bord ».', 'Already in claude-relais? Ask “Open the dashboard.”')}
     <details><summary>${tr('Obtenir un code depuis le terminal', 'Get a code from the terminal')}</summary>
       ${tr('Sur un poste connecté, ce code est valable 5 minutes.', 'On a connected device this code is valid for 5 minutes.')}
       ${copyCommand('claude-relais web-code')}</details></div>
  </div></main>${legal()}`;
}

function choice(key: keyof typeof prefs, value: string, label: string, glyph?: Glyph) {
  return `<label data-tip="${label}"><input type="radio" name="${key}" value="${value}" aria-label="${label}" ${prefs[key] === value ? 'checked' : ''}>
   <span>${glyph ? i(glyph, 16) : ''}${key === 'accent' ? i('check', 16) : label}</span></label>`;
}
export function settings(m?: Dashboard) {
  const names = [
    tr('Corail', 'Coral'),
    tr('Ambre', 'Amber'),
    tr('Rose', 'Pink'),
    tr('Violet', 'Purple'),
    tr('Bleu', 'Blue'),
    tr('Turquoise', 'Teal'),
    tr('Émeraude', 'Emerald'),
    tr('Graphite', 'Graphite'),
  ];
  return `<header class="dialogbar"><h2 id="settingsTitle">${msg.settings()}</h2>${button(msg.close(), 'close', 'dismiss')}</header>
  <div class="settings-body">
  <fieldset><legend>${tr('Thème', 'Theme')}</legend><div class="pills choices" data-rail="theme">
    ${choice('theme', 'system', tr('Système', 'System'), 'monitor')}
    ${choice('theme', 'light', tr('Clair', 'Light'), 'sun')}
    ${choice('theme', 'dark', tr('Sombre', 'Dark'), 'moon')}
  </div></fieldset>
  <fieldset><legend>${tr('Couleur d’accent', 'Accent colour')}</legend><div class="swatches">
    ${accents.map((key, k) => choice('accent', key, names[k]!)).join('')}
  </div></fieldset>
  <fieldset><legend>${tr('Langue', 'Language')}</legend><div class="pills choices" data-rail="language">
    ${choice('lang', 'system', tr('Système', 'System'))}
    ${choice('lang', 'en', 'English')}${choice('lang', 'fr', 'Français')}
  </div></fieldset>
  ${
    m
      ? `<div class="account">
    <div><strong>${safe(m.actor.account)}</strong>
    <small>${m.actor.admin ? tr('Administrateur', 'Administrator') : tr('Membre', 'Member')}${m.readOnly ? ' · ' + msg.readOnly() : ''}</small>
    <small>${m.source === 'demo' ? tr('Démonstration temporaire', 'Temporary demo') : m.source === 'local' ? tr('Sur ce poste', 'On this device') : tr('Tableau partagé', 'Shared dashboard')}</small></div>
    <button class="secondary" data-action="logout">${i('logout', 16)} ${tr('Déconnexion', 'Sign out')}</button>
  </div>`
      : ''
  }
  <a class="guideLink" href="https://moukrea.github.io/ClaudeRelais/${tr('fr', 'en')}/" target="_blank" rel="noopener noreferrer">${tr('Guide illustré', 'Illustrated guide')} ${i('arrow', 16)}</a>
  </div><div role="status" class="toast" hidden></div>`;
}

export type View = 'all' | 'inbox' | 'projects' | 'metrics';
export function view(): View {
  return val('projects')
    ? 'projects'
    : val('metrics')
      ? 'metrics'
      : val('inbox') === '1'
        ? 'inbox'
        : 'all';
}
export function visible(m: Dashboard) {
  return m.projects.filter((p) => !val('space') || p.spaces.includes(val('space')));
}
const name = (page: View) =>
  ({ all: 'Tickets', inbox: msg.inbox(), projects: msg.projects(), metrics: msg.usage() })[page];
function nav(m: Dashboard, projects: ProjectSummary[]) {
  const totals = (field: 'total' | 'inbox') => projects.reduce((n, p) => n + p.counts[field], 0);
  const tab = (
    page: View,
    n?: number,
  ) => `<button data-action="${page}" ${view() === page ? 'aria-current="page"' : ''}>
    ${name(page)}
    ${n !== undefined ? `<span class="n ${page === 'inbox' && n > 0 ? 'hot' : ''}">${num(n)}</span>` : ''}</button>`;
  return `<header class="bar">${brand}
  <nav class="tabs pills" data-rail="main" aria-label="${tr('Navigation principale', 'Main navigation')}">
   ${tab('all', totals('total'))}${tab('inbox', totals('inbox'))}${tab('projects', projects.length)}${tab('metrics')}
  </nav><div class="bar-end">
   ${m.readOnly ? `<span class="pill readonly" data-tip="${msg.readOnly()}" data-tip-sub="${tr('Répondez dans la fenêtre Questions ou dans le chat.', 'Reply in the Questions window or in chat.')}">${i('eye', 15)} ${msg.readOnly()}</span>` : ''}
   ${m.paused ? `<span class="pill held" data-tip="${tr('Lancements en pause', 'Launches paused')}" data-tip-sub="${tr('Rien ne démarre ni ne reprend. Vos réponses restent enregistrées.', 'Nothing starts or resumes. Your answers are still recorded.')}">${i('pause', 15)} ${tr('En pause', 'Paused')}</span>` : ''}
   <span class="pill identity" data-tip="${safe(m.actor.account)}"><b class="lamp"></b><span class="ellipsis">${safe(m.actor.account)}</span></span>
   ${button(msg.settings(), 'settings', 'settings')}
  </div></header>`;
}

function head(m: Dashboard, projects: ProjectSummary[]) {
  const page = view();
  const project = projects.find((p) => p.id === val('project'));
  const allSpaces = Array.from(new Set(m.projects.flatMap((p) => p.spaces))).sort();
  const total = (project ? [project] : projects).reduce((n, p) => n + p.counts.total, 0);
  const sub = {
    all:
      project?.summary ||
      [
        qty(total, 'ticket'),
        project ? roleName(project.role) : qty(projects.length, 'projet', 'project'),
      ].join(' · '),
    inbox: tr(
      'Questions, demandes et validations par sujet. Actualisation automatique.',
      'Questions, requests and approvals by topic. Updates automatically.',
    ),
    metrics: m.deviceUsage
      ? tr(
          'Sessions par date de lancement et tickets par date de création.',
          'Sessions by start date and tickets by creation date.',
        )
      : tr('Consommation des tickets par date de création.', 'Ticket usage by creation date.'),
    projects: qty(projects.length, 'projet', 'project') + ' · ' + qty(total, 'ticket'),
  }[page];
  const title = page === 'all' && project ? project.name : name(page);
  const help =
    page === 'inbox'
      ? ` <a class="inbox-help" href="https://moukrea.github.io/ClaudeRelais/${tr('fr', 'en')}/#question-inbox" target="_blank" rel="noopener noreferrer" data-tip="${tr('Voir les canaux de remontée', 'See how questions reach you')}" data-tip-sub="${tr('Guide illustré · nouvel onglet', 'Illustrated guide · new tab')}">${tr('Comment répondre ?', 'How to reply')} ${i('arrow', 14)}</a>`
      : '';
  document.title = title + ' · Claude Relais';
  return `<div class="head"><div class="heading"><h1>${safe(title)}</h1>
    <p class="sub">${m.source === 'demo' ? tr('Démo · ', 'Demo · ') : ''}${safe(sub)}${help}</p></div><div class="context">
    ${select('space', tr('Espace', 'Space'), [['', msg.spaces()], ...allSpaces.map((s) => [s, s] as [string, string])], 'layers')}
    ${page === 'projects' ? '' : select('project', tr('Projet', 'Project'), [['', tr('Tous les projets', 'All projects')], ...projects.map((p) => [p.id, p.name] as [string, string])], 'box')}
    ${button(tr('Actualiser', 'Refresh'), 'refresh', 'refresh')}
  </div></div>`;
}

function projectCard(p: ProjectSummary) {
  const { active, inbox, delivered, total, retired } = p.counts;
  const target = total - retired;
  const progress = tr('Livrés', 'Delivered');
  return `<article class="card project">
    <div class="project-top">${projectIcon(p)}<div><h2>${safe(p.name)}</h2>
      <span class="muted">${safe(p.spaces.join(' · '))}</span></div>
      <span class="pill">${roleName(p.role)}</span></div>
    <p>${safe(p.summary || p.id)}</p>
    <div class="meter">
      <div>${progress} <strong>${num(delivered)} <small>/ ${num(target)}</small></strong></div>
      <progress aria-label="${progress}" value="${delivered}" max="${target || 1}"></progress>
      <small>${num(active)} ${tr('en cours', 'in progress')} · ${qty(total, 'ticket')}${retired ? ' · ' + tr(num(retired) + ' retiré' + (retired > 1 ? 's' : ''), num(retired) + ' retired') : ''}</small>
    </div>
    <div class="foot">
      ${inbox ? `<button class="pill attention" data-inbox="${safe(p.id)}">${i('inbox', 16)} ${num(inbox)} ${tr('à traiter', 'in inbox')}</button>` : `<span class="caught-up">${i('check', 16)} ${tr('À jour', 'Up to date')}</span>`}
      <button class="primary" data-project="${safe(p.id)}" aria-label="${safe(tr('Tickets de ', 'Tickets for ') + p.name)}">Tickets ${i('arrow', 16)}</button>
    </div>
  </article>`;
}
export function cards(ps: ProjectSummary[]) {
  return `<section class="cards" aria-label="${msg.projects()}">${ps.map(projectCard).join('')}</section>`;
}
export function frame(m: Dashboard, content: string) {
  const projects = visible(m);
  return `${nav(m, projects)}<main>${head(m, projects)}${content}</main>${legal()}`;
}
export function usage() {
  const days = [
    ['0', tr('Tout l’historique', 'All time')],
    ['7', tr('7 derniers jours', 'Last 7 days')],
    ['30', tr('30 derniers jours', 'Last 30 days')],
    ['90', tr('90 derniers jours', 'Last 90 days')],
  ] as [string, string][];
  return `<div class="costFilters">${select('days', tr('Période', 'Period'), days, 'clock', val('days') || '0')}</div>
    <section id="metrics" aria-live="polite" aria-busy="true">${pending()}</section>`;
}
