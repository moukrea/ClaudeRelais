import { escapeHtml } from './markdown.mjs';

// The page around the rules: a printable card with the numbers "at a glance"
// on top and the rules document below. No dates, no paths, nothing that
// changes from one build to the next.

const STYLE = `
  :root { color-scheme: light; }
  body { margin: 0; background: #f4f1ea; color: #1f2420; font: 16px/1.5 Georgia, 'Times New Roman', serif; }
  .card { max-width: 42rem; margin: 2rem auto; padding: 2rem 2.5rem; background: #fffdf8; border: 1px solid #d8d2c4; }
  h1 { margin: 0 0 1rem; font-size: 1.9rem; line-height: 1.2; }
  h2 { margin: 1.6rem 0 0.4rem; font-size: 1.15rem; text-transform: uppercase; letter-spacing: 0.06em; }
  h3 { margin: 1.2rem 0 0.3rem; font-size: 1rem; }
  p, ul, ol { margin: 0.4rem 0; }
  ul, ol { padding-left: 1.3rem; }
  code { font: 0.9em/1 ui-monospace, Menlo, Consolas, monospace; }
  table { border-collapse: collapse; margin: 0.6rem 0; }
  th, td { padding: 0.2rem 0.8rem 0.2rem 0; text-align: left; border-bottom: 1px solid #e4dfd3; }
  .glance { margin: 0 0 1.5rem; padding: 0.8rem 1rem; background: #eef3ea; border: 1px solid #cfdcc8; }
  .glance h2 { margin-top: 0; }
  .glance ul { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 0.3rem 2rem; }
  .glance strong { font-size: 1.2em; }
  @media print { body { background: none; } .card { margin: 0; border: 0; } }
`;

// "maxLoans" -> "Max loans"
function labelOf(key) {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The box on top of the card: every plain number of the config, by key.
export function renderGlance(config) {
  const items = Object.keys(config)
    .filter((key) => typeof config[key] === 'number')
    .sort()
    .map((key) => `<li><span>${escapeHtml(labelOf(key))}</span> <strong>${config[key]}</strong></li>`);
  return [
    '<section class="glance" id="glance">',
    '<h2>At a glance</h2>',
    '<ul>',
    ...items,
    '</ul>',
    '</section>',
  ].join('\n');
}

export function renderPage({ title, glance, rules }) {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${STYLE}</style>`,
    '</head>',
    '<body>',
    '<main class="card">',
    glance,
    '<article class="rules" id="rules">',
    rules,
    '</article>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
