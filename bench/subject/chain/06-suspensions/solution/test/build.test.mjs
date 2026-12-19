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

const CONFIG = {
  categories: {
    power: { loanDays: 5, maxLoans: 2, lateFeeCents: 150, feeCapCents: 3000 },
    hand: { loanDays: 21, maxLoans: 5, lateFeeCents: 25, feeCapCents: 500 },
  },
  maxLoans: 4,
  newMember: { days: 30, maxLoans: 2 },
  graceDays: 1,
  feeRoundingCents: 5,
  holdDays: 3,
  maxRenewals: 2,
  suspension: { owedCents: 1000, lateDays: 14, days: 7 },
};

test('the card has one row per category, by name, generated from the config', () => {
  const html = renderCard({ rules: '# Rules\n', config: CONFIG });
  const table = html.slice(html.indexOf('<table id="limits">'), html.indexOf('</table>'));
  assert.match(
    table,
    /<tbody>\n<tr data-category="hand"><td>hand<\/td><td>21<\/td><td>5<\/td><td>0\.25<\/td><td>5\.00<\/td><\/tr>\n<tr data-category="power"><td>power<\/td><td>5<\/td><td>2<\/td><td>1\.50<\/td><td>30\.00<\/td><\/tr>\n<\/tbody>/,
  );
});

test('the card lists the general numbers of the config', () => {
  const html = renderCard({ rules: '# Rules\n', config: CONFIG });
  const list = html.slice(html.indexOf('<ul id="general">'), html.indexOf('</ul>'));
  const numbers = [...list.matchAll(/<strong>([^<]*)<\/strong>/g)].map((found) => found[1]);
  assert.deepEqual(numbers, ['4', '2', '30', '1', '0.05', '3', '2', '10.00', '14', '7']);
});

test('the card carries the rules document and takes its title from it', () => {
  const rules = fs.readFileSync(path.join(ROOT, 'docs/rules.md'), 'utf8');
  const html = buildCard();
  assert.match(html, /<title>Toolshed house rules<\/title>/);
  assert.ok(html.includes(renderMarkdown(rules)), 'the rendered rules document is on the card');
});
