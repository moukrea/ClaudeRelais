// Ordinary messages, end to end: a yes to a proposal, a yes with more to do, a
// correction nobody copies, a long reply, and work kept without a commit.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  checks,
  cli,
  client,
  conversation,
  draft,
  git,
  home,
  promptFile,
  repo,
  resolveScope,
} from './fixtures/chat.mjs';

// Decisions left open would keep the next test from starting work.
afterEach(async () => {
  for (const { id } of (await client.list({ limit: 60 })).tickets) {
    const { ticket } = await client.get(id);
    if (['delivered', 'retired'].includes(ticket.state)) continue;
    const idle = ['working', 'review', 'landing'].includes(ticket.state)
      ? await client.change(ticket, 'stop')
      : ticket;
    await client.change(idle, 'retire');
  }
});

async function setup(project, atEnd = true) {
  const cwd = join(home, project);
  repo(cwd);
  cli(cwd, 'init', '--project', project, ...checks);
  const scope = await resolveScope(client, cwd);
  const chat = conversation(scope.projects, cwd, true, scope, { atEnd });
  const request = { ...draft(project), route: 'here' };
  const say = (text) => String(chat.say(text));
  const state = async (id) => (await client.get(id)).ticket.state;
  const edit = (job, text) => writeFileSync(join(job.worktree, 'answer.cjs'), text);
  // A change done here and shown to the person, who had the time to read it.
  const deliver = async (text = 'module.exports = 42\n') => {
    say('Fix the value in answer.cjs.');
    const job = await chat.api.draft(request);
    edit(job, text);
    assert.match((await chat.end('It returns 42.')).systemMessage, /Reply “yes”/);
    await delay(1600);
    return job;
  };
  // The last message was sent that many minutes earlier.
  const wait = (minutes) => {
    const file = promptFile(chat.folder, chat.session);
    const turn = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...turn, at: turn.at - minutes * 60000 }));
  };
  const branch = `relais/${project}/integration`;
  return { ...chat, cwd, say, request, state, edit, deliver, wait, branch };
}

test('A yes starts what the last reply proposed. Said to anything else, it starts nothing', async () => {
  const { api, say, end, request, state, deliver } = await setup('agreed');
  say('Why is the total wrong?');
  await end('It ignores the discount.');
  say('yes, go ahead');
  await assert.rejects(api.draft(request), /authorise/);
  await end('The discount is read after the total. Shall I fix it?');
  // A turn that only keeps the cache alive takes the proposal back from nobody.
  await end('Waiting');
  say('yes, go ahead');
  const job = await api.draft(request);
  assert.equal(job.state, 'working');
  cli(join(home, 'agreed'), 'stop', job.id);

  say('Prepare a ticket for the header without starting it.');
  const saved = (await api.draft({ ...request, title: 'Header', start: false })).split(' ')[0];
  await end('It is saved. Do you want me to start it?');
  say('oui');
  assert.equal((await api.dispatch({ id: saved })).state, 'working');
  cli(join(home, 'agreed'), 'stop', saved);

  // With a commit on the table, a yes only speaks of that commit.
  const shown = await deliver();
  say('yes, go ahead');
  await assert.rejects(api.draft(request), /authorise/);
  await assert.rejects(api.respond({ id: shown.id }), /not recognised/);
  assert.equal(await state(shown.id), 'approval');
});

test('A yes with another request settles the delivery, then starts the rest', async () => {
  const { api, say, age, request, state, deliver, branch, cwd } = await setup('and-more');
  const { id } = await deliver();
  assert.match(say('Yes, and also add a note.'), /Call respond first/);
  assert.equal((await api.respond({ id })).state, 'delivered');
  await assert.rejects(api.respond({ id }));
  const next = await api.draft({ ...request, title: 'Add a note' });
  assert.equal(git(next.worktree, 'show', 'HEAD:answer.cjs'), 'module.exports = 42');
  // What the message asks beyond its first job is kept, and starts nothing.
  // A folder may be written as a pattern: no call is refused for it.
  const scope = ['docs/**', './answer.cjs', 'docs/*.md'];
  const kept = await api.draft({ ...request, title: 'Another note', scope });
  assert.match(
    kept,
    new RegExp(`Another note.* · Saved, not started: this message already started ${next.id}`),
  );
  const { ticket } = await client.get(kept.split(' ')[0]);
  assert.equal(ticket.state, 'open');
  assert.deepEqual(ticket.scope, ['docs', 'answer.cjs']);
  await assert.rejects(api.dispatch({ id: kept.split(' ')[0] }), /already/);
  cli(cwd, 'stop', next.id);

  // Shown too long ago, the commit is not approved: the words correct it.
  const later = await deliver('module.exports = 42 // later\n');
  const before = git(cwd, 'rev-parse', branch);
  age(61);
  assert.doesNotMatch(say('Yes, and also add a note.'), /approves the delivery/);
  assert.equal((await api.respond({ id: later.id })).state, 'working');
  assert.equal(git(cwd, 'rev-parse', branch), before);
});

test('A yes or a no with a reserve is a correction, passed on without a copy', async () => {
  const { api, say, end, state, edit, deliver, branch, cwd } = await setup('reserve');
  const { id, worktree } = await deliver();
  for (const [n, words] of [
    'Yes, but name the constant.',
    'Yes. Before you merge, also name the constant.',
    'No, put it in the report instead.',
    'Non, mets-le plutôt dans le rapport.',
  ].entries()) {
    say(words);
    assert.equal((await api.respond({ id })).state, 'working', words);
    const { ticket, events } = await client.get(id);
    assert.equal(ticket.lastAnswer, words);
    assert.ok(events.some((e) => e.detail === words));
    edit({ worktree }, `module.exports = 42 // ${n}\n`);
    assert.match((await end('Done.')).systemMessage, /Reply “yes”/);
    await delay(1600);
  }
  // Neither an approval nor a correction: nothing leaves, nothing is redone.
  for (const words of ['ship it', 'Perfect, thank you!', 'Vas-y']) {
    say(words);
    await assert.rejects(api.respond({ id }), /not recognised/, words);
    await api.ticket({ id });
  }
  assert.equal(await state(id), 'approval');
  assert.equal(git(cwd, 'branch', '--list', branch), '');
});

test('The right to start lasts as long as the reply, and an approval no longer than before', async () => {
  const { api, say, end, request, wait, state, deliver } = await setup('long-reply');
  say('Find out why the value is wrong, then fix it.');
  wait(50);
  const job = await api.draft(request);
  assert.equal(job.state, 'working');
  cli(join(home, 'long-reply'), 'stop', job.id);

  // The reply is over: what is left of the fifteen minutes, and no more.
  say('Fix the value.');
  wait(16);
  await end('I looked at it.');
  await assert.rejects(api.draft(request), /expired/);
  // Interrupted, then woken by Claude Code: that turn is not the person's.
  say('Fix the value.');
  wait(16);
  say('<task-notification>The suite ended.</task-notification>');
  await assert.rejects(api.draft(request), /expired/);

  const { id } = await deliver();
  say('yes');
  wait(16);
  await assert.rejects(api.respond({ id }), /expired/);
  assert.equal(await state(id), 'approval');

  // Without the end of the replies, nothing tells that this one still runs.
  const blind = await setup('blind-reply', false);
  blind.say('Fix the value.');
  blind.wait(16);
  await assert.rejects(blind.api.draft(blind.request), /expired/);
});

test('Asked for no commit, the change stays where it is until the person wants one', async () => {
  const { api, say, end, request, state, edit } = await setup('no-commit');
  assert.match(say('Fix the value but don’t commit.'), /open no ticket/);
  await assert.rejects(api.draft(request), /no commit/);
  say('Fix the value.');
  const job = await api.draft(request);
  edit(job, 'module.exports = 42\n');
  const told = say('Ne commit pas pour l’instant.');
  assert.ok(told.includes(job.id) && /without a commit/.test(told), told);
  assert.doesNotMatch(told, /open no ticket/);
  await assert.rejects(api.manage({ id: job.id, action: 'finish', text: 'Fixed' }), /no commit/);
  assert.match((await end('It returns 42.')).systemMessage, /without a commit/);
  assert.equal(await end('Waiting'), undefined);
  say('Why 42?');
  assert.equal(await end('Because the check wants it.'), undefined);
  assert.equal(await state(job.id), 'working');
  say('Fine, commit it.');
  assert.match((await end('Here it is.')).systemMessage, /Reply “yes”/);
  assert.equal(await state(job.id), 'approval');
});

test('A question is told where the delivered work is, and never how to open a ticket', async () => {
  const { api, say, send, deliver, cwd, branch } = await setup('asked');
  const question = 'Is the discount applied before tax?';
  assert.equal(say(question), '');
  assert.equal((await send(question)).trim(), '');
  assert.match(await send('Fix the discount.'), /For a new ticket here/);
  const { id } = await deliver();
  say('yes');
  await api.respond({ id });
  const told = say(question);
  assert.ok(told.includes(branch) && told.length < 150, told);
  for (const words of ['Thanks.', 'Fix the discount.']) assert.ok(!say(words).includes('git show'));
  // Once the folder holds that work, there is nothing to tell.
  git(cwd, 'merge', '-q', '--ff-only', branch);
  assert.equal(say(question), '');
});

test('A model named for a ticket done here is said to apply to agents only', async () => {
  const { api, say, request, cwd } = await setup('named-model');
  say('Fix the value with opus at max effort.');
  const job = await api.draft({ ...request, model: 'opus', effort: 'max' });
  assert.match(job.model, /separate agent only[^]*\/model/);
  cli(cwd, 'stop', job.id);
});
