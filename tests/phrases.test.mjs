// What a message may set off, phrase by phrase, and how much text each one
// adds to the conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as said from './fixtures/phrases.mjs';
import {
  call,
  checks,
  cli,
  client,
  conversation,
  draft,
  home,
  repo,
  resolveScope,
  run,
  saveScope,
} from './fixtures/chat.mjs';

// `after` says what the message answers: a kind of decision, or a proposal. All
// that it lists comes to the same.
function weigh(phrases, after = {}, expected) {
  const all = [after].flat();
  const rows = call('intents', { rows: phrases, after: all });
  const wrong = phrases.flatMap((text, n) =>
    all.filter((_, k) => !expected(rows[n][k])).map((after) => ({ text, ...after })),
  );
  assert.deepEqual(wrong, []);
}
const on = (...kinds) => kinds.map((pending) => ({ pending }));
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
  // A commit wants its own words. Any other yes is told which ones, unless it
  // picks an option: that is about something else.
  const clear = said.agrees.filter((text) => !/option|^\d$/.test(text));
  weigh(clear, { pending: 'delivery' }, (v) => v.decision === 'approve');
  weigh(said.agrees, {}, (v) => !v.nearly);
  // Agreed with something kept out of it, the work starts all the same.
  weigh(said.within, offered, (v) => v.canStart);
  weigh(said.within, { ...offered, pending: 'delivery' }, (v) => !v.decision && !v.nearly);
});
test('An approval in everyday words approves a commit', () => {
  // They leave what a plain yes does: no push owed, no other ticket to go on with.
  const more = ['canStart', 'canCorrect', 'changes', 'next', 'nearly', 'beyond', 'delivers', 'onwards'];
  const clean = (v) => !more.some((key) => v[key]);
  const pending = { ...offered, pending: 'delivery' };
  weigh(said.grants, pending, (v) => v.decision === 'approve' && !v.reviewed && clean(v));
  // A review of every file keeps its own words.
  weigh(said.grants, { pending: 'human-review' }, (v) => !v.decision && v.nearly);
  weigh(said.grants, { pending: 'question' }, (v) => !v.decision);
  weigh(said.grants, {}, (v) => !v.decision);
});
test('A message that only agrees says yes to what was proposed, and to no commit by chance', () => {
  const yes = (v) => v.decision === 'approve';
  const none = (v) => !v.decision;
  const waits = (v) => !v.decision && v.nearly;
  const works = on('start', 'batch', 'launch', 'plan', 'recheck', 'request');
  const ends = on(...Object.keys(said.ends));
  weigh([...said.accords, ...said.launches, ...said.names], works, yes);
  // Everyday words approve it too, but for those that speak of a commit.
  const theirs = (text) => /ship|merge|livre|intègre|deliver|changes|works/i.test(text);
  const everyday = said.grants.filter((text) => !theirs(text));
  weigh(everyday, works, yes);
  weigh(said.grants.filter(theirs), works, none);
  const over = (v) => yes(v) && !v.canStart && !v.canCorrect;
  weigh(said.accords, ends, over);
  weigh(said.names, ends, waits);
  weigh(said.launches, ends, (v) => !v.decision && !v.nearly);
  for (const [pending, own] of Object.entries(said.ends)) {
    weigh(own, { pending }, over);
    // The verb of another action approves nothing.
    const others = ends.filter((end) => end.pending !== pending);
    weigh(own, others, none);
  }
  const all = [...on('start', 'batch', 'plan', 'recheck', 'request'), ...ends];
  const praise = [...said.pleased, ...said.takes];
  // A proposal that they refuse, or want a part of, is not what they answer next.
  weigh(said.unclear, all, (v) => !v.decision && !v.nearly);
  weigh(praise, all, waits);
  // Praise approves no commit either.
  weigh(said.pleased, on('delivery'), none);
  weigh(said.takes, on('delivery'), yes);
  weigh(said.ends.land, on('start', 'plan'), waits);
  weigh(said.plans, on('plan', 'start', 'batch', 'launch'), yes);
  weigh(said.plans, [...on('recheck'), ...ends], waits);
  weigh(said.accords, on(...Object.keys(said.acts)), yes);
  for (const [pending, own] of Object.entries(said.acts)) {
    weigh(own, { pending }, yes);
    weigh(own, ends, none);
  }
  // "Continue" has work go on: it asks nobody.
  weigh(['Continue', 'Relance', 'Resume', 'Retry'], on('consult'), none);
  // What only waits leaves no right to begin anything else.
  const rights = ['canStart', 'canCorrect', 'changes', 'resume'];
  const idle = (v) => !rights.some((k) => v[k]);
  weigh(praise, on('start', 'batch', 'plan', 'request', 'share', 'retire'), idle);
  weigh(said.names, on('retire'), idle);
  // "I confirm the start" is for what starts, whatever shows it.
  const starts = ['Je confirme le lancement', 'Oui, je confirme le lancement des trois'];
  weigh(starts, on('launch'), (v) => yes(v) && v.approvalFor === 'start');
});
test('A yes that does not approve keeps the commit on the table, anything less does not', () => {
  const pending = { ...offered, pending: 'delivery' };
  weigh(said.kept, pending, (v) => v.nearly && !v.decision && !v.fixes);
  weigh(said.kept, pending, (v) => !v.canStart && !v.canCorrect && !v.changes);
  weigh(said.left, pending, (v) => !v.nearly);
  const refused = said.refuses.filter((text) => !said.kept.includes(text));
  weigh(refused, pending, (v) => !v.nearly);
  const none = [...said.left, ...said.within, ...said.holds];
  weigh(none, pending, (v) => !v.decision);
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
  weigh(said.delivery.speaks, pending, (v) => !v.decision && v.canCorrect && !v.fixes);
  weigh(said.delivery.none, pending, (v) => !v.decision && !corrects(v) && !v.next);
  // The same words approve no other kind of decision.
  for (const kind of ['plan', 'start', 'question', 'human-review', 'share'])
    weigh(said.delivery.next, { pending: kind }, (v) => !v.decision && !v.next);
});
test('Only a clear correction of the delivery on the table is taken up without the model', () => {
  const pending = { ...offered, pending: 'delivery' };
  weigh(said.delivery.reopen, pending, (v) => v.fixes && corrects(v) && !v.next);
  weigh(said.delivery.unsure, pending, (v) => !v.fixes);
  for (const kind of ['', 'plan', 'start', 'question', 'human-review'])
    weigh(said.delivery.reopen, { pending: kind }, (v) => !v.fixes);
});
test('A yes that waits for something approves nothing', () => {
  weigh(said.holds, { ...offered, pending: 'delivery' }, (v) => !v.decision && !v.next);
});
test('Only the tests they want left alone are kept as they are', () => {
  weigh(said.spares, {}, (v) => v.keepTests && v.canStart);
  weigh(said.tests, {}, (v) => !v.keepTests && v.canStart);
});
test('Asking to see the change again is heard in plain words', () => {
  const pending = { ...offered, pending: 'delivery' };
  weigh(said.shows, pending, (v) => v.shows && !v.canStart && !v.canCorrect);
});
test('An order to stop is heard, whatever it calls the work', () => {
  weigh(said.stops, offered, (v) => v.stop && !v.canStart);
});
test('What a request asks past its change is remembered, its own steps are not', () => {
  weigh(said.onward, {}, (v) => v.beyond);
  weigh(said.whole, {}, (v) => !v.beyond);
});
test('A short order confirms the start or the action just proposed, and no commit', () => {
  for (const pending of ['start', 'batch', 'plan', 'recheck'])
    weigh(said.goes, { pending }, (v) => v.decision === 'approve' && !v.go);
  // "Go ahead" approves a commit too, as "vas-y" and any yes do.
  const orders = said.goes.filter((text) => !/^(?:go ahead|vas-y|yes|ok|oui)/i.test(text));
  for (const pending of ['', 'delivery', 'human-review', 'question'])
    weigh(orders, { pending }, (v) => !v.decision && !v.go);
  weigh(said.goes, offered, (v) => v.canStart);
  weigh(said.others, { pending: 'start' }, (v) => !v.decision);
});
test('A question put to the person takes an answer, not a word said in passing', () => {
  const pending = { pending: 'question' };
  weigh(said.answers, pending, (v) => v.canAnswer);
  weigh(said.musings, pending, (v) => !v.canAnswer);
});
test('Only an order about the work itself asks for its delivery', () => {
  weigh(said.commits, {}, (v) => v.delivers);
  weigh(said.products, {}, (v) => !v.delivers);
});
test('Asked for no commit, Relais opens no ticket', () => {
  weigh(said.uncommitted, offered, (v) => v.live && !v.canStart);
  weigh(said.committed, {}, (v) => !v.live && v.canStart);
});
test('A question or a command that changes no file is known as such', () => {
  weigh(said.asks, {}, (v) => v.asks);
  weigh(said.wants, {}, (v) => !v.asks && v.canStart);
});

// Every byte here is paid with each request of every conversation. Raise a
// limit only for words worth their price.
test('The text sent with each message, ticket and conversation stays short', async () => {
  const cwd = join(home, 'short-text');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const lead = run(cwd);
  const context = lead.context.split('\nBound projects')[0];
  assert.ok(context.length <= 2200, `context ${context.length}`);
  // Isolated subagents start from the worktree of the ticket.
  assert.deepEqual(lead.worktree, { baseRef: 'head' });
  const scope = await resolveScope(client, cwd);
  const views = { atEnd: true };
  const { api, send, end, folder } = conversation(scope.projects, cwd, true, scope, views);
  saveScope(folder, 'Tests', scope.projects, client.profile.device);
  const hint = async (text) => (await send(text)).replace(/cd \S+/, 'cd PATH').trim();
  for (const [text, limit] of [
    ['Is the discount applied before tax?', 0],
    ['Run the tests.', 0],
    ['Review my diff.', 0],
    ['Thanks!', 0],
    ['Yes', 0],
    ['Fix the header but don’t commit.', 80],
    // The first ticket also says what the command does.
    ['Fix the value.', 260],
  ]) {
    const told = await hint(text);
    assert.ok(told.length <= limit, `${text} ${told.length}: ${told}`);
    await end('Done.');
  }
  const job = await api.draft({ ...draft('short-text'), route: 'here' });
  // Twenty of these tokens say that the person gets the diff. Eight tickets
  // printed it again for 20,000 to 30,000 tokens before.
  assert.ok(job.instruction.length <= 805, `ticket ${job.instruction.length}`);
  cli(cwd, 'stop', job.id);
  cli(cwd, 'retire', job.id);
  await end('Done.');
  const again = await hint('Fix the value again.');
  assert.ok(again.includes('begin with: cd PATH #') && again.length <= 130, `${again.length}: ${again}`);
  const tools = readFileSync(new URL('../crates/relais/resources/tools.json', import.meta.url));
  const size = JSON.stringify(JSON.parse(tools)).length;
  assert.ok(size <= 10250, `tools ${size}`);
});
