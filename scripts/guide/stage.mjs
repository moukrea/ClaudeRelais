// Small visual primitives for the two connected stories. All timings are offsets
// on the player's clock. The settled frame must still explain the whole shot.
import { icon, esc } from './kit.mjs';
import { mark, portrait } from './illustrations.mjs';

export const ink = (name, size = 17) => (name === 'brand' ? mark : icon(name, size));
export const cue = (ms, body, style = '') => `<div class="cue ${style}" data-at="${ms}">${body}</div>`;
export const type = (text, start, end) => `<span data-type="${start},${end}">${esc(text)}</span>`;
export const flag = (shape, label, shade = '') =>
  `<span class="flag ${shade}">${ink(shape)}${esc(label)}</span>`;
export const row = (shape, label, value = '', shade = '', at = 0) =>
  cue(
    at,
    `${ink(shape)}<span>${esc(label)}</span>${value ? `<b>${esc(value)}</b>` : ''}`,
    'f-row ' + shade,
  );
export const waiting = (label) =>
  `<div class="f-waiting">${ink('pulse', 20)}<span>${esc(label)}</span></div>`;
export const tile = (style, head, body) =>
  `<section class="tile ${style}"><div class="tile-head">${head}</div><div class="tile-body">${body}</div></section>`;
export const pair = (first, second, style = '') =>
  `<div class="f-pair ${style}">${first}${second}</div>`;
export const lea = (speech, from = 500, to = 4900) =>
  `<div class="lea-says" data-at="1100">${portrait}<div><b>Léa · Claude Code</b><div>${type(speech, from, to)}</div></div></div>`;
export const exchange = (
  left,
  via,
  right,
  at = 1000,
) => `<div class="f-wire" data-tween="${at},${at + 1900}">
    <b>${esc(left)}</b><div class="f-track"><i></i><span>${ink('tickets', 15)}${esc(via)}</span></div><b>${esc(right)}</b>
  </div>`;
export const digits = (value, start, end, lang) =>
  `<b data-tween="${start},${end}" data-count="${value}">${value.toLocaleString(lang)}</b>`;
export const shot = (id, label, stamp, title, art, fact, caption, description) => ({
  id,
  label,
  stamp,
  title,
  art,
  fact,
  caption,
  description,
});

// The item, tag and shadow share one plane. The paper label can swing in
// on the same timeline as the first bug report.
export const gift = (price) => `<svg class="gift" viewBox="0 0 220 166" aria-hidden="true" fill="none">
  <ellipse cx="104" cy="148" rx="76" ry="7" fill="#483B87" opacity=".19"/>
  <g stroke-width="4" stroke-linecap="round">
    <path d="M22 44l6 8m-11 60-7 5m168-85 7-10m1 24 11-2M50 24l-4-10" stroke="#f4973d"/>
    <path d="M27 81H10m151-61 1-9m30 117 8 6" stroke="#8c74ec"/>
  </g>
  <g class="gift-box">
    <path d="M44 70h113v69a7 7 0 0 1-7 7H51a7 7 0 0 1-7-7z" fill="#ff814d"/>
    <path d="M120 70h37v69a7 7 0 0 1-7 7h-30z" fill="#da4724"/>
    <path d="M44 75h113v14H44z" fill="#893919" opacity=".21"/>
    <path d="M71 75h20v71H71z" fill="#ffe4a0"/>
    <g class="gift-lid">
      <path d="M81 63C35 49 51 9 75 40q8 11 6 23c7-62 61-28 0 0Z" stroke="#ffb138" stroke-width="10" stroke-linejoin="round"/>
      <rect x="37" y="55" width="128" height="27" rx="6" fill="#ff9d60"/>
      <rect x="120" y="55" width="45" height="27" rx="5" fill="#ec5e35"/>
      <path d="M69 55h24v27H69z" fill="#fff1ba"/>
    </g>
    <g class="gift-tag">
      <path d="M112 92c-6-22 8-32 19-21s-6 28-19 21Z" stroke="#593845" stroke-width="3"/>
      <path d="M97 100l21-19h66a6 6 0 0 1 6 6v32a6 6 0 0 1-6 6h-66l-21-19z" fill="#fff7de" stroke="#65489c" stroke-width="3"/>
      <circle cx="113" cy="103" r="4" fill="#65489c"/>
      <text x="152" y="112" font-family="var(--sans)" font-size="26" text-anchor="middle" fill="#3c295d" font-weight="700">${esc(price)}</text>
    </g>
  </g>
</svg>`;
