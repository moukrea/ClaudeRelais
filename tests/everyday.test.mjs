// Ordinary messages, end to end: a yes to a proposal, and a yes with more to do.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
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

async function setup(project) {
  const cwd = join(home, project);
  repo(cwd);
  cli(cwd, 'init', '--project', project, ...checks);
  const scope = await resolveScope(client, cwd);
  const chat = conversation(scope.projects, cwd, true, scope, { atEnd: true });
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
  return { ...chat, cwd, say, request, state, edit, deliver };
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
  const { api, say, request, deliver, cwd } = await setup('and-more');
  const { id } = await deliver();
  assert.match(say('Yes, and also add a note.'), /Call respond first/);
  assert.equal((await api.respond({ id })).state, 'delivered');
  await assert.rejects(api.respond({ id }));
  const next = await api.draft({ ...request, title: 'Add a note' });
  assert.equal(git(next.worktree, 'show', 'HEAD:answer.cjs'), 'module.exports = 42');
  await assert.rejects(api.draft({ ...request, title: 'Another note' }), /already/);
  cli(cwd, 'stop', next.id);
});
