// Ordinary messages, end to end: a yes to a proposal, a yes with more to do, a
// correction nobody copies, a long reply, and work kept without a commit.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  opening,
  promptFile,
  repo,
  resolveScope,
  sandbox,
  saveScope,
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
  const deliver = async (text = 'module.exports = 42\n', read = 1600) => {
    say('Fix the value in answer.cjs.');
    const job = await chat.api.draft(request);
    edit(job, text);
    assert.match((await chat.end('It returns 42.')).systemMessage, /Reply “yes”/);
    await delay(read);
    return job;
  };
  // The last message was sent that many minutes earlier.
  const wait = (minutes) => {
    const file = promptFile(chat.folder, chat.session);
    const turn = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...turn, at: turn.at - minutes * 60000 }));
  };
  const branch = `relais/${project}/integration`;
  const { projects } = scope;
  return { ...chat, cwd, projects, say, request, state, edit, deliver, wait, branch };
}
function commit(cwd, file, text) {
  writeFileSync(join(cwd, file), text);
  git(cwd, 'add', '.');
  const who = ['-c', 'user.name=Studio', '-c', 'user.email=studio@example.invalid'];
  git(cwd, ...who, 'commit', '-qm', 'Later work');
}
// Two changes done here wait for the person, the second one on the table.
async function pair(project, ...files) {
  const chat = await setup(project);
  commit(chat.cwd, 'answer.cjs', 'module.exports = 42\n');
  const jobs = [];
  for (const [file, text] of files) {
    chat.say(`Add ${file}.`);
    const title = `Change ${jobs.length + 1}`;
    const request = { ...chat.request, title, scope: [file] };
    // The same file twice looks like a correction of the first change.
    if (jobs.length && files[0][0] === file) {
      await assert.rejects(chat.api.draft(request), /call respond with that id/);
      await delay(1100);
    }
    const job = await chat.api.draft(request);
    writeFileSync(join(job.worktree, file), text);
    assert.match((await chat.end('Added.')).systemMessage, /Reply “yes”/);
    await delay(1600);
    jobs.push(job);
  }
  return { ...chat, jobs };
}
// A change done here that a second agent reads, because it adds a manifest.
async function reviewed(project, risk) {
  const chat = await setup(project);
  const { api, say, end, cwd } = chat;
  say('Fix the value in answer.cjs.');
  const job = await api.draft({ ...chat.request, risk });
  const { id } = job;
  const manifest = (text) => writeFileSync(join(job.worktree, 'package.json'), text);
  const sum = (name) => chat.edit(job, `const ${name} = 42;\nmodule.exports = ${name};\n`);
  // What waits for the person, with the reviews paid for so far.
  const shown = async () => {
    const { ticket } = await client.get(id);
    assert.equal(ticket.state, 'approval');
    return [ticket.evidence, cli(cwd, 'runs', id).filter((run) => run.role === 'review').length];
  };
  const correct = async (words, change) => {
    await delay(1600);
    say(words);
    assert.equal((await api.respond({ id })).state, 'working');
    change();
    await end('Done.');
    return shown();
  };
  manifest('{"private":true}\n');
  sum('answer');
  await end('It returns 42.');
  return { ...chat, id, manifest, sum, shown, correct };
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
  say('Looks good');
  await assert.rejects(api.draft(request), /authorise/);
  await assert.rejects(api.respond({ id: shown.id }), /not recognised.*reply “yes”/);
  assert.equal(await state(shown.id), 'approval');
  // Asked again, they have the same commit in front of them.
  await end('Reply yes to approve it.');
  say('yes, go ahead');
  await assert.rejects(api.draft(request), /authorise/);
  assert.equal((await api.respond({ id: shown.id })).state, 'delivered');

  // After a no, the next yes can answer something else.
  const refused = await deliver('module.exports = 42 // refused\n');
  say('Non');
  await assert.rejects(api.respond({ id: refused.id }));
  await end('Shall I drop it?');
  say('yes');
  await assert.rejects(api.respond({ id: refused.id }), /Present one decision/);
  assert.equal(await state(refused.id), 'approval');
});

test('Words on a change just shown reopen its ticket rather than start a second one', async () => {
  const { api, say, end, request, deliver } = await setup('twin');
  const { id } = await deliver();
  // Read with Git, a delivery cannot be approved next: the model is told how.
  assert.match(say('Show me the delivery.'), new RegExp(`with the ticket tool, ${id}`));
  await api.ticket({ id });
  await end('Here it is.');
  // The other one is not the last one shown.
  assert.match(say('Show me the other delivery.'), /with the ticket tool: read/);
  await api.ticket({ id });
  await end('This is the only one.');
  say('The file must also export the unit.');
  const other = { ...request, title: 'Export the unit' };
  // Two that leave together have not read the first refusal.
  const both = [other, { ...other, title: 'Export the name' }].map((b) => api.draft(b));
  for (const { reason } of await Promise.allSettled(both))
    assert.match(String(reason), new RegExp(`${id}.*changes answer.cjs too`));
  assert.equal((await api.respond({ id })).state, 'working');
});

test('A message that corrects the change and asks for another job loses neither of them', async () => {
  const { api, send, end, request, state, edit, deliver, cwd } = await setup('beside');
  const shown = await deliver();
  const { id } = shown;
  const words = 'Name the constant total. Then add a page for the report.';
  const page = { ...request, title: 'Add the page', scope: ['page.txt'] };
  // Both ways out come with the message: neither call is refused.
  const told = await send(words);
  assert.match(told, new RegExp(`corrects or completes ${id} goes to respond, with that id`));
  assert.match(
    told,
    /For a separate job, which starts without that change, begin with: cd \S+ # <commit title>\.$/m,
  );
  assert.equal((await api.respond({ id })).state, 'working');
  const saved = await api.draft(page);
  assert.match(saved, new RegExp(`Saved, not started: this message already started ${id}`));
  edit(shown, 'const total = 42;\nmodule.exports = total;\n');
  assert.match((await end('It is named.')).systemMessage, /Reply “yes”/);
  await delay(1600);

  // The other way round, the correction is kept on its ticket.
  await send(words);
  const job = await api.draft({ ...request, title: 'Add it now' });
  assert.equal(job.state, 'working');
  const kept = await api.respond({ id });
  assert.match(kept.notice, new RegExp(`Saved, not started: this message already started ${job.id}`));
  assert.equal(await state(id), 'paused');
  assert.equal((await client.get(id)).ticket.lastAnswer, words);
  cli(cwd, 'stop', job.id);
});

test('A yes with another request settles the delivery, then starts the rest', async () => {
  const { api, say, age, request, state, deliver, branch, cwd } = await setup('and-more');
  const { id } = await deliver();
  assert.match(say('Yes, and also add a note.'), /Call respond first/);
  const landed = await api.respond({ id });
  assert.equal(landed.state, 'delivered');
  assert.match(
    landed.instruction,
    /nothing pushed\. Now begin the rest of their message, unless it is open already\.$/,
  );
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
  for (const words of ['Do it.', 'Perfect, thank you!', 'Looks good']) {
    say(words);
    await assert.rejects(api.respond({ id }), /not recognised/, words);
    await api.ticket({ id });
  }
  assert.equal(await state(id), 'approval');
  assert.equal(git(cwd, 'branch', '--list', branch), '');
});

test('A correction that leaves the sensitive files as they were keeps the review they had', async () => {
  const { api, say, end, sum, correct, shown, manifest, id, cwd } = await reviewed('kept-review');
  const [{ sha, review }, first] = await shown();
  assert.deepEqual([review, first], ['No defects found', 1]);
  const kept = `Given on commit ${sha.slice(0, 12)}, whose sensitive files are the same · ${review}`;
  const [after, second] = await correct('Yes, but name the constant.', () => sum('total'));
  assert.notEqual(after.sha, sha);
  assert.deepEqual([after.review, second], [kept, 1]);
  // A base that moved asks for no other one either.
  commit(cwd, 'later.txt', 'Later\n');
  say('Show me the delivery.');
  assert.match((await api.ticket({ id })).notice, /merged, checked again, new commit/);
  const [refreshed, third] = await shown();
  assert.deepEqual([refreshed.review, third], [kept, 1]);
  await end('Here it is.');

  const name = () => manifest('{"private":true,"name":"answer"}\n');
  const [last, fourth] = await correct('Yes, but name the package.', name);
  assert.deepEqual([last.review, fourth], [review, 2]);

  // The person asked for this one: whatever they correct is read again.
  const asked = await reviewed('asked-review', 'high');
  const [again, both] = await asked.correct('Yes, but name the constant.', () => asked.sum('total'));
  assert.deepEqual([again.review, both], [review, 2]);

  // So is a ticket that someone calls sensitive once it was reviewed.
  const called = await reviewed('called-review');
  cli(called.cwd, 'correct', called.id, 'Name the constant.');
  cli(called.cwd, 'edit', called.id, '--high');
  cli(called.cwd, 'go', called.id, '--manual');
  called.sum('total');
  cli(called.cwd, 'finish', called.id, 'It has a name.');
  const { ticket } = await client.get(called.id);
  assert.deepEqual([ticket.state, ticket.evidence.review], ['review', undefined]);
});

test('Dependencies left in the worktree go back to the model once, and it delivers without them', async (t) => {
  if (!sandbox) return t.skip('Bubblewrap unavailable');
  const { api, say, end, request, state, edit, cwd } = await setup('left-dependencies');
  writeFileSync(join(cwd, '.gitignore'), 'node_modules/\n');
  writeFileSync(join(cwd, 'package.json'), '{}\n');
  commit(cwd, 'package-lock.json', '{}\n');
  const install = (folder) => {
    mkdirSync(join(folder, 'node_modules'));
    writeFileSync(join(folder, 'node_modules', 'tool.js'), '');
  };
  install(cwd);
  cli(cwd, 'init', '--project', 'left-dependencies', '--deps', 'node_modules');
  say('Fix the value in answer.cjs.');
  const job = await api.draft(request);
  assert.match(job.dependencies, /Leave none in this worktree/);
  edit(job, 'module.exports = 42\n');
  install(job.worktree);
  const failed = await end('It returns 42.');
  assert.equal(failed.decision, 'block');
  assert.match(failed.reason, /Failed check · .*node_modules\. Remove it/);
  // Still there: nobody is asked a second time.
  const same = await end('It returns 42.', { active: true });
  assert.equal(same.decision, undefined);
  assert.match(same.systemMessage, /nothing changed since/);
  rmSync(join(job.worktree, 'node_modules'), { recursive: true });
  assert.match(say('Look at it again.'), /holds changes not delivered yet/);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  assert.equal(await state(job.id), 'approval');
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
  assert.match(say('Fix the value but don’t commit.'), /Open no ticket/);
  await assert.rejects(api.draft(request), /Open no ticket/);
  say('Fix the value.');
  const job = await api.draft(request);
  edit(job, 'module.exports = 42\n');
  const told = say('Ne commit pas pour l’instant.');
  assert.ok(told.includes(job.id) && /without a commit/.test(told), told);
  assert.doesNotMatch(told, /Open no ticket/);
  await assert.rejects(api.manage({ id: job.id, action: 'finish', text: 'Fixed' }), /no commit/);
  assert.match((await end('It returns 42.')).systemMessage, /without a commit/);
  assert.equal(await end('Waiting'), undefined);
  say('Why 42?');
  assert.equal(await end('Because the check wants it.'), undefined);
  assert.equal(await state(job.id), 'working');
  // The very word the note above asks for. The change is still described by the
  // reply that wrote it.
  say('Commit');
  assert.match((await end('Here it is.')).systemMessage, /Reply “yes”/);
  const { ticket } = await client.get(job.id);
  assert.deepEqual([ticket.state, ticket.evidence.summary], ['approval', 'It returns 42.']);

  // Said of a commit already shown, it holds that one: there is nothing to
  // edit in the project folder.
  await delay(1600);
  const held = say('Don’t commit yet.');
  assert.match(held, /it waits as it is, nothing to call/);
  assert.doesNotMatch(held, /Open no ticket/);
  await api.ticket({ id: job.id });
  await end('It waits for your yes.');
  // With an order, it corrects that commit.
  await delay(1600);
  assert.doesNotMatch(say('Don’t commit yet, name the constant first.'), /Open no ticket/);
  assert.equal((await api.respond({ id: job.id })).state, 'working');
  edit(job, 'const total = 42;\nmodule.exports = total;\n');
  assert.match((await end('It is named.')).systemMessage, /without a commit/);
  assert.equal(await state(job.id), 'working');
});

test('A question is told where the delivered work is, and never how to open a ticket', async () => {
  const { api, say, send, deliver, cwd, branch } = await setup('asked');
  const question = 'Is the discount applied before tax?';
  assert.equal(say(question), '');
  assert.equal((await send(question)).trim(), '');
  assert.match(await send('Fix the discount.'), opening);
  const { id, worktree } = await deliver();
  say('yes');
  await api.respond({ id });
  const told = say(question);
  assert.ok(told.includes(worktree) && told.replace(worktree, '').length < 150, told);
  for (const words of ['Thanks.', 'Fix the discount.']) assert.doesNotMatch(say(words), /Delivered/);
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

test('A clear correction is reopened as the message arrives, without a call to respond', async () => {
  const { api, send, end, state, edit, deliver, branch, cwd } = await setup('reopened');
  const { id, worktree } = await deliver();
  for (const [n, words] of [
    'yes, and refuse blank names too, for members and tools. Trim the spaces around them.',
    'No, put it in the report instead: neverBorrowed, a list of tool ids. Drop the command.',
  ].entries()) {
    const { sha } = (await client.get(id)).ticket.evidence;
    const told = (await send(words)).trim();
    assert.match(told, new RegExp(`corrects ${id}, open again in `));
    assert.match(told, /whose last commit is that change.*no respond, draft or edit/);
    assert.ok(told.includes(worktree));
    assert.equal(git(worktree, 'rev-parse', 'HEAD'), sha);
    // Shorter than the line it replaces, and the call to respond is gone.
    assert.ok(told.replace(worktree, '').length <= 290, told);
    assert.equal(await state(id), 'working');
    const { ticket, events } = await client.get(id);
    assert.equal(ticket.lastAnswer, words);
    assert.ok(events.some((e) => e.detail === words));
    edit({ worktree }, `module.exports = 42 // ${n}\n`);
    // The commit holds this addition alone, and says so.
    const done = await end(`Done, as asked.\n\n**Commit:** \`fix: part ${n} of it\``);
    assert.match(done.systemMessage, /Reply “yes”/);
    assert.equal(git(worktree, 'log', '-1', '--format=%s'), `fix: part ${n} of it`);
    // Sent before the change could be read, the same words reopen nothing.
    if (!n) {
      assert.match(await send(words), /before its change could be read/);
      assert.equal(await state(id), 'approval');
      await api.ticket({ id });
      await end('Here it is.');
    }
    await delay(1600);
  }
  // Neither clearly a yes nor clearly a correction: the model reads it first.
  for (const words of ['Yes, but why is it slow?', 'No, leave it as is.']) {
    assert.match(await send(words), /Pass their answer or correction|^$/, words);
    assert.equal(await state(id), 'approval', words);
    await api.ticket({ id });
    await end('Here it is.');
    await delay(1600);
  }
  assert.equal(git(cwd, 'branch', '--list', branch), '');
});

test('Everyday words approve a local commit in one message, once its change could be read', async () => {
  const { api, send, end, state, deliver, cwd, branch } = await setup('grants');
  for (const [n, words] of ['LGTM!', 'Oui, vas-y.', 'Ship it'].entries()) {
    const { id, worktree } = await deliver(`module.exports = 42 // ${n}\n`);
    const sha = git(worktree, 'rev-parse', 'HEAD');
    assert.match(await send(words), /Pass their answer or correction to respond/, words);
    assert.equal((await api.respond({ id })).state, 'delivered', words);
    assert.equal(git(cwd, 'rev-parse', branch), sha, words);
    await end('Integrated.');
  }
  // Typed before the change was on the screen, they approve nothing.
  const { id } = await deliver('module.exports = 42 // last\n', 0);
  assert.match(await send('LGTM!'), /before its change could be read/);
  await assert.rejects(api.respond({ id }));
  assert.equal(await state(id), 'approval');
});

test('Typed before the end of the reply that shows the commit, an approval is asked for again', async () => {
  const { api, send, end, state, deliver } = await setup('too-soon');
  const { id } = await deliver();
  const transcript_path = join(home, 'too-soon.jsonl');
  const soon = /came before the end of the reply that shows this commit: nothing is integrated/;
  for (const words of ['Yes, and also add a note.', 'I reviewed and approve.']) {
    await send('Show me the change again.');
    // Claude Code holds what is typed during a reply, and notes when it was.
    const timestamp = new Date().toISOString();
    const rows = [
      { type: 'queue-operation', operation: 'enqueue', timestamp },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Here it is.' }] } },
    ];
    writeFileSync(transcript_path, rows.map((row) => JSON.stringify(row) + '\n').join(''));
    await delay(2300);
    await api.ticket({ id });
    await end('Here it is.');
    await delay(1600);
    const told = await send(words, { transcript_path });
    assert.match(told, soon, words);
    // What they order past it is an order all the same, apart from that commit.
    const more = /For a separate job, which starts without that change/;
    assert[/note/.test(words) ? 'match' : 'doesNotMatch'](told, more);
    assert.doesNotMatch(told, /approves the delivery/);
    await assert.rejects(api.respond({ id }), /reply “yes”/);
    assert.equal(await state(id), 'approval');
    await end('Reply yes to approve it.');
  }
  await send('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
});

test('A yes in other words is told apart as it arrives, and the next one is enough', async () => {
  const { api, send, end, state, deliver } = await setup('nearly');
  const { id } = await deliver();
  for (const words of ['Looks good!', 'Do it.']) {
    const told = (await send(words)).trim();
    assert.match(told, /nothing is integrated\. Ask them to reply “yes” to approve commit [0-9a-f]{12}/);
    assert.ok(told.startsWith(`Relais · ${id}`) && !told.includes('\n'), told);
    // A model that calls all the same hears nothing else.
    await assert.rejects(api.respond({ id }), /not recognised.*reply “yes”/);
    await end('Reply yes to approve it.');
    assert.equal(await state(id), 'approval');
  }
  assert.match(await send('yes'), /Pass their answer or correction to respond/);
  assert.equal((await api.respond({ id })).state, 'delivered');
});

test('A correction that goes through respond needs that one call', async () => {
  const { api, say, state, deliver } = await setup('one-call');
  const { id, worktree } = await deliver();
  const words = 'No, put it in the report instead: neverBorrowed, a list of tool ids. Drop the command.';
  assert.match(say(words), /Pass their answer or correction to respond/);
  const open = await api.respond({ id });
  assert.equal(open.state, 'working');
  assert.equal(open.worktree, worktree);
  assert.match(open.instruction, /belongs to this ticket, even beyond its criteria/);
  assert.ok(open.instruction.length <= 440, String(open.instruction.length));
  assert.equal((await client.get(id)).ticket.lastAnswer, words);
  assert.equal(await state(id), 'working');
});

test('A delivery overtaken by another one is refreshed as it is shown, and approved by nobody', async () => {
  const { api, say, send, folder, projects, jobs, cwd, branch } = await pair(
    'refreshed',
    ['a.txt', 'A\n'],
    ['b.txt', 'B\n'],
  );
  const [a, b] = jobs;
  saveScope(folder, 'Tests', projects, client.profile.device);
  // Another delivery waits: this approval still reaches the model.
  const told = await send('I reviewed and approve.');
  assert.match(told, /integrated it in relais\/refreshed\/integration, on this machine only/);
  assert.match(told, /main unchanged, nothing pushed\. Do not call respond/);
  assert.ok(told.split('\n')[0].length <= 205, told);
  const before = (await client.get(a.id)).ticket;
  const landed = git(cwd, 'rev-parse', branch);
  say('Show me the first change.');
  const shown = await api.ticket({ id: a.id });
  assert.equal(shown.point.kind, 'delivery');
  assert.match(shown.notice, /new commit/);
  const after = (await client.get(a.id)).ticket;
  assert.equal(after.state, 'approval');
  assert.notEqual(after.evidence.sha, before.evidence.sha);
  assert.deepEqual(after.evidence.gates, ['check', 'regression']);
  assert.deepEqual(after.calls, before.calls);
  assert.equal(git(cwd, 'show', `${after.evidence.sha}:b.txt`), 'B');
  assert.equal(git(cwd, 'rev-parse', branch), landed);
  await assert.rejects(api.respond({ id: a.id }));

  // A yes to a commit that the base has left behind is for that commit only.
  commit(cwd, 'c.txt', 'C\n');
  say('yes');
  const again = await api.respond({ id: a.id });
  assert.equal(again.point.kind, 'delivery');
  assert.notEqual(again.evidence.sha, after.evidence.sha);
  assert.equal(git(cwd, 'rev-parse', branch), landed);
  say('yes');
  const done = await api.respond({ id: a.id });
  assert.equal(done.state, 'delivered');
  assert.match(done.instruction, /main unchanged, nothing pushed\.$/);
  for (const [file, text] of ['A', 'B', 'C'].map((text) => [text.toLowerCase() + '.txt', text]))
    assert.equal(git(cwd, 'show', `${branch}:${file}`), text);
});

test('An approval settles the commit, and leaves to the model what they asked for past it', async () => {
  const chat = await setup('pushed');
  const { api, say, send, end, request, edit, cwd, branch } = chat;
  const origin = join(home, 'pushed.git');
  git(home, 'init', '-q', '--bare', origin);
  git(cwd, 'remote', 'add', 'origin', origin);
  saveScope(chat.folder, 'Tests', chat.projects, client.profile.device);
  const show = async (text, reply) => {
    say(text);
    const job = await api.draft({ ...request, title: text });
    edit(job, `module.exports = 42 // ${text}\n`);
    assert.match((await end(reply)).systemMessage, /Reply “yes”/);
    await delay(1600);
    return job;
  };
  const owed = `If they asked for more than this commit, such as a push, do it now: git push origin ${branch}, that command alone`;

  await show('Fix the value in answer.cjs. Commit and push.', 'It returns 42.');
  const told = await send('I reviewed and approve.');
  assert.ok(told.includes(`nothing pushed. Do not call respond. ${owed}`), told);
  await end('Pushed.');

  // The same words, whatever the approval.
  const { id } = await show('Fix it again and open a pull request.', 'It returns 42.');
  say('yes');
  const done = await api.respond({ id });
  assert.match(done.instruction, /more than this commit.*git push origin and that branch/);
  // Asked for later, it is git's work: the ticket has nothing left to approve.
  say('Merge it into main.');
  const later = await api.manage({ action: 'land', id });
  assert.match(later.instruction, /^Already integrated.* in main or pushed, do that now with git/);
  await end('It is pushed.');

  // What the last reply kept for later is owed too.
  await show('Fix the value once more.', 'It returns 42. I’ll rerun the import after your approval.');
  assert.ok((await send('I reviewed and approve.')).includes(owed));
  await end('The import is done.');

  // Asked before the yes that opened the ticket, and that yes was said again.
  say('How would you round the value? Once it is fixed, push it.');
  await end('To the nearest unit. Shall I do it?');
  await show('yes', 'It returns 42.');
  assert.ok((await send('I reviewed and approve.')).includes(owed));
  await end('Pushed.');

  // The same after two exchanges.
  say('How would you name the value? Once it is named, push it.');
  await end('Which name do you prefer, total or answer?');
  say('total');
  await end('Then I name it total. Shall I do it?');
  await show('oui', 'It returns 42.');
  assert.ok((await send('I reviewed and approve.')).includes(owed));
  await end('Pushed.');

  // A commit kept for one more message keeps what the reply left for after it.
  const after = 'Once you approve this commit, I’ll restart the server.';
  await show('Fix the value for the server.', `It returns 42. ${after}`);
  assert.match(await send('Looks good!'), /nothing is integrated/);
  await end('Reply yes to approve it.');
  assert.ok((await send('I reviewed and approve.')).includes(owed));
  await end('Restarted.');

  // So does a ticket whose checks fail, which a correction then sends back, and
  // which a question delays: the replies in between no longer say it.
  say('Fix the value for the import.');
  const job = await api.draft({ ...request, title: 'Import' });
  edit(job, 'module.exports = 41\n');
  const failed = await end('It returns 41.\n\nAfter approval:\n- clear the cache');
  assert.equal(failed.decision, 'block');
  edit(job, 'module.exports = 42 // import\n');
  assert.match((await end('Now 42.', { active: true })).systemMessage, /Reply “yes”/);
  await delay(1600);
  assert.match(await send('No, say why in the comment instead.'), /open again in/);
  edit(job, 'module.exports = 42 // the import needs it\n');
  assert.match((await end('The comment says why.')).systemMessage, /Reply “yes”/);
  await delay(1600);
  await send('Which import?');
  await api.ticket({ id: job.id });
  await end('The one of the catalogue. The change is above.');
  await delay(1600);
  assert.ok((await send('I reviewed and approve.')).includes(owed));
  await end('Cleared.');

  // An earlier push is settled, even one asked for just before: this approval
  // has nothing else to do.
  say('Push it.');
  await end('It is pushed.');
  await show('Fix the value a last time.', 'It returns 42.');
  const silent = JSON.parse(await send('I reviewed and approve.'));
  assert.equal(silent.continue, false);
  assert.ok(silent.stopReason.endsWith(`To push it: git push origin ${branch}`), silent.stopReason);
  // Integrated, it is no longer the change to show with ticket.
  assert.doesNotMatch(say('Show me the diff.'), /with the ticket tool/);
});

test('A refresh that cannot pass says so once, and a yes hands over what is left to fix', async () => {
  const late = "module.exports = require('fs').existsSync(__dirname + '/b.txt') ? 0 : 42\n";
  const broken = await pair('refresh-red', ['answer.cjs', late], ['b.txt', 'B\n']);
  let [a, b] = broken.jobs;
  broken.say('yes');
  await broken.api.respond({ id: b.id });
  broken.say('Show me the first change.');
  const red = await broken.api.ticket({ id: a.id });
  assert.match(red.failed, /Failed check/);
  assert.match(red.notice, /Nothing is approved or integrated/);
  assert.equal(await broken.state(a.id), 'paused');
  broken.say('Do it.');
  assert.equal((await broken.api.respond({ id: a.id })).state, 'working');
  broken.edit(a, 'module.exports = 42 // fixed\n');
  assert.match((await broken.end('Fixed.')).systemMessage, /Reply “yes”/);

  // A check without an answer there says nothing of the work, and adds nothing to it.
  const leaves = "require('fs').writeFileSync(__dirname + '/left.txt', 'x')";
  const quiet = `if (require('fs').existsSync(__dirname + '/b.txt')) (${leaves}, process.exit(75))\n`;
  const away = await pair('refresh-away', ['answer.cjs', quiet + late], ['b.txt', 'B\n']);
  [a, b] = away.jobs;
  away.say('yes');
  await away.api.respond({ id: b.id });
  away.say('Show me the first change.');
  const none = await away.api.ticket({ id: a.id });
  assert.match(none.failed, /check could not answer \(exit 75\)[^]*\nFiles left .* taken out of it\./);
  assert.match(none.notice, /gave no answer on it: that says nothing of the work/);
  assert.doesNotMatch(git(a.worktree, 'ls-files', '--cached', '--others'), /left\.txt/);
  assert.equal(await away.state(a.id), 'paused');

  const { api, say, end, state, jobs, cwd, branch } = await pair(
    'refresh-conflict',
    ['note.txt', 'one\n'],
    ['note.txt', 'two\n'],
  );
  [a, b] = jobs;
  say('yes');
  await api.respond({ id: b.id });
  const landed = git(cwd, 'rev-parse', branch);
  say('Show me the first change.');
  const stuck = await api.ticket({ id: a.id });
  assert.match(stuck.failed, /conflicts with this work in note\.txt/);
  assert.equal(await state(a.id), 'paused');
  assert.equal(git(cwd, 'rev-parse', branch), landed);
  say('Vas-y.');
  const open = await api.respond({ id: a.id });
  assert.equal(open.state, 'working');
  assert.match(open.instruction, /settle the conflicts in note\.txt/);
  const note = join(open.worktree, 'note.txt');
  assert.match(readFileSync(note, 'utf8'), /^<<<<<<< /m);
  // Left as they are, they are no change to deliver.
  const left = await end('Done.');
  assert.equal(left.decision, 'block');
  assert.match(left.reason, /note\.txt/);
  writeFileSync(note, 'one\ntwo\n');
  assert.match((await end('Both lines stay.', { active: true })).systemMessage, /Reply “yes”/);
  await delay(1600);
  say('yes');
  assert.equal((await api.respond({ id: a.id })).state, 'delivered');
  assert.equal(git(cwd, 'show', `${branch}:note.txt`), 'one\ntwo');

  // Settled with what the ticket already had, no file changes. The merge does.
  const own = await pair('refresh-own', ['note.txt', 'one\n'], ['note.txt', 'two\n']);
  [a, b] = own.jobs;
  own.say('yes');
  await own.api.respond({ id: b.id });
  own.say('Show me the first change.');
  await own.api.ticket({ id: a.id });
  own.say('Vas-y.');
  const mine = await own.api.respond({ id: a.id });
  writeFileSync(join(mine.worktree, 'note.txt'), 'one\n');
  assert.match((await own.end('Only the first line stays.')).systemMessage, /Reply “yes”/);
  await delay(1600);
  own.say('yes');
  assert.equal((await own.api.respond({ id: a.id })).state, 'delivered');
  assert.equal(git(own.cwd, 'show', `${own.branch}:note.txt`), 'one');
});
