import { icon as i } from './icons.js';
import { measures, money } from './stats.js';
import {
  stateLabels,
  intermediate,
  proofLabels,
  reasonLabels,
  roleLabels,
  type Me,
  type Detail,
  type List,
  type Project,
  type Ticket,
  type CostRow,
} from '../core/types.js';
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const root = $('#root'),
  dialog = $<HTMLDialogElement>('#detail');
const safe = (value: unknown) =>
  String(value ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const brand =
  '<div class="brand"><img width="30" height="30" alt="" src="/icon.svg">Claude Relais</div>';
const num = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const date = (n: number) =>
  new Date(n).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
function ago(n: number) {
  const elapsed = Math.max(0, Date.now() - n) / 60000;
  return elapsed < 1
    ? 'À l’instant'
    : elapsed < 60
      ? 'Il y a ' + Math.floor(elapsed) + ' min'
      : elapsed < 1440
        ? 'Il y a ' + Math.floor(elapsed / 60) + ' h'
        : new Date(n).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
function button(label: string, icon: Parameters<typeof i>[0], action: string, extra = '') {
  return `<button type="button" class="icon ${extra}" title="${safe(label)}" aria-label="${safe(label)}" data-action="${action}">${i(icon)}</button>`;
}
const val = (key: string) => new URLSearchParams(location.search).get(key) ?? '';
let me: Me | undefined,
  requestNo = 0,
  detailNo = 0,
  authNo = 0,
  expiry = 0,
  timeout = 0,
  debounce = 0;
function notify(text: string) {
  const t = dialog.open ? $('#detail [role=status]') : $('#toast');
  if (!t) return;
  t.hidden = false;
  t.textContent = text;
  clearTimeout(timeout);
  timeout = window.setTimeout(() => (t.hidden = true), 4500);
}
class ApiError extends Error {
  constructor(
    public status: number,
    text: string,
  ) {
    super(text);
  }
}
async function api<T>(url: string, body?: object): Promise<T> {
  const res = await fetch('/api/' + url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (!res.ok) {
    const msg = (await res.json().catch(() => ({}))).error || 'Serveur indisponible';
    if (res.status === 401 && me) login('Connexion expirée. Générez un nouveau code.');
    throw new ApiError(res.status, msg);
  }
  return res.json();
}
function login(warning = '') {
  authNo++;
  clearTimeout(expiry);
  clearTimeout(debounce);
  requestNo++;
  detailNo++;
  dialog.close();
  dialog.replaceChildren();
  me = undefined;
  document.title = 'Connexion · Claude Relais';
  root.innerHTML = `<main class="login"><div>${brand}<section><div class="glyph">${i('lock', 22)}</div><h1>Accéder aux tickets</h1>
 <p>Consultez les projets de votre équipe avec un code à usage unique.</p>
 <form id="login"><label for="code">Code de connexion</label><input id="code" name="code" autocomplete="one-time-code" spellcheck="false" placeholder="Collez votre code" required type="password">
 <p role="alert" id="loginerror">${safe(warning)}</p>
 <button class="primary" type="submit">Se connecter ${i('arrow')}</button></form></section>
 <div class="loginhelp">Dans votre terminal, obtenez un code valable 5 minutes.<code>claude-relais web-code</code></div></div></main>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('#code'),
      btn = $<HTMLButtonElement>('#login button');
    btn.disabled = true;
    try {
      await api('auth/login', { code: input.value.trim() });
      await load();
    } catch (e) {
      if ($('#loginerror')) $('#loginerror').textContent = (e as Error).message;
      input.select();
    } finally {
      btn.disabled = false;
    }
  };
}
function go(changes: Record<string, string>, replace = false) {
  const u = new URL(location.href);
  if (!('offset' in changes) && !('ticket' in changes)) u.searchParams.delete('offset');
  for (const [k, v] of Object.entries(changes)) v ? u.searchParams.set(k, v) : u.searchParams.delete(k);
  history[replace ? 'replaceState' : 'pushState'](null, '', u);
  if ('ticket' in changes) {
    if (changes.ticket) void openTicket(changes.ticket);
    else {
      detailNo++;
      dialog.close();
      dialog.replaceChildren();
    }
    return;
  }
  document.body.classList.remove('navOpen');
  void render();
}
function options(items: [string, string][], selected: string) {
  return items
    .map(
      ([k, label]) =>
        `<option value="${safe(k)}" ${k === selected ? 'selected' : ''}>${safe(label)}</option>`,
    )
    .join('');
}
function projectTag(p?: Project) {
  const k = [...(p?.id ?? '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 65521, 1) % 6;
  return `<span class="project-badge hue${k}">${safe(p?.name[0]?.toUpperCase() ?? '–')}</span>${safe(p?.name ?? 'Projet')}`;
}
function badge(t: Ticket) {
  if (t.stale) return '<span class="status paused"><b></b>Sans signal</span>';
  return `<span class="status ${t.state}"><b>${t.state === 'delivered' ? i('check', 10) : ''}</b>${t.state === 'open' && t.blocked ? 'Bloqué' : t.ready ? 'Prêt' : intermediate(t) && t.state === 'delivered' ? 'Assemblé' : stateLabels[t.state]}</span>`;
}
function owner(t: Ticket) {
  return safe(t.claim?.account ?? (t.assignee === '*' ? 'Non attribué' : t.assignee));
}
function nav(m: Me) {
  const spaces = Array.from(new Set(m.projects.flatMap((p) => p.spaces))).sort();
  const projects = m.projects.filter((p) => !val('space') || p.spaces.includes(val('space')));
  const active = (x: boolean) => (x ? 'class="selected" aria-current="page"' : '');
  return `<aside>${brand}<div class="space">
 ${i('layers')}<select id="space" data-filter="space" aria-label="Espace">${options([['', 'Tous les espaces'], ...spaces.map((s) => [s, s] as [string, string])], val('space'))}</select>${i('down', 14)}</div>
 <nav aria-label="Navigation principale">
 <button data-action="all" ${active(!val('project') && !val('inbox') && !val('metrics'))}>${i('tickets')}Tous les tickets</button>
 <button data-action="inbox" ${active(!!val('inbox'))}>${i('inbox')}À traiter</button>
 <button data-action="metrics" ${active(!!val('metrics'))}>${i('pulse')}Consommation</button>
 <h2>Projets <span>${projects.length}</span></h2>
 ${projects.map((p) => `<button data-project="${safe(p.id)}" ${active(p.id === val('project'))}>${projectTag(p)}</button>`).join('') || '<p class="muted">Aucun projet visible</p>'}
 </nav><footer><div class="avatar">${safe(m.actor.account.slice(0, 2).toUpperCase())}</div><div><strong>${safe(m.actor.account)}</strong><small>${m.actor.admin ? 'Administrateur' : 'Membre'}</small></div>${button('Déconnexion', 'logout', 'logout')}</footer>
 </aside><button id="veil" aria-label="Fermer le menu" data-action="menu"></button>`;
}
function ticketRow(t: Ticket, m: Me) {
  const p = m.projects.find((p) => p.id === t.project);
  return `<button class="row" data-ticket="${t.id}"><span class="ticketCol"><span class="mono">${t.id}</span>
 <strong>${safe(t.title)}</strong></span>
 <span class="projectCol">${projectTag(p)}</span><span class="stateCol">${badge(t)}</span>
 <span class="ownerCol">${owner(t)}${t.claim ? `<small>${safe(t.claim.label)}</small>` : ''}</span>
 <time title="${date(t.updated)}" datetime="${new Date(t.updated).toISOString()}">${ago(t.updated)}</time>${i('right', 15)}</button>`;
}
async function render() {
  if (!me) return;
  const m = me,
    n = ++requestNo,
    q = val('q'),
    project = m.projects.find((p) => p.id === val('project'));
  const focus = document.activeElement?.id === 'search',
    caret = focus ? $<HTMLInputElement>('#search').selectionStart : null;
  if (val('metrics')) {
    dialog.close();
    document.title = 'Consommation · Claude Relais';
    const days = val('days') || '0';
    root.innerHTML = `<div class="shell">${nav(m)}<main class="main">
      <header>${button('Menu', 'menu', 'menu', 'mobile')}${i('layers', 16)}<span>${safe(val('space') || 'Tous les espaces')}</span>${i('right', 14)}<strong>Consommation</strong>
      <span class="readonly">${i('eye', 15)}Lecture seule</span>${button('Actualiser', 'refresh', 'refresh')}</header>
      <section class="content costPage"><div class="headline"><h1>Consommation</h1></div>
      <div class="costFilters"><p class="sub">Total cumulé par date de création des tickets.</p>
        <label class="select">${i('clock', 14)}<select aria-label="Période" data-filter="days">${options(
          [
            ['0', 'Tout l’historique'],
            ['7', '7 derniers jours'],
            ['30', '30 derniers jours'],
            ['90', '90 derniers jours'],
          ],
          days,
        )}</select>${i('down', 13)}</label></div>
      <section id="metrics" aria-live="polite"><div class="pending">Chargement…</div></section></section></main></div>`;
    try {
      const data = await api<CostRow[]>('usage?' + new URLSearchParams({ space: val('space'), days }));
      if (n === requestNo)
        $('#metrics').innerHTML = measures(data, (id) =>
          projectTag(m.projects.find((p) => p.id === id)),
        );
    } catch (e) {
      if (n === requestNo) $('#metrics').textContent = (e as Error).message;
    }
    return;
  }
  const title = val('inbox') ? 'À traiter' : project?.name || 'Tous les tickets';
  document.title = title + ' · Claude Relais';
  const p = new URLSearchParams(location.search);
  p.delete('ticket');
  p.set('limit', '20');
  const tabs: [string, string][] = [
    ['', 'Tous'],
    ['open', 'Ouverts'],
    ['working,review,landing', 'En cours'],
    ['waiting,paused,approval', 'En attente'],
    ['delivered', 'Livrés'],
    ['retired', 'Retirés'],
  ];
  const type = val('state'),
    compact = matchMedia('(max-width:740px)').matches;
  root.innerHTML = `<div class="shell">${nav(m)}<main class="main">
 <header>${button('Menu', 'menu', 'menu', 'mobile')}${i('layers', 16)}<span>${safe(val('space') || 'Tous les espaces')}</span>${i('right', 14)}<strong>Tickets</strong>
 <span class="readonly">${i('eye', 15)}Lecture seule</span>${button('Actualiser', 'refresh', 'refresh')}</header>
 <section class="content">
 <div class="headline"><h1>${safe(title)}</h1>${project ? `<span class="role">${roleLabels[project.role]}</span>` : ''}</div>
 ${project?.summary ? `<p class="sub">${safe(project.summary)}</p>` : ''}
 ${Number(val('days')) > 0 ? `<button class="textlink" data-action="period">Créés depuis ${safe(val('days'))} jours · Effacer ${i('close', 13)}</button>` : ''}
 <div class="tabs" aria-label="États">${tabs.map(([v, label]) => `<button data-state="${v}" aria-pressed="${v === type}">${label}<span>–</span></button>`).join('')}</div>
 <div class="tools"><label class="search">${i('search')}<input id="search" type="search" aria-label="Rechercher" placeholder="Rechercher un ticket…" value="${safe(q)}"><kbd>/</kbd></label>
 <div class="filters">${[
   [
     'route',
     'Parcours',
     [
       ['', compact ? 'Parcours' : 'Tous les parcours'],
       ['express', 'Express'],
       ['delegated', 'Confié'],
     ],
   ],
   [
     'risk',
     'Risque',
     [
       ['', compact ? 'Risque' : 'Tous les risques'],
       ['low', 'Risque bas'],
       ['high', 'Risque haut'],
     ],
   ],
   [
     'order',
     'Trier',
     [
       ['', compact ? 'Récents' : 'Plus récents'],
       ['priority', 'Priorité'],
     ],
   ],
 ]
   .map(
     ([key, label, opts]) =>
       `<label class="select ${val(String(key)) ? 'set' : ''}">${key === 'order' ? i('sort', 14) : ''}<select aria-label="${label}" data-filter="${key}">${options(opts as [string, string][], val(String(key)))}</select>${i('down', 13)}</label>`,
   )
   .join('')}</div>
 </div>
 <section id="rows" aria-label="Tickets" aria-busy="true"><div class="pending">Chargement…</div></section>
 </section></main></div>`;
  if (focus) {
    const s = $<HTMLInputElement>('#search');
    s.focus();
    s.setSelectionRange(caret, caret);
  }
  const tab = $<HTMLElement>('.tabs [aria-pressed=true]');
  if (tab) tab.parentElement!.scrollLeft = Math.max(0, tab.offsetLeft - 30);
  try {
    const data = await api<List>('tickets?' + p);
    if (n !== requestNo) return;
    const all = Object.values(data.counts).reduce((a, b) => a + b, 0);
    document.querySelectorAll<HTMLButtonElement>('[data-state]').forEach((el) => {
      const k = el.dataset.state;
      el.querySelector('span')!.textContent = String(
        k ? k.split(',').reduce((a, key) => a + (data.counts[key] ?? 0), 0) : all,
      );
    });
    $('#rows').setAttribute('aria-busy', 'false');
    $('#rows').innerHTML = data.tickets.length
      ? `<div class="table"><div class="row th"><span>Ticket</span><span>Projet</span><span>État</span><span>Attribué à</span><span>Activité</span><span></span></div>
 ${data.tickets.map((t) => ticketRow(t, m)).join('')}</div>
 <div class="pages"><span>${data.offset + 1}–${data.offset + data.tickets.length} sur ${data.total} ticket${data.total === 1 ? '' : 's'}</span><div>${button('Page précédente', 'left', 'prev')}${button('Page suivante', 'right', 'next')}</div></div>`
      : `<div class="empty">${i('tickets', 28)}<h2>${all || q ? 'Aucun résultat' : val('inbox') ? 'Aucune réponse attendue' : 'Aucun ticket à afficher'}</h2><p>${!m.projects.length ? 'Aucun projet accessible avec ce compte.' : 'Essayez un autre projet ou modifiez vos filtres.'}</p><button class="secondary" data-action="reset">Réinitialiser la vue</button></div>`;
    if (data.tickets.length) {
      $<HTMLButtonElement>('[data-action=prev]').disabled = !data.offset;
      $<HTMLButtonElement>('[data-action=next]').disabled =
        data.offset + data.tickets.length >= data.total;
    }
    if (val('ticket')) void openTicket(val('ticket'));
    else dialog.close();
  } catch (e) {
    if (n === requestNo) $('#rows').textContent = 'Chargement impossible. ' + (e as Error).message;
  }
}
const events: Record<string, string> = {
  migrate: 'Historique importé',
  create: 'Création',
  launch: 'Lancement',
  claim: 'Prise',
  edit: 'Modification',
  resume: 'Reprise',
  retire: 'Retrait',
  stop: 'Arrêt',
  plan: 'Plan',
  ask: 'Question',
  answer: 'Réponse',
  review: 'Relecture',
  submit: 'Preuve',
  approve: 'Accord',
  correct: 'Correction',
  incident: 'Incident',
  usage: 'Consommation',
  published: 'Publication',
  merged: 'Fusion',
  land: 'Livraison',
  release: 'Prise rendue',
  reopen: 'Réouverture',
  note: 'Note',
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
async function openTicket(id: string) {
  const n = ++detailNo;
  if (!me) return;
  const header = `<div class="drawerbar">${i('tickets')}<span class="mono">${safe(id)}</span>${button('Copier le lien', 'link', 'copy')}${button('Fermer', 'close', 'close')}</div><div role="status" class="toast" hidden></div>`;
  dialog.innerHTML = header + '<p class="pending" id="ticketTitle">Chargement…</p>';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  try {
    if (!/^R-[A-F0-9]{10}$/.test(id)) throw new Error('Ticket introuvable');
    const d = await api<Detail>('tickets/' + id);
    if (n !== detailNo || !me) return;
    const t = d.ticket,
      e = t.evidence,
      u = t.usage;
    const project = me.projects.find((p) => p.id === t.project);
    const links = t.depends
      .map((l) => `<button class="textlink" data-ticket="${l}">${l}</button>`)
      .join(' ');
    dialog.innerHTML =
      header +
      `<div class="inside"><div class="tags">${badge(t)}<span>${projectTag(project)}</span></div>
  <h2 id="ticketTitle">${safe(t.title)}</h2>
  ${t.stale ? `<section class="callout"><h3>Poste sans signal</h3><p>Dernier signal le ${date(t.lastSeen!)}. La prise reste réservée jusqu’à vérification.</p></section>` : ''}
  ${
    t.point
      ? `<section class="callout"><h3>${i('point')}${reasonLabels[t.point.kind]}</h3>${paragraph(t.point.text)}${t.point.recommendation ? paragraph(t.point.recommendation) : ''}
  <ol>${t.point.choices.map((c) => `<li>${safe(c)}</li>`).join('')}</ol></section>`
      : ''
  }
  <dl>${fact('Attribué à', owner(t) + (t.claim ? ' · ' + safe(t.claim.label) : ''))}${fact('Sujet', safe(t.topic))}
  ${t.bundle ? fact('Chantier', `<button class="textlink" data-ticket="${t.bundle}">${t.bundle}</button> · étape ${t.step}/${t.steps}`) : ''}
  ${fact('Parcours', t.route === 'express' ? 'Express' : 'Confié')}${fact('Risque', t.risk === 'high' ? 'Haut' : 'Bas')}${fact('Priorité', 'P' + t.priority)}
  ${fact('Preuve', proofLabels[t.proof])}${fact('Ouverture', date(t.created) + ' · ' + safe(t.author))}
  ${t.external ? fact('Référence', safe(t.external)) : ''}${t.depends.length || t.hidden ? fact('Dépendances', links + (t.hidden ? ' ' + t.hidden + ' hors périmètre' : '') + ' · ' + t.blocked + ' à livrer') : ''}
  ${t.link ? fact('Forge', `<a href="${safe(t.link)}" target="_blank" rel="noopener noreferrer">Ouvrir la demande de fusion</a>`) : ''}</dl>
  ${section('Critères', paragraph(t.criteria))}
  ${t.design ? section('Conception', paragraph(t.design)) : ''}
  ${t.scope.length ? section('Périmètre', t.scope.map((f) => `<code>${safe(f)}</code>`).join(' ')) : ''}
  ${t.plan ? section('Plan', paragraph(t.plan)) : ''}
  ${
    t.findings?.length
      ? section(
          'Découvertes hors périmètre',
          t.findings
            .map((item, k) => {
              const linked = d.followups?.[k + 1];
              return (
                paragraph(k + 1 + ' · ' + item) +
                (linked
                  ? `<button class="textlink" data-ticket="${linked}">Suivi dans ${linked}</button>`
                  : '')
              );
            })
            .join(''),
        )
      : ''
  }
  ${
    e
      ? section(
          'Vérification',
          paragraph(e.summary) +
            `<code>${safe(e.sha)}</code>` +
            paragraph(e.gates.join(' · ')) +
            (e.review ? paragraph('Relecture · ' + e.review) : '') +
            (e.approval ? paragraph('Validation · ' + e.approval) : '') +
            (e.assumptions.length ? paragraph('Hypothèses · ' + e.assumptions.join('\n')) : '') +
            (t.delivery ? paragraph('Livraison · ' + t.delivery) : '') +
            `<details><summary>Fichiers modifiés (${e.files.length})</summary>${paragraph(e.files.join('\n'))}</details>`,
        )
      : ''
  }
  ${
    u.requests || u.usd || t.calls?.partial
      ? section(
          'Consommation mesurée',
          `<dl>
  ${t.calls?.patch ? fact('Correction directe', t.calls.worker ? 'Reprise avec outils' : 'Tentée') : ''}
  ${fact('Requêtes', num(u.requests))}${fact('Entrée et sortie', num(u.input) + ' / ' + num(u.output))}${fact('Cache relu', num(u.read))}${fact('Cache écrit', num(u.write5 + u.write60))}${fact('Pic de contexte', u.peak ? num(u.peak) : '—')}${fact('Équivalent API', money(u.usd))}</dl>${t.calls?.partial ? paragraph('Mesure incomplète. Au moins une session est sans coût confirmé.') : ''}`,
        )
      : ''
  }
  ${section(
    'Activité',
    `<ul class="timeline">${d.events
      .filter((e) => e.action !== 'usage')
      .map(
        (ev) =>
          `<li><strong>${safe(events[ev.action] ?? ev.action)}</strong><small>${safe(ev.actor)} · ${safe(ev.device)} · ${date(ev.at)}</small>${paragraph(ev.action === 'migrate' ? 'Copie du magasin local' : ev.detail)}</li>`,
      )
      .join('')}</ul>`,
  )}
  </div>`;
    $('#detail [data-action=close]').focus();
  } catch (e) {
    if (n === detailNo)
      dialog.innerHTML =
        header + `<p id="ticketTitle" class="pending">${safe((e as Error).message)}</p>`;
  }
}
async function load() {
  const version = ++authNo;
  try {
    const identity = await api<Me>('me');
    if (version !== authNo) return;
    me = identity;
    clearTimeout(expiry);
    expiry = window.setTimeout(
      () => login('Connexion expirée. Générez un nouveau code.'),
      Math.max(0, me.actor.expires - Date.now()),
    );
    if (dialog.open) {
      detailNo++;
      dialog.close();
      dialog.replaceChildren();
    }
    await render();
  } catch (e) {
    if (version === authNo)
      login(e instanceof ApiError && e.status === 401 ? '' : 'Impossible de contacter le serveur.');
  }
}
function reset(changes: Record<string, string> = {}) {
  go({
    project: '',
    inbox: '',
    metrics: '',
    days: '',
    state: '',
    risk: '',
    order: '',
    q: '',
    route: '',
    ...changes,
  });
}
document.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!el) return;
  const d = el.dataset;
  if (d.cost) reset({ project: d.cost, route: d.route ?? '', days: val('days') });
  if (d.project) reset({ project: d.project });
  if (d.ticket) go({ ticket: d.ticket });
  if (d.state !== undefined) go({ state: d.state });
  const offset = Number(val('offset')) || 0;
  switch (d.action) {
    case 'menu':
      document.body.classList.toggle('navOpen');
      break;
    case 'logout':
      try {
        await api('auth/logout', {});
        history.replaceState(null, '', '/');
        document.body.classList.remove('navOpen');
        login();
      } catch {
        notify('Déconnexion impossible. Réessayez.');
      }
      break;
    case 'all':
      reset();
      break;
    case 'reset':
      reset({ space: '' });
      break;
    case 'inbox':
      reset({ inbox: '1' });
      break;
    case 'metrics':
      reset({ metrics: '1' });
      break;
    case 'period':
      go({ days: '' });
      break;
    case 'next':
      go({ offset: String(offset + 20) });
      break;
    case 'prev':
      go({ offset: String(Math.max(0, offset - 20)) });
      break;
    case 'refresh':
      await load();
      break;
    case 'close':
      go({ ticket: '' });
      break;
    case 'copy':
      try {
        await navigator.clipboard.writeText(location.href);
        notify('Lien copié');
      } catch {
        notify('Copiez l’adresse de cette page.');
      }
      break;
  }
});
document.addEventListener('change', (e) => {
  const target = e.target as HTMLSelectElement,
    k = target.dataset.filter;
  if (k === 'space')
    reset({ space: target.value, metrics: val('metrics'), days: val('metrics') ? val('days') : '' });
  else if (k) go({ [k]: target.value });
});
document.addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement;
  if (target.id === 'search') {
    clearTimeout(debounce);
    debounce = window.setTimeout(() => go({ q: target.value }, true), 260);
  }
});
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  go({ ticket: '' });
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog && e.clientX < dialog.getBoundingClientRect().left) go({ ticket: '' });
});
matchMedia('(max-width:740px)').addEventListener('change', () => {
  if (me) void render();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.body.classList.remove('navOpen');
  if (e.key === '/' && me && !dialog.open && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    $('#search')?.focus();
  }
});
window.addEventListener('popstate', () => {
  if (me) void render();
});
document.addEventListener('visibilitychange', () => {
  if (me && document.visibilityState === 'visible') void load();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted && me) void load();
});
async function init() {
  const code = new URLSearchParams(location.hash.slice(1)).get('code');
  if (code) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      await api('auth/login', { code });
    } catch {
      login('Code invalide ou expiré.');
      return;
    }
  }
  await load();
}
void init();
