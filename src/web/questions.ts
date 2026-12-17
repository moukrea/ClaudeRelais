import type { Signal, Question } from '../core/types.js';
import { $, brand, button, safe } from './ui.js';
import { icon as i } from './icons.js';
import { tr as l, choose, messages } from './i18n.js';
import { settings } from './screens.js';

type Item = Signal & { question: Question };
type Draft = { choice?: number; text: string };
const root = $('#root'),
  prefs = $<HTMLDialogElement>('#settings'),
  toast = $('#toast');
let rows: Item[] = [],
  selected = '',
  sending = '',
  status: 'linking' | 'offline' | 'online' | 'closed' = 'linking';
let token = new URLSearchParams(location.hash.slice(1)).get('join') ?? '';
history.replaceState(null, '', '/');
let socket: WebSocket | undefined,
  timer = 0,
  failures = 0,
  hidden = false;
const drafts = new Map<string, Draft>();
// What a question shows is built once: a repaint must not reload an image or
// interrupt a sound.
let mediaKey = '';
const shown = new Map<string, HTMLElement>();
function media(r: Item) {
  const list = r.question.media ?? [];
  if (!list.length || !mediaKey) return undefined;
  let node = shown.get(key(r));
  if (node) return node;
  node = document.createElement('div');
  node.className = 'q-media';
  for (const m of list) {
    const url = `/media/${mediaKey}/${r.id}/${m.n}`;
    if (m.type.startsWith('image/')) {
      const link = document.createElement('a'),
        image = new Image();
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      image.src = url;
      image.alt = m.name;
      link.append(image);
      node.append(link);
    } else {
      const sound = document.createElement('audio');
      sound.controls = true;
      sound.preload = 'metadata';
      sound.src = url;
      sound.setAttribute('aria-label', m.name);
      node.append(sound);
    }
  }
  shown.set(key(r), node);
  return node;
}
const key = (r: Item) => r.id + '/' + r.rev;
const current = () => rows.find((r) => key(r) === selected);
function draft() {
  if (!drafts.has(selected)) drafts.set(selected, { text: '' });
  return drafts.get(selected)!;
}
function notify(text: string) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (toast.hidden = true), 5500);
}
function options(q: Question) {
  const n = draft();
  const labels = [...q.choices, l('Écrire une autre réponse', 'Write a different answer')];
  return (
    labels
      .map((text, k) => {
        const custom = k === q.choices.length,
          active = n.choice === k;
        return `<label class="q-choice"><input type="radio" name="answer" value="${k}" ${active ? 'checked' : ''} />
    <span class="q-label"><span class="q-number">${custom ? '…' : k + 1}</span><span>${safe(text)}</span><span class="q-tick">${i('check', 16)}</span></span></label>`;
      })
      .join('') +
    `<textarea id="custom" maxlength="12000" autocomplete="off" rows="3" aria-label="${l('Ta réponse', 'Your answer')}" placeholder="${l('Ta réponse…', 'Your answer…')}" ${n.choice === q.choices.length ? '' : 'hidden'}>${safe(n.text)}</textarea>`
  );
}
function question(r: Item) {
  const q = r.question,
    auto = q.own && q.managed;
  // The first paragraph is the question. What follows reads as its context.
  const cut = q.text.indexOf('\n\n');
  const head = cut < 0 ? q.text : q.text.slice(0, cut),
    more = cut < 0 ? '' : q.text.slice(cut + 2).trim();
  const place = safe(q.machine);
  const target = auto
    ? l(
        `Reprise sur <b>${place}</b> après vérification du projet et du budget restant.`,
        `Resumes on <b>${place}</b> after checking the project and remaining budget.`,
      )
    : q.own
      ? l(
          'La réponse sera enregistrée. Ce travail demande une reprise manuelle.',
          'Your answer is saved for manual resumption.',
        )
      : l(
          `Réponse transmise à <b>${safe(q.owner)}</b>. Seul le titulaire peut relancer ce travail.`,
          `Answer sent to <b>${safe(q.owner)}</b>. Only the holder can restart this work.`,
        );
  return `<section class="q-card card enter-part" aria-labelledby="question">
    <div class="q-meta"><span>${i('box', 16)} ${safe(r.project)}</span><span>${safe(r.topic === 'General' ? r.title : r.topic)}</span><code>${safe(r.id)}</code></div>
    <h2 id="question" ${head.length > 280 ? 'class="long"' : ''}>${safe(head)}</h2>${more ? `<p class="q-more">${safe(more)}</p>` : ''}<div id="shown" hidden></div>
    ${q.recommendation ? `<div class="q-hint">${i('bolt', 17)}<div><b>${l('Conseil de l’agent', 'Agent recommendation')}</b><p>${safe(q.recommendation)}</p></div></div>` : ''}
    <form id="answerForm"><fieldset ${sending || status !== 'online' ? 'disabled' : ''}>
      <legend>${l('Ta réponse', 'Your answer')}</legend>${options(q)}
    </fieldset>
    <div class="q-actions"><p>${i('terminal', 17)}<span>${target}</span></p>
    <button class="primary" type="submit" disabled>${sending ? l('Envoi…', 'Sending…') : auto ? l('Répondre et reprendre', 'Reply and resume') : l('Envoyer la réponse', 'Send answer')}${i('arrow', 17)}</button></div></form>
  </section>`;
}
function enable() {
  const item = current();
  if (!item || !$('#answerForm')) return;
  const q = item.question,
    n = draft();
  $<HTMLButtonElement>('#answerForm .primary').disabled =
    !!sending ||
    status !== 'online' ||
    n.choice === undefined ||
    (n.choice === q.choices.length && !n.text.trim());
}
function empty() {
  const connected = status === 'online',
    closed = status === 'closed';
  return `<div class="q-empty card enter-part" role="status"><span>${i(connected ? 'check' : closed ? 'lock' : 'pulse', 26)}</span>
    <h2>${connected ? l('Tout est à jour', 'All caught up') : closed ? l('Fenêtre déconnectée', 'Window disconnected') : l('Connexion en cours…', 'Connecting…')}</h2>
    <p>${connected ? l('Les prochaines questions apparaîtront ici. Tu peux reprendre ton travail.', 'New questions will appear here. You can get back to work.') : closed ? l('Cette fenêtre n’a plus accès aux questions. Tu peux la fermer.', 'This window no longer has access to questions. You can close it.') : l('Les questions reviendront dès que la connexion sera rétablie.', 'Questions will return as soon as the connection is restored.')}</p></div>`;
}
function paint() {
  const prev = document.activeElement,
    focus = prev instanceof HTMLTextAreaElement;
  const range = focus ? [prev.selectionStart, prev.selectionEnd] : undefined;
  const old = prev instanceof HTMLInputElement && prev.name === 'answer' ? prev.value : undefined;
  const selectedTab = prev instanceof HTMLButtonElement ? prev.dataset.q : undefined;
  const r = current();
  const live = status === 'online';
  document.title = (rows.length ? '(' + rows.length + ') ' : '') + 'Questions · Claude Relais';
  root.innerHTML = `<header class="bar">${brand}<div class="bar-end">
    <span class="pill" data-tip="${l('Les questions arrivent sans appel à Claude', 'No Claude calls to receive questions')}"><b class="lamp ${live ? '' : 'q-down'}"></b>${live ? l('En direct', 'Live') : status === 'closed' ? l('Fermé', 'Closed') : l('Connexion', 'Connecting')}</span>
    ${button(messages.settings(), 'settings', 'settings')}</div></header>
    <main class="q-main"><div class="q-heading"><h1>Questions</h1><span class="q-total" aria-live="polite">${rows.length}</span></div>
    <div class="q-layout ${r ? '' : 'q-none'}">${
      r
        ? `<nav aria-label="${l('Questions en attente', 'Pending questions')}">
      ${rows.map((a) => `<button data-q="${key(a)}" ${key(a) === selected ? 'aria-current="true"' : ''}><span class="q-kind">${i('point', 15)} ${safe(a.project)} <span>${a.question.audience === 'manager' ? l('Produit', 'Product') : l('Technique', 'Technical')}</span></span><strong>${safe(a.title)}</strong><small>${safe(a.topic === 'General' ? a.id : a.topic)}</small></button>`).join('')}
      </nav>${question(r)}`
        : empty()
    }</div></main>`;
  const attached = r && media(r);
  if (attached) $('#shown')?.replaceWith(attached);
  enable();
  if (focus && range && $('#custom') && !$('#custom').hidden) {
    const area = $<HTMLTextAreaElement>('#custom');
    area.focus({ preventScroll: true });
    area.setSelectionRange(range[0]!, range[1]!);
  } else if (old !== undefined)
    document
      .querySelector<HTMLInputElement>('input[name=answer]:checked')
      ?.focus({ preventScroll: true });
  if (selectedTab)
    document.querySelector<HTMLButtonElement>('[data-q][aria-current]')?.focus({ preventScroll: true });
  document.dispatchEvent(new Event('relais:paint'));
}
function update(next: Item[], online: boolean) {
  status = online ? 'online' : 'offline';
  rows = online ? next : [];
  if (!current()) selected = rows[0] ? key(rows[0]) : '';
  if (online) for (const k of drafts.keys()) if (!rows.some((r) => key(r) === k)) drafts.delete(k);
  if (online) for (const k of shown.keys()) if (!rows.some((r) => key(r) === k)) shown.delete(k);
  paint();
}
function ended() {
  token = '';
  sending = '';
  status = 'closed';
  rows = [];
  selected = '';
  drafts.clear();
  paint();
}
function connect() {
  if (hidden) return;
  if (!token) {
    ended();
    return;
  }
  const link = new URL('/answers', location.origin);
  link.protocol = 'ws:';
  const ws = (socket = new WebSocket(link));
  ws.onopen = () => ws.send(JSON.stringify({ type: 'join', key: token }));
  ws.onmessage = (e) => {
    if (socket !== ws) return;
    const frame = JSON.parse(e.data);
    if (frame.type === 'welcome') {
      if (mediaKey !== frame.media) shown.clear();
      mediaKey = frame.media ?? '';
      token = frame.resume;
      failures = 0;
    }
    if (frame.type === 'state') update(frame.rows, frame.online);
    if (frame.type === 'answered') {
      sending = '';
      update(
        rows.filter((r) => r.id !== frame.id || r.rev !== frame.rev),
        true,
      );
      notify(
        frame.requested
          ? l(
              'Réponse enregistrée. Reprise demandée sur le poste d’origine.',
              'Answer saved. Resumption requested on the original device.',
            )
          : l('Réponse enregistrée.', 'Answer saved.'),
      );
    }
    if (frame.type === 'failed') {
      sending = '';
      enable();
      paint();
      notify(
        frame.status === 409
          ? l(
              'La question a changé ou a déjà reçu une réponse.',
              'This question changed or was already answered.',
            )
          : frame.status === 403
            ? l('Tu ne peux plus répondre à cette question.', 'You can no longer answer this question.')
            : l(
                'Réponse non confirmée. Vérifie le ticket avant de réessayer.',
                'Answer unconfirmed. Check the ticket before trying again.',
              ),
      );
    }
  };
  ws.onclose = (e) => {
    if (hidden || socket !== ws) return;
    sending = '';
    if (e.code === 4001 || ++failures > 5) {
      ended();
      return;
    }
    update([], false);
    window.setTimeout(connect, Math.min(8000, 400 * 2 ** failures));
  };
}
root.addEventListener('change', (e) => {
  const field = e.target;
  const item = current();
  if (!item || !(field instanceof HTMLInputElement) || field.name !== 'answer') return;
  const n = draft();
  n.choice = Number(field.value);
  const custom = $<HTMLTextAreaElement>('#custom');
  custom.hidden = n.choice !== item.question.choices.length;
  if (!custom.hidden) {
    custom.focus();
    // WebKit can return focus to the radio after the label's default action.
    // Preserve the keyboard on mobile, and respect a move to another control.
    requestAnimationFrame(() => {
      if (item !== current() || prefs.open || !field.checked) return;
      if (document.activeElement === field || document.activeElement === document.body) {
        const area = $<HTMLTextAreaElement>('#custom');
        if (area && !area.hidden) area.focus();
      }
    });
  }
  enable();
});
root.addEventListener('input', (e) => {
  if (e.target instanceof HTMLTextAreaElement) {
    draft().text = e.target.value;
    enable();
  }
});
root.addEventListener('submit', (e) => {
  e.preventDefault();
  const r = current();
  if (!r || sending || status !== 'online' || socket?.readyState !== WebSocket.OPEN) return;
  const n = draft(),
    custom = n.choice === r.question.choices.length;
  if (n.choice === undefined || (custom && !n.text.trim())) return;
  sending = key(r);
  socket.send(
    JSON.stringify({
      type: 'answer',
      id: r.id,
      rev: r.rev,
      ...(custom ? { text: n.text.trim() } : { choice: n.choice }),
    }),
  );
  paint();
});
root.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest('button');
  if (target?.dataset.q && !sending) {
    selected = target.dataset.q;
    paint();
  }
  if (target?.dataset.action === 'settings') {
    prefs.innerHTML = settings();
    prefs.showModal();
    document.dispatchEvent(new Event('relais:paint'));
  }
});
prefs.addEventListener('change', (e) => {
  if (e.target instanceof HTMLInputElement) {
    const { name, value } = e.target;
    choose(name, value);
    paint();
    prefs.innerHTML = settings();
    prefs
      .querySelector<HTMLInputElement>('input[name="' + name + '"]:checked')
      ?.focus({ preventScroll: true });
    document.dispatchEvent(new Event('relais:paint'));
  }
});
prefs.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('[data-action=dismiss]') || e.target === prefs) prefs.close();
});
window.addEventListener('languagechange', paint);
window.addEventListener('pagehide', () => {
  hidden = true;
  socket?.close();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    hidden = false;
    connect();
  }
});
paint();
connect();
