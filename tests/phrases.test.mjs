// What a message may set off, phrase by phrase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as said from './fixtures/phrases.mjs';
import { call } from './fixtures/chat.mjs';

// `after` says what the message answers: a kind of decision, or a proposal.
function weigh(phrases, after = {}, expected) {
  const rows = call('intents', { rows: phrases.map((text) => ({ text, ...after })) });
  const wrong = phrases.filter((_, n) => !expected(rows[n]));
  assert.deepEqual(wrong, []);
}
const offered = { offered: true };
const corrects = (v) => !v.decision && !v.agreed && v.changes && (v.canStart || v.canCorrect);

test('An order starts whatever comes before it in the message', () => {
  weigh(said.starts, {}, (v) => v.canStart && !v.decision);
});
test('A plain yes starts what the last reply proposed, and nothing else', () => {
  weigh(said.agrees, {}, (v) => !v.canStart);
  weigh(said.agrees, offered, (v) => v.canStart && v.agreed);
  for (const pending of ['delivery', 'plan', 'start', 'human-review'])
    weigh(said.agrees, { ...offered, pending }, (v) => !v.canStart && !v.agreed && !v.canCorrect);
});
test('A refusal, a question or an order to Relais starts nothing, even after a proposal', () => {
  weigh(said.refuses, offered, (v) => !v.canStart);
  weigh(said.refuses, { ...offered, pending: 'delivery' }, (v) => !v.canStart && !v.next);
});
test('Only an approval accepted by itself approves, and only what adds to it follows', () => {
  const pending = { ...offered, pending: 'delivery' };
  weigh(said.delivery.approve, pending, (v) => v.decision === 'approve' && !v.canStart);
  weigh(said.delivery.next, pending, (v) => v.decision === 'approve' && v.next && v.canStart);
  weigh(said.delivery.correct, pending, (v) => corrects(v) && !v.next);
  weigh(said.delivery.none, pending, (v) => !v.decision && !corrects(v) && !v.next);
  // The same words approve no other kind of decision.
  for (const kind of ['plan', 'start', 'question', 'human-review', 'share'])
    weigh(said.delivery.next, { pending: kind }, (v) => !v.decision && !v.next);
});
test('Asked for no commit, Relais opens no ticket', () => {
  weigh(said.uncommitted, offered, (v) => v.live && !v.canStart);
  weigh(said.committed, {}, (v) => !v.live && v.canStart);
});
test('A question or a command that changes no file is known as such', () => {
  weigh(said.asks, {}, (v) => v.asks);
  weigh(said.wants, {}, (v) => !v.asks && v.canStart);
});
