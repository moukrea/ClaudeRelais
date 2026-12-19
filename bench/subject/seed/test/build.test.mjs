import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { buildCard, CARD_FILE, renderCard } from '../build.mjs';
import { renderMarkdown } from '../src/card/markdown.mjs';
import { ROOT } from './helpers.mjs';

test('the committed card is exactly what a fresh build gives', () => {
  const committed = fs.readFileSync(path.join(ROOT, CARD_FILE), 'utf8');
  assert.equal(committed, buildCard(), 'run "npm run build" and commit dist/rules-card.html');
});

test('the build is reproducible', () => {
  assert.equal(buildCard(), buildCard());
});

test('the card shows the numbers of the config at a glance, by key', () => {
  const html = renderCard({
    rules: '# Rules\n',
    config: { maxLoans: 4, loanDays: 10, categories: ['hand'] },
  });
  const glance = html.slice(html.indexOf('<section class="glance"'), html.indexOf('</section>'));
  assert.match(
    glance,
    /<li><span>Loan days<\/span> <strong>10<\/strong><\/li>\n<li><span>Max loans<\/span> <strong>4<\/strong><\/li>/,
  );
  assert.doesNotMatch(glance, /categories/i);
});

test('the card carries the rules document and takes its title from it', () => {
  const rules = fs.readFileSync(path.join(ROOT, 'docs/rules.md'), 'utf8');
  const html = buildCard();
  assert.match(html, /<title>Toolshed house rules<\/title>/);
  assert.ok(html.includes(renderMarkdown(rules)), 'the rendered rules document is on the card');
});
