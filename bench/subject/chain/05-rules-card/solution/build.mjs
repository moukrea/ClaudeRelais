import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstHeading, renderMarkdown } from './src/card/markdown.mjs';
import { renderGlance } from './src/card/glance.mjs';
import { renderPage } from './src/card/page.mjs';
import { isMain } from './src/main.mjs';

// Builds the rules card: one self-contained HTML page made from the rules
// document and the numbers of the config (a table of the categories and a
// list of the general numbers, both generated).
//
//   npm run build        writes dist/rules-card.html
//
// The card is committed. The same docs/rules.md and config/rules.json always
// give the same bytes, so the committed card can be compared with a fresh build.

const ROOT = path.dirname(fileURLToPath(import.meta.url));

export const CARD_FILE = 'dist/rules-card.html';

export function renderCard({ rules, config }) {
  return renderPage({
    title: firstHeading(rules) ?? 'House rules',
    glance: renderGlance(config),
    rules: renderMarkdown(rules),
  });
}

export function buildCard(root = ROOT) {
  const rules = fs.readFileSync(path.join(root, 'docs/rules.md'), 'utf8');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'config/rules.json'), 'utf8'));
  return renderCard({ rules, config });
}

if (isMain(import.meta.url)) {
  const html = buildCard();
  const target = path.join(ROOT, CARD_FILE);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
  console.log(`wrote ${CARD_FILE} (${Buffer.byteLength(html)} bytes)`);
}
