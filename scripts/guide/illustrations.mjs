import { icon, esc } from './kit.mjs';

export const mark = '<span class="brandMark" aria-hidden="true"></span>';
export function machine(kind) {
  const shape = { database: 'layers', terminal: 'terminal', cloud: 'cloud' }[kind];
  return `<span class="machine tile-${kind}">${icon(shape, 34)}</span>`;
}

// This van, its moving wheels and the passing scenery share a road line.
export const van = `<svg class="van" viewBox="0 0 220 204" aria-hidden="true" fill="none">
  <rect width="220" height="204" rx="19" fill="#ddd6ff"/>
  <circle cx="153" cy="58" r="36" fill="#fff4b1"/>
  <g class="clouds" fill="#fffaf5">
    <path d="M24 50c-1-8 7-14 16-11a16 16 0 0 1 31 1q14-3 15 10Z"/>
    <path d="M125 74c2-9 10-10 15-8 6-16 23-11 24 0q13-4 14 8Z"/>
  </g>
  <g class="street">
    <path d="M-50 151V95H14V76H43V111H65V91H88V121H112V85h20v42h37V92h29v19h20V79h40v72Z" fill="#b5a8eb"/>
    <path d="M-22 151v-31h34v8h21v-24h25v22h117v-15h14v11h50v29Z" fill="#9a87da"/>
    <path d="M23 90h11m-11 9h11m13 16h4m125-11h14m-14-6h14m-114 6h6" stroke="#ded8ff" stroke-width="4"/>
  </g>
  <path d="M0 147h220v38q0 19-19 19H19Q0 204 0 185Z" fill="#f3edff"/>
  <path class="road" d="M-60 178H300" stroke="#b09ce1" stroke-width="4" stroke-linecap="round" stroke-dasharray="27 23"/>
  <g class="parcel-van">
    <ellipse cx="113" cy="163" rx="86" ry="5" fill="#413362" opacity=".18"/>
    <g class="chassis">
      <path d="M34 146V80a9 9 0 0 1 9-9h80a8 8 0 0 1 8 8v67" fill="#fc6c3e"/>
      <path d="M35 83V79a7 7 0 0 1 7-7h80" stroke="#ffac85" stroke-width="3" stroke-linecap="round"/>
      <path d="M130 90h24q9 0 14 9l13 22h7q6 0 6 6v20h-64Z" fill="#fff9ee"/>
      <path d="M142 99h13q3 0 6 5l9 15h-28Z" fill="#392f56"/>
      <path d="m148 99.5 9 19h-7l-7-15v-4Z" fill="#816bb2"/>
      <rect x="187" y="126" width="7" height="8" rx="2" fill="#f2bc50"/>
      <path d="M142 125h7" stroke="#312443" stroke-width="3" stroke-linecap="round"/>
      <rect x="30" y="141" width="167" height="10" rx="4" fill="#362c48"/>
      <rect x="30" y="127" width="7" height="9" rx="2" fill="#fff5a4"/>
      <path d="M94 88 114 99v23l-20 11-21-11V99Z" fill="#fff6e3"/>
      <path d="m74 99 20 11 19-11m-19 11v22m-10-38 20 11v9" stroke="#fc6c3e" stroke-width="3" stroke-linejoin="round"/>
      <path d="M65 105H50m15 8H44m21 8h-8" stroke="#ffefa8" stroke-width="3" stroke-linecap="round"/>
    </g>
    ${[63, 164].map((x) => `<g transform="translate(${x} 149)"><g class="wheel"><circle r="16" fill="#272036"/><circle r="8" fill="#fbf8ff"/><circle r="4" fill="#ad9ed9"/><path d="M-10-6a12 12 0 0 1 11-6" stroke="#615776" stroke-width="2" stroke-linecap="round"/></g></g>`).join('')}
  </g>
  <g class="glints" fill="#fff">
    <path d="m110 20 3 10 9 3-9 3-3 10-3-10-9-3 9-3ZM17 101l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>
    <path d="m192 67 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>
  </g>
</svg>`;

export const portrait = `<svg class="lea" viewBox="0 0 64 64" aria-hidden="true">
  <circle cx="32" cy="32" r="32" fill="#ffd7a3"/>
  <path fill="#35233e" d="M16 19c-6-4-3-15 6-14 3 0 5 1 7 4 14-3 24 6 24 20l5 18q-6 10-25 11-17 1-26-10l5-17q0-7 4-12Z"/>
  <path fill="#7d61de" d="M10 55q6-10 21-10t23 10q-21 18-44 0"/>
  <path fill="#e08967" d="M26 40v7q0 7 6 7t6-7v-7Z"/>
  <path fill="#ffb88d" d="M19 26v-4q12-1 16-9 4 8 10 10v4q7-2 4 6l-4 2Q43 46 32 46 21 46 19 35q-7-2-4-7 1-2 4-2"/>
  <path d="M29 38q3 3 6 0" fill="none" stroke="#763d3f" stroke-linecap="round" stroke-width="1.7"/>
  <g fill="none" stroke="#35233e" stroke-width="2.1">
   <circle cx="25" cy="29" r="6"/><circle cx="39" cy="29" r="6"/><path d="M31 28h2m-14-1-3-1m29 1 3-1"/>
  </g>
  <g class="blink" fill="#35233e"><circle cx="26" cy="29" r="1.5"/><circle cx="40" cy="29" r="1.5"/></g>
  <circle cx="17.5" cy="36" r="2" fill="#ffe280"/><circle cx="46.5" cy="36" r="2" fill="#ffe280"/>
  <path d="M13 29Q15 9 32 9t19 20" fill="none" stroke="#a995ff" stroke-width="3"/>
  <g fill="#8e74ee"><rect x="10" y="25" width="6" height="13" rx="3"/><rect x="48" y="25" width="6" height="13" rx="3"/></g>
</svg>`;

// The first frame doubles as a diagram. Each glyph has its own caption,
// so the two paths still read in a screenshot or with motion disabled.
const terminal = `<g stroke-linejoin="round">
 <rect x="3" y="11" width="58" height="44" rx="9" fill="#8061d1"/>
 <rect x="3" y="7" width="58" height="44" rx="9" fill="#c6b6ff"/>
 <path d="M3 19h58v23q0 9-9 9H12q-9 0-9-9Z" fill="#493579"/>
 <g fill="#493579"><circle cx="12" cy="13" r="2"/><circle cx="19" cy="13" r="2"/><circle cx="26" cy="13" r="2"/></g>
 <path d="m18 27 8 8-8 8" stroke="#fff9fc" stroke-width="4" stroke-linecap="round"/>
 <path class="caret" d="M32 43h12" stroke="#93f0bd" stroke-width="4" stroke-linecap="round"/>
</g>`;
const sheet = `<path fill="#fff1d2" d="M8 11q0-6 6-6h23l12 12v35q0 6-6 6H14q-6 0-6-6Z"/>
 <path fill="#f3ba5a" d="M37 5v8q0 4 4 4h8"/>
 <g stroke-width="3" stroke-linecap="round"><path d="M16 18h10M16 24h21M16 45h15" stroke="#94785f"/>
 <path class="ink-line" d="M16 32h11m5 0h8M16 38h16" stroke="#19694f"/></g>`;
const edited =
  sheet +
  `<g class="pencil">
 <path fill="#ffa860" d="m29 51 20-25 9 7-21 25-11 3Z"/>
 <path fill="#ff7552" d="m49 26 3-4q2-2 4 0l5 4q2 2 0 4l-3 3Z"/>
 <path fill="#fae2c6" d="m29 51 8 7-11 3Z"/><path fill="#3c2955" d="m28 56 4 3-6 2Z"/>
 <path stroke="#fff8d9" stroke-width="3" d="m48 28 8 6"/>
 </g>`;
const copy = `<g transform="translate(-1 4) scale(.93)">${sheet}</g>
  <g class="copy-out">
    <path d="M19 9a5 5 0 0 1 5-5h22l12 12v30a6 6 0 0 1-6 6H25a6 6 0 0 1-6-6Z" fill="#ff9168"/>
    <path d="M46 4v8q0 4 4 4h8" fill="#ffcb9c"/>
    <g stroke="#582942" stroke-width="3"><circle cx="31" cy="19" r="3.3"/><circle cx="46" cy="23" r="3.3"/><circle cx="31" cy="41" r="3.3"/>
    <path d="M31 22v15c0-7 15-2 15-11"/></g>
  </g>`;
const stub = `<g class="stub" transform="rotate(-8,32,32)">
 <path d="M5 18q0-5 5-5h44q5 0 5 5v9a5 5 0 0 0 0 10v9q0 5-5 5H10q-5 0-5-5v-9a5 5 0 0 0 0-10Z" fill="#ffb16e"/>
 <path stroke="#914636" stroke-dasharray="3 4" stroke-width="2" d="M43 14v36"/>
 <path d="M15 24h20m-20 8h13m-13 8h17" stroke="#71344a" stroke-width="3.6" stroke-linecap="round"/>
 </g>`;
const symbol = (art) => `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">${art}</svg>`;
const stop = (art, label) => `<div class="waypoint"><span>${art}</span><b>${esc(label)}</b></div>`;
const flow = (...items) =>
  `<div class="mini-flow">${items.join(`<div class="pathway"><em></em>${icon('right', 15)}</div>`)}</div>`;
export function routes(l) {
  return [
    flow(stop(symbol(terminal), 'Claude'), stop(symbol(edited), l('Dossier de Léa', 'Léa’s folder'))),
    flow(
      stop(mark, 'Relais'),
      stop(symbol(stub), 'Ticket'),
      stop(symbol(copy), l('Copie Git', 'Git copy')),
    ),
  ];
}

const timed = (ms) => (ms ? ` data-at="${ms}"` : '');
export const badge = (shape) => (shape === 'brand' ? mark : icon(shape, 18));
export function panel(heading, body, { style = '', shape = 'terminal', hint = '' } = {}) {
  return `<div class="film-pane ${style}">
    <div class="window-head">${badge(shape)}<b>${esc(heading)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</div>
    <div class="window-body">${body}</div>
  </div>`;
}
export function duet(left, right, direction = '', shape = 'tickets', at = 1700) {
  const way = direction
    ? `<div class="courier ${direction}">${icon('arrow')}<i data-at="${at}">${icon(shape, 17)}</i></div>`
    : '';
  return `<div class="duet${way ? ' linked' : ''}">${left}${way}${right}</div>`;
}
export const statement = (words, ms = 0, style = '') =>
  `<div class="statement ${style}"${timed(ms)}>${esc(words)}</div>`;
export const line = (shape, label, value = '', ms = 0, style = '') =>
  `<div class="result-row ${style}"${timed(ms)}>${icon(shape, 16)}<span>${esc(label)}</span>${value ? `<b>${esc(value)}</b>` : ''}</div>`;
export const chat = (words, ms = 0, speaker = 'Relais', style = '') =>
  `<div class="speech ${style}"${timed(ms)}><b>${esc(speaker)}</b><span>${esc(words)}</span></div>`;
export const reply = (words, ms) =>
  `<div class="speech movie-answer"${timed(ms)}><b>Léa</b><span data-utterance="reply">${esc(words)}</span></div>`;
export const terminalChat = (l, prompt, space = false) => `<div class="session-launch">
  <div class="run"><b>❯</b><code data-type="650,2200">claude-relais</code>${icon('enter', 16)}</div>
  <div class="launched" data-at="2900">${mark}${space ? 'Studio' : l('Boutique', 'Shop')} · ${l('Orchestrateur', 'Orchestrator')}</div>
  <div class="compose" data-at="3600"><b>❯</b><span data-type="4000,10200">${esc(prompt)}</span></div>
  <div class="submitted" data-at="10800">${icon('enter', 16)}${l('Léa envoie son message', 'Léa sends her message')}</div>
  <div class="ack" data-at="12100">${icon('check', 16)}${l('Message reçu par Relais', 'Relais received her message')}</div>
</div>`;
export const patch = (from, to, at = 2400) =>
  `<div class="changes"><div class="removed"><b>−</b><code>${esc(from)}</code></div>
    <div class="added"${timed(at)}><b>+</b><code>${esc(to)}</code></div></div>`;
export const fileName = (file, meta = '') => line('terminal', file, meta, 0, 'filename');
export const seal = (message, at, shape = 'check') => line(shape, message, '', at, 'seal');
export const pass = (label, cost, ms) =>
  `<div class="test-line"${timed(ms)}><span>${esc(label)}</span><b>${esc(cost)}</b><i class="pass">${icon('check', 16)}</i></div>`;
export const sample = (example, ms) =>
  `<div class="sample"${timed(ms)}><code>${esc(example)}</code></div>`;

export const command = (cmd, ms = 0) =>
  `<div class="run"${timed(ms)}><b>❯</b><code>${esc(cmd)}</code></div>`;
export const docket = (title, rows, at = 0) =>
  `<div class="docket"${timed(at)}>${line('tickets', title, '', 0, 'stub-head')}${rows}</div>`;
export const receipt = (l, free = false, before = false) => {
  const money = (n) => l(n + ' €', '$' + n);
  const corrected = (from, to, ms) =>
    `<span class="changed-price"><del>${esc(from)}</del><b data-at="${ms}">${esc(to)}</b></span>`;
  return `<div class="invoice ${before ? 'original' : 'fixed'}">${van}<div class="receipt-paper">
    <div class="bill-row">${l('Articles', 'Items')}<b>${money(50)}</b></div>
    <div class="bill-row">${l('Port', 'Shipping')}${before ? `<b>${money(5)}</b>` : corrected(money(5), free ? l('Offert', 'Free') : money(0), 1500)}</div>
    <div class="bill-row sum">Total${before ? `<b>${money(55)}</b>` : corrected(money(55), money(50), 3500)}</div>
  </div></div>`;
};
