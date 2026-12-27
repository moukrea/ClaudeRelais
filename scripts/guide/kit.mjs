import { icon as shared } from '../../dist/web/icons.js';
const extra = {
  edit: 'M15 5l4 4M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z',
  folder:
    'M2.5 6V5a1 1 0 0 1 1-1H9l2 2h9.5a1 1 0 0 1 1 1v11.5a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18.5V6ZM3 9h18',
  book: 'M12 19.5c-2-2-7-2.5-10-1V5c3-1.5 8-1 10 1 2-2 7-2.5 10-1v13.5c-3-1.5-8-1-10 1ZM12 6v13.5',
  play: 'M7 4.5v15l12-7.5Z',
  pause: 'M7 5v14m10-14v14',
  enter: 'M20 5v10H4m5-5-5 5 5 5',
  download: 'M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4M12 3v12m-5-5 5 5 5-5',
  people:
    'M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0m3-4a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 5v1',
  branch:
    'M6 17V4m3 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM6 16c0-6 12 0 12-7',
  chat: 'M21 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h2v3l5-3h7a2 2 0 0 0 2-2V5ZM7 9h10M7 13h6',
  chart: 'M4 20V10m8 10V4m8 16v-6',
  cloud: 'M6 18a4.5 4.5 0 0 1-.5-9A6.8 6.8 0 0 1 18.7 10a4 4 0 1 1-.7 8Z',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.4 9a2.8 2.8 0 1 1 4.3 2.3Q12 12 12 13.5M12 17v.1',
  external: 'M6 18 18 6M7 6h11v11',
  menu: 'M3 6h18M3 12h18M3 18h18',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
};
export const icon = (name, size = 18) =>
  extra[name]
    ? `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${extra[name]}"/></svg>`
    : shared(name, size);
export const gh = 'https://github.com/moukrea/ClaudeRelais';
export const esc = (t) =>
  String(t)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export function kit(lang, prefix) {
  const en = lang === 'en',
    l = (fr, english) => (en ? english : fr);
  // An amount, a French quote or a mark never starts or ends a line alone.
  const fine = (t) => {
    const kept = t.replaceAll(/(\d) (?=[€%$])/g, '$1\u00a0');
    return en ? kept : kept.replaceAll('« ', '«\u00a0').replaceAll(/ (?=[»:;?!])/g, '\u00a0');
  };
  const text = (t) =>
    esc(t)
      .split('`')
      .map((part, i) => (i % 2 ? `<code>${part}</code>` : fine(part)))
      .join('')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const copy = (label) =>
    `<button class="copy iconBtn" aria-label="${esc(label)}" data-tip="${esc(label)}" data-copy>${icon('copy', 16)}${icon('check', 16)}</button>`;
  // Use one coherent set of example clone paths, profile names and placeholders per language.
  const example = (command) =>
    en
      ? command
          .replaceAll(/\bboutique\b/g, 'shop')
          .replaceAll(/\bBoutique\b/g, 'Shop')
          .replaceAll(/\bequipe\b/g, 'team')
          .replaceAll(/\bpanier\b/g, 'cart')
          .replaceAll('CHEMIN_DU_SECRET', 'SECRET_FILE')
          .replaceAll('IDENTIFIANT', 'DEVICE_ID')
      : command;
  const terminal = (command, title = l('Terminal', 'Terminal')) =>
    `<div class="snippet"><div class="cap">${icon('terminal', 15)}<span>${esc(title)}</span>${copy(l('Copier les commandes', 'Copy commands'))}</div><pre><code>${esc(example(command))}</code></pre></div>`;
  const say = (prompt) =>
    `<div class="say">${icon('chat', 19)}<p data-value>${esc(prompt)}</p>${copy(l('Copier le message', 'Copy message'))}</div>`;
  const paragraph = (s) => `<p>${text(s)}</p>`;
  const note = (s, warning = false) =>
    `<aside class="notice${warning ? ' warn' : ''}">${icon(warning ? 'point' : 'circle')}${paragraph(s)}</aside>`;
  const link = (url, caption, which = 'arrow') =>
    `<a class="next" href="${url}">${esc(caption)}${icon(which, 16)}</a>`;
  const docs = (url, caption) =>
    link(gh + '/blob/main/docs/' + (en ? url : url.replace('.md', '.fr.md')), caption, 'external');
  const details = (title, ...body) =>
    `<details><summary>${text(title)}${icon('down', 16)}</summary><div>${body.join('')}</div></details>`;
  const section = (title, ...body) =>
    `<section class="block"><h2>${text(title)}</h2>${body.join('')}</section>`;
  const steps = (...items) =>
    `<ol class="steps">${items.map(([name, ...body]) => `<li><div><h2>${text(name)}</h2>${body.join('')}</div></li>`).join('')}</ol>`;
  const choices = (label, items, skin = '') => `<div class="choices ${skin}" data-switch>
 <div role="group" aria-label="${esc(label)}" class="tabs" data-rail>${items.map(([title], i) => `<button data-index="${i}" aria-pressed="${!i}">${text(title)}</button>`).join('')}</div>
 ${items.map(([title, ...body], i) => `<div data-view="${i}"><h3 class="fallback">${text(title)}</h3>${body.join('')}</div>`).join('')}</div>`;
  const list = (...rows) =>
    `<dl class="facts">${rows.map(([name, value]) => `<div><dt>${text(name)}</dt><dd>${text(value)}</dd></div>`).join('')}</dl>`;
  const cards = (...items) =>
    `<div class="cards">${items.map(([id, img, name, desc], i) => `<a class="route" href="#${id}"><span class="glyph c${i}">${icon(img, 20)}</span><span><b>${text(name)}</b><small>${text(desc)}</small></span>${icon('right', 16)}</a>`).join('')}</div>`;
  return {
    l,
    lang,
    en,
    prefix,
    copy,
    terminal,
    example,
    say,
    p: paragraph,
    note,
    link,
    docs,
    details,
    section,
    steps,
    choices,
    list,
    cards,
    fine,
    text,
  };
}
