import type { Dashboard, Detail, List, CostRow, DeviceUsage } from '../core/types.js';
import { choose, messages as msg, prefs, tr } from './i18n.js';
import { $, noProjects, safe, val } from './ui.js';
import { cards, frame, settings, signIn, usage, view, visible } from './screens.js';
import { detail, filters, rows, ticketHeader } from './ticket.js';
import { deviceSummary, measures } from './stats.js';
import { addFiles, dropFile, filesOf, forgetFiles, packed, paintFiles } from './joined.js';

const root = $('#root'),
  dialog = $<HTMLDialogElement>('#detail'),
  preferences = $<HTMLDialogElement>('#settings');
let me: Dashboard | undefined,
  requestNo = 0,
  detailNo = 0,
  authNo = 0,
  expiry = 0,
  timeout = 0,
  debounce = 0,
  filtersOpen = false;
let refreshTimer = 0,
  failures = 0;

function syncControls() {
  document.dispatchEvent(new Event('relais:paint'));
}

const messageLine = () =>
  document.querySelector<HTMLElement>('dialog[open] [role=status]') ?? $('#toast');
function notify(text: string) {
  const toast = messageLine();
  toast.hidden = false;
  toast.textContent = text;
  clearTimeout(timeout);
  // The open ticket may be drawn again meanwhile: hide the line shown then.
  timeout = window.setTimeout(() => (messageLine().hidden = toast.hidden = true), 4500);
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
    if (res.status === 401 && me) login(msg.expired());
    const reason =
      res.status === 401
        ? msg.denied()
        : res.status === 404
          ? msg.missing()
          : res.status === 400
            ? body
              ? tr('Réponse refusée. Vérifie le texte.', 'Answer refused. Check the text.')
              : tr('Filtres invalides.', 'Invalid filters.')
            : res.status === 403
              ? tr('Cette décision ne te revient pas.', 'This decision is not yours to take.')
              : res.status === 409
                ? tr(
                    'Le ticket a changé entre-temps. Relis-le.',
                    'The ticket changed meanwhile. Read it again.',
                  )
                : res.status === 415
                  ? tr(
                      'Fichier refusé. Joins une image ou un son MP3, OGG ou WAV.',
                      'File refused. Attach an image, or an MP3, OGG or WAV sound.',
                    )
                  : msg.offline();
    throw new ApiError(res.status, reason);
  }
  return res.json();
}
const errorText = (e: unknown) => (e instanceof ApiError ? e.message : msg.offline());

function drawLogin(warning = '') {
  document.title = tr('Connexion', 'Sign in') + ' · Claude Relais';
  root.innerHTML = signIn(warning);
  syncControls();
  root.setAttribute('aria-busy', 'false');
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('#code'),
      btn = $<HTMLButtonElement>('#login button');
    btn.disabled = true;
    try {
      await api('auth/login', { code: input.value.trim() });
      input.value = '';
      await load();
    } catch (e) {
      if ($('#loginerror')) $('#loginerror').textContent = errorText(e);
      input.select();
    } finally {
      btn.disabled = false;
    }
  };
}
function closeDetail() {
  detailNo++;
  dialog.close();
  dialog.replaceChildren();
}
function login(warning = '') {
  disconnect();
  failures = 0;
  deferred = false;
  authNo++;
  requestNo++;
  clearTimeout(expiry);
  clearTimeout(debounce);
  closeDetail();
  preferences.close();
  preferences.replaceChildren();
  $('#toast').hidden = true;
  me = undefined;
  filtersOpen = false;
  drawLogin(warning);
}

async function openTicket(id: string) {
  const n = ++detailNo;
  if (!me) return;
  const header = ticketHeader(id);
  dialog.innerHTML = header + `<p class="pending" id="ticketTitle">${msg.loading()}</p>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  try {
    if (!/^R-[A-F0-9]{10}$/.test(id)) throw new ApiError(404, msg.missing());
    const data = await api<Detail>('tickets/' + id);
    if (n !== detailNo || !me) return;
    dialog.innerHTML = header + detail(data, me);
    paintFiles(dialog.querySelector<HTMLElement>('.decide'));
  } catch (e) {
    if (n !== detailNo) return;
    dialog.innerHTML = header + `<p class="pending" id="ticketTitle">${safe(errorText(e))}</p>`;
  }
  $('#detail [data-action=close]').focus({ preventScroll: true });
}

function go(changes: Record<string, string>, replace = false) {
  const u = new URL(location.href);
  if (!('offset' in changes) && !('ticket' in changes)) u.searchParams.delete('offset');
  for (const [k, v] of Object.entries(changes)) v ? u.searchParams.set(k, v) : u.searchParams.delete(k);
  history[replace ? 'replaceState' : 'pushState'](null, '', u);
  if ('ticket' in changes) {
    if (changes.ticket) void openTicket(changes.ticket);
    else closeDetail();
    return;
  }
  void render();
}
function reset(changes: Record<string, string> = {}) {
  filtersOpen = false;
  if (val('ticket')) go({ ticket: '' }, true);
  go({
    topic: '',
    workspacePlan: '',
    project: '',
    inbox: '',
    metrics: '',
    projects: '',
    days: '',
    state: '',
    risk: '',
    order: '',
    q: '',
    route: '',
    ...changes,
  });
}

function paint(m: Dashboard, content: string) {
  const focused = document.activeElement as HTMLElement | null;
  const focusKey = focused?.id;
  const caret =
    focused instanceof HTMLInputElement && focused.id === 'search' ? focused.selectionStart : null;
  const current = '.tabs [aria-current]';
  const previous = $(current)?.dataset.action;
  const old = focused?.dataset;
  root.innerHTML = frame(m, content);
  root.setAttribute('aria-busy', 'false');
  const tab = $(current);
  if (previous !== tab.dataset.action) $('main').classList.add('enter-page');
  syncControls();
  if (!preferences.open && !dialog.open) {
    if (focusKey && document.getElementById(focusKey))
      document.getElementById(focusKey)?.focus({ preventScroll: true });
    else if (old?.state !== undefined) $('.states [aria-pressed=true]')?.focus({ preventScroll: true });
    else if (old?.action && ['all', 'inbox', 'metrics', 'projects'].includes(old.action))
      tab.focus({ preventScroll: true });
    if (caret !== null) $<HTMLInputElement>('#search')?.setSelectionRange(caret, caret);
  }
  const state = $('.states [aria-pressed=true]');
  if (state && state.parentElement!.scrollWidth > state.parentElement!.clientWidth)
    state.parentElement!.scrollLeft = Math.max(0, state.offsetLeft - 16);
}

async function render(quiet = false) {
  if (!me) return;
  clearTimeout(debounce);
  const m = me,
    n = ++requestNo,
    page = view();
  const ticket = val('ticket');
  if (!ticket) closeDetail();
  if (!m.projects.length) {
    paint(m, noProjects(m.actor.admin));
    if (ticket) void openTicket(ticket);
    return;
  }
  if (page === 'projects') {
    const projects = visible(m);
    paint(
      m,
      projects.length
        ? cards(projects)
        : `<div class="empty">${tr('Aucun projet dans cet espace.', 'No projects in this space.')}</div>`,
    );
    return;
  }
  const metrics = page === 'metrics';
  const params = new URLSearchParams(location.search);
  params.delete('ticket');
  if (!metrics) params.set('limit', '20');
  const selected = ['risk', 'route', 'order'].some(val);
  paint(m, metrics ? usage() : filters(filtersOpen || selected));
  if (ticket && !quiet) void openTicket(ticket);
  const section = metrics ? $('#metrics') : $('#rows');
  try {
    if (metrics) {
      const [data, device] = await Promise.all([
        api<CostRow[]>('usage?' + params),
        m.deviceUsage ? api<DeviceUsage>('device-usage?' + params).catch(() => undefined) : undefined,
      ]);
      if (n === requestNo)
        section.innerHTML = (m.deviceUsage ? deviceSummary(device) : '') + measures(data, m.projects);
    } else {
      const data = await api<List>('tickets?' + params);
      if (n !== requestNo) return;
      section.innerHTML = rows(data, m);
      if ($('.pages')) {
        $<HTMLButtonElement>('[data-action=prev]').disabled = !data.offset;
        $<HTMLButtonElement>('[data-action=next]').disabled =
          data.offset + data.tickets.length >= data.total;
      }
    }
  } catch (e) {
    if (n === requestNo)
      section.innerHTML = `<div class="empty" role="alert">${safe(errorText(e))}<button class="secondary" data-action="reset">${tr('Réinitialiser la vue', 'Reset view')}</button></div>`;
  } finally {
    section.setAttribute('aria-busy', 'false');
  }
}

let stream: WebSocket | undefined,
  observing = false,
  dirty = false,
  deferred = false;
function disconnect() {
  clearTimeout(refreshTimer);
  const old = stream;
  stream = undefined;
  old?.close();
}
function retry() {
  disconnect();
  if (!me || document.visibilityState === 'hidden') return;
  if (!failures++)
    notify(
      tr(
        'Actualisation suspendue. Reconnexion automatique.',
        'Updates paused. Reconnecting automatically.',
      ),
    );
  refreshTimer = window.setTimeout(watchChanges, Math.min(60000, 500 * 2 ** Math.min(7, failures)));
}
function watchChanges() {
  if (!me || stream || document.visibilityState === 'hidden') return;
  clearTimeout(refreshTimer);
  const link = new URL('/api/live', location.origin);
  link.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  try {
    const ws = (stream = new WebSocket(link));
    ws.onmessage = (e) => {
      if (stream === ws && e.data === 'revoked') login(msg.expired());
      if (stream === ws && (e.data === 'ready' || e.data === 'change')) void observe();
    };
    ws.onclose = (e) => {
      if (stream !== ws) return;
      if (e.code === 4001) login(msg.expired());
      else retry();
    };
  } catch {
    retry();
  }
}
async function observe() {
  dirty = true;
  if (observing) return;
  observing = true;
  try {
    while (dirty && me && document.visibilityState !== 'hidden') {
      dirty = false;
      const m: Dashboard = me;
      const { cursor } = await api<{ cursor: string }>(
        'attention?watch=1&cursor=' + encodeURIComponent(m.cursor ?? ''),
      );
      if (m === me && (cursor !== m.cursor || failures)) await load(true);
      failures = 0;
    }
  } catch {
    retry();
  } finally {
    observing = false;
  }
}
function settle() {
  if (
    !deferred ||
    preferences.open ||
    document.querySelector('[aria-haspopup="listbox"][aria-expanded="true"]')
  )
    return;
  deferred = false;
  void observe();
}
preferences.addEventListener('close', settle);
document.addEventListener('focusout', () => queueMicrotask(settle));
document.addEventListener('click', () => queueMicrotask(settle));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') queueMicrotask(settle);
});
async function load(quiet = false) {
  const version = ++authNo;
  clearTimeout(refreshTimer);
  try {
    const identity = await api<Dashboard>('me?overview=1&live=1');
    if (version !== authNo) return;
    const previous = me;
    const visibleBefore = previous?.projects.map((p) => [p.id, p.role, p.spaces]);
    const rightsChanged =
      JSON.stringify(visibleBefore) !==
      JSON.stringify(identity.projects.map((p) => [p.id, p.role, p.spaces]));
    // Defer cosmetic redraws while a user types or chooses a menu item.
    // A revocation always takes effect, even inside a ticket dialog.
    if (
      quiet &&
      !rightsChanged &&
      (preferences.open ||
        document.querySelector('[aria-haspopup="listbox"][aria-expanded="true"]') ||
        (document.activeElement?.id === 'search' && $<HTMLInputElement>('#search').value !== val('q')))
    ) {
      deferred = true;
      return;
    }
    deferred = false;
    me = identity;
    clearTimeout(expiry);
    expiry = window.setTimeout(() => login(msg.expired()), Math.max(0, me.actor.expires - Date.now()));
    if (preferences.open) preferences.innerHTML = settings(me);
    const keep = quiet && !rightsChanged;
    if (dialog.open && !keep) closeDetail();
    const selected = (document.activeElement as HTMLElement)?.dataset.ticket;
    const scroll = window.scrollY;
    const id = val('ticket'),
      index = detailNo;
    const current =
      keep && id && dialog.open ? api<Detail>('tickets/' + id).catch(() => undefined) : undefined;
    await render(keep);
    if (keep && me === identity) {
      if (current) {
        const data = await current;
        if (index === detailNo && dialog.open && val('ticket') === id && me === identity) {
          const top = dialog.scrollTop;
          const html = data ? ticketHeader(id) + detail(data, identity) : '';
          if (!html) go({ ticket: '' }, true);
          else if (html !== dialog.innerHTML) {
            const opened = Array.from(dialog.querySelectorAll('details')).map((d) => d.open);
            const focused = (document.activeElement as HTMLElement)?.dataset.action;
            const started = draft();
            const said = messageLine();
            dialog.innerHTML = html;
            paintFiles(dialog.querySelector<HTMLElement>('.decide'));
            // A message shown in the ticket outlives the redraw.
            if (!said.hidden && !said.isConnected) {
              const line = messageLine();
              line.textContent = said.textContent;
              line.hidden = false;
            }
            dialog.querySelectorAll('details').forEach((el, k) => (el.open = !!opened[k]));
            dialog.scrollTop = top;
            if (!resume(started))
              dialog
                .querySelector<HTMLElement>('[data-action="' + (focused || 'close') + '"]')
                ?.focus({ preventScroll: true });
          }
        }
      } else if (selected)
        document
          .querySelector<HTMLButtonElement>('[data-ticket="' + CSS.escape(selected) + '"]')
          ?.focus({ preventScroll: true });
      window.scrollTo(0, scroll);
    }
  } catch (e) {
    if (quiet && me) throw e;
    if (version === authNo) login(e instanceof ApiError && e.status === 401 ? '' : msg.offline());
  } finally {
    if (version === authNo) watchChanges();
  }
}
async function copy(value: string, success: string, manual: string) {
  try {
    await navigator.clipboard.writeText(value);
    notify(success);
  } catch {
    notify(manual);
  }
}

const decisionParts = (box: HTMLElement) => ({
  area: box.querySelector('textarea'),
  radios: Array.from(box.querySelectorAll<HTMLInputElement>('input[name=choice]')),
  // The same buttons and the same proposed answers make the same decision.
  same: Array.from(box.querySelectorAll('[data-decide],.options label'), (x) => x.textContent).join(
    '\n',
  ),
});
/** What the person has started in the decision of the open ticket. */
function draft() {
  const box = dialog.querySelector<HTMLElement>('.decide');
  if (!box) return;
  const { area, radios, same } = decisionParts(box);
  const at = document.activeElement;
  return {
    same,
    text: area?.value ?? '',
    picked: radios.findIndex((r) => r.checked),
    focus: at === area ? -2 : radios.indexOf(at as HTMLInputElement),
    caret: [area?.selectionStart ?? 0, area?.selectionEnd ?? 0] as const,
  };
}
/** A live update redraws the ticket. Put the draft back when the decision is unchanged. */
function resume(d: ReturnType<typeof draft>) {
  const box = dialog.querySelector<HTMLElement>('.decide');
  if (!d || !box) return false;
  const { area, radios, same } = decisionParts(box);
  if (same !== d.same) {
    // Another decision: what was chosen for the former one does not go with it.
    forgetFiles(box);
    paintFiles(box);
    return false;
  }
  if (area) area.value = d.text;
  if (radios[d.picked]) radios[d.picked]!.checked = true;
  const target = d.focus === -2 ? area : radios[d.focus];
  target?.focus({ preventScroll: true });
  if (target && target === area) area.setSelectionRange(...d.caret);
  return !!target;
}
/** Settle the decision shown in the open ticket: an answer, a plan, a delivery. */
async function decide(el: HTMLButtonElement) {
  const box = el.closest<HTMLElement>('.decide');
  if (!box || box.dataset.busy) return;
  const id = box.dataset.id!,
    rev = Number(box.dataset.rev);
  const field = box.querySelector('textarea');
  const written = field?.value.trim() ?? '';
  const picked = box.querySelector<HTMLInputElement>('input[name=choice]:checked');
  const kind = el.dataset.decide!;
  const data = (await api<Detail>('tickets/' + id)).ticket;
  // Send the choice as the agent wrote it, whatever the display language.
  const chosen = picked ? data.point?.choices[Number(picked.value)] : undefined;
  const need = (text: string) => {
    notify(text);
    field?.focus();
  };
  let action = kind,
    body: Record<string, unknown>;
  if (kind === 'answer') {
    if (!written && !chosen)
      return need(tr('Choisis une réponse ou écris-la.', 'Pick an answer or write one.'));
    body = { text: written || chosen, resume: true };
  } else if (kind === 'plan') {
    action = 'answer';
    body = { text: written || tr('Plan approuvé', 'Plan approved'), approve: true, resume: true };
  } else if (kind === 'refuse') {
    if (!written)
      return need(tr('Dis ce qui ne va pas dans le plan.', 'Say what is wrong with the plan.'));
    action = 'answer';
    body = { text: written, approve: false };
  } else if (kind === 'approve') {
    body = { sha: box.dataset.sha };
  } else if (kind === 'launch') {
    body = {};
  } else {
    if (!written)
      return need(tr('Décris la correction attendue.', 'Describe the correction you expect.'));
    body = { text: written, resume: true };
  }
  box.dataset.busy = '1';
  let said: string, kept: ReturnType<typeof draft>;
  try {
    const files: number[] = [];
    for (const file of kind === 'answer' || kind === 'correct' ? filesOf(box) : []) {
      const ready = await packed(file);
      if (!ready)
        throw new ApiError(
          413,
          tr('Fichier trop lourd, 1 Mo au plus : ', 'File too large, 1 MB at most: ') + file.name,
        );
      files.push((await api<{ n: number }>('tickets/' + id + '/files', ready)).n);
    }
    if (files.length) body.files = files;
    await api('tickets/' + id + '/' + action, { ...body, rev });
    said =
      kind === 'approve'
        ? 'report' in box.dataset
          ? tr('Rapport approuvé.', 'Report approved.')
          : tr('Livraison approuvée.', 'Delivery approved.')
        : kind === 'correct'
          ? tr('Correction demandée.', 'Correction requested.')
          : kind === 'answer'
            ? tr('Réponse envoyée.', 'Answer sent.')
            : kind === 'launch'
              ? tr('Reprise demandée.', 'Resumption requested.')
              : tr('Décision enregistrée.', 'Decision saved.');
    forgetFiles(box);
  } catch (e) {
    said = errorText(e);
    kept = draft();
  }
  // The ticket is drawn again first: its message line is part of it.
  await openTicket(id);
  // What was written is not lost with a failed request.
  resume(kept);
  await load(true);
  notify(said);
}
document.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!el) return;
  const d = el.dataset;
  if (d.decide) return decide(el);
  const form = el.closest<HTMLElement>('.decide');
  if (form && d.unjoin) return dropFile(form, Number(d.unjoin));
  if (d.cost) reset({ project: d.cost, route: d.route ?? '', days: val('days') });
  if (d.project) reset({ project: d.project });
  if (d.inbox) reset({ project: d.inbox, inbox: '1' });
  if (d.topic) reset({ topic: d.topic, inbox: val('inbox') });
  if (d.workspacePlan) reset({ workspacePlan: d.workspacePlan });
  if (d.ticket) go({ ticket: d.ticket });
  if (d.state !== undefined) go({ state: d.state });
  const offset = Number(val('offset')) || 0;
  switch (d.action) {
    case 'settings':
      preferences.innerHTML = settings(me);
      preferences.showModal();
      syncControls();
      break;
    case 'dismiss':
      preferences.close();
      break;
    case 'logout':
      try {
        await api('auth/logout', {});
        history.replaceState(null, '', '/');
        login();
      } catch {
        if (me) notify(tr('Déconnexion impossible. Réessayez.', 'Could not sign out. Try again.'));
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
    case 'projects':
      reset({ projects: '1' });
      break;
    case 'metrics':
      reset({ metrics: '1', project: val('project'), days: val('days') });
      break;
    case 'filters':
      filtersOpen = $('#filters').hidden;
      $('#filters').hidden = !filtersOpen;
      $('#filters').classList.toggle('enter-part', filtersOpen);
      el.setAttribute('aria-expanded', String(filtersOpen));
      break;
    case 'clear':
      reset({ inbox: val('inbox'), project: val('project') });
      break;
    case 'period':
      go({ days: '' });
      break;
    case 'unlink':
      go({ topic: '', workspacePlan: '' });
      break;
    case 'next':
    case 'prev':
      go({ offset: String(Math.max(0, offset + (d.action === 'next' ? 20 : -20))) });
      $('.tools')?.scrollIntoView({ block: 'nearest' });
      break;
    case 'refresh':
      await load();
      break;
    case 'close':
      go({ ticket: '' });
      break;
    case 'copy':
      await copy(
        location.href,
        tr('Lien copié', 'Link copied'),
        tr('Copiez l’adresse de cette page.', 'Copy the address of this page.'),
      );
      break;
    case 'copyCommand':
      await copy(
        el.parentElement!.querySelector('code')!.textContent!,
        tr('Commande copiée', 'Command copied'),
        tr('Sélectionnez et copiez la commande.', 'Select and copy the command.'),
      );
      break;
    case 'copyMessage':
      await copy(
        el.parentElement!.querySelector('span')!.textContent!,
        tr('Message copié', 'Message copied'),
        tr('Sélectionnez et copiez le message.', 'Select and copy the message.'),
      );
      break;
  }
});
preferences.addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  choose(input.name, input.value);
  if (input.name !== 'lang') return;
  updateLanguage();
});
window.addEventListener('languagechange', () => {
  if (prefs.lang === 'system') updateLanguage();
});
function updateLanguage() {
  if (preferences.open) {
    preferences.innerHTML = settings(me);
    $('#settings [name=lang]:checked').focus();
  }
  if (me) void render();
  else {
    const code = $<HTMLInputElement>('#code')?.value ?? '';
    drawLogin();
    $<HTMLInputElement>('#code').value = code;
  }
}
document.addEventListener('change', (e) => {
  const picker = e.target as HTMLInputElement;
  const form = picker.closest<HTMLElement>('.decide');
  if (form && picker.type === 'file') {
    const all = addFiles(form, Array.from(picker.files ?? []));
    picker.value = '';
    if (!all) notify(tr('Sept fichiers au plus.', 'Seven files at most.'));
    return;
  }
  const target = e.target as HTMLSelectElement,
    k = target.dataset.filter;
  if (k === 'space')
    reset({
      space: target.value,
      metrics: val('metrics'),
      projects: val('projects'),
      inbox: val('inbox'),
      days: val('metrics') ? val('days') : '',
    });
  else if (k) go({ [k]: target.value });
});
document.addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement;
  if (target.id === 'search' && !(e as InputEvent).isComposing) {
    clearTimeout(debounce);
    debounce = window.setTimeout(() => go({ q: target.value }, true), 260);
  }
});
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  go({ ticket: '' });
});
for (const surface of [dialog, preferences]) {
  surface.addEventListener('click', (e) => {
    if (e.target !== surface) return;
    const { left, right, top, bottom } = surface.getBoundingClientRect();
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) {
      if (surface === dialog) go({ ticket: '' });
      else preferences.close();
    }
  });
}
document.addEventListener('keydown', (e) => {
  if (!me || dialog.open || preferences.open || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === '/' && !(e.target instanceof HTMLInputElement) && $('#search')) {
    e.preventDefault();
    $('#search').focus();
  }
});
window.addEventListener('popstate', () => {
  preferences.close();
  if (me) void render();
});
document.addEventListener('visibilitychange', () => {
  if (me && document.visibilityState === 'visible') watchChanges();
  else disconnect();
});
window.addEventListener('pagehide', disconnect);
window.addEventListener('pageshow', (e) => {
  if (e.persisted && me) void load();
});
async function init() {
  const code = new URLSearchParams(location.hash.slice(1)).get('code');
  if (code) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      await api('auth/login', { code });
    } catch (e) {
      login(errorText(e));
      return;
    }
  }
  await load();
}
void init();
