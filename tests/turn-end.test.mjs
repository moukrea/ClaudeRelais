// The end of a reply runs the checks, commits and shows the change of the
// ticket the conversation was doing, without another request to the model.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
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
  repo,
  resolveScope,
  saveScope,
  serve,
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

async function setup(project, { views = {}, options = [], push = false, mode } = {}) {
  const cwd = join(home, project);
  repo(cwd, mode);
  if (push) {
    const remote = join(home, project + '.git');
    git(cwd, 'init', '--bare', '--initial-branch=main', '-q', remote);
    git(cwd, 'remote', 'add', 'origin', remote);
    git(cwd, 'push', '-q', 'origin', 'main');
    git(cwd, 'config', 'user.name', 'Studio');
    git(cwd, 'config', 'user.email', 'studio@example.invalid');
  }
  cli(cwd, 'init', '--project', project, ...checks, ...options, ...(push ? ['--merge', 'push'] : []));
  const scope = await resolveScope(client, cwd);
  const chat = conversation(scope.projects, cwd, true, scope, { atEnd: true, ...views });
  const start = async () => {
    chat.say('Fix the value in answer.cjs.');
    return chat.api.draft({ ...draft(project), route: 'here' });
  };
  const state = async (id) => (await client.get(id)).ticket;
  const branch = 'relais/' + project + '/integration';
  const edit = (job, value) =>
    writeFileSync(join(job.worktree, 'answer.cjs'), `module.exports = ${value}\n`);
  // Nobody reads a change in less time than that.
  const read = () => delay(1600);
  // What the conversation follows, as the lead writes it.
  const follow = () => saveScope(chat.folder, 'Tests', scope.projects, client.profile.device);
  return { ...chat, cwd, branch, start, state, edit, read, follow };
}
// The check of this project waits for a word from the test.
function slow(cwd, project) {
  const [running, go] = ['running', 'go'].map((name) => join(home, project + '.' + name));
  const wait = `const fs=require('fs');fs.writeFileSync(${JSON.stringify(running)},'');const end=Date.now()+60000;while(!fs.existsSync(${JSON.stringify(go)})&&Date.now()<end)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50)`;
  const file = join(home, project + '.check.cjs');
  writeFileSync(file, wait);
  cli(cwd, 'init', '--project', project, '--check', `node ${file}`, '--trusted', '--accept');
  return {
    go: () => writeFileSync(go, ''),
    started: async () => {
      for (let n = 0; n < 150 && !existsSync(running); n++) await delay(100);
      assert.ok(existsSync(running));
    },
  };
}

test('A finished reply delivers the change, and the next yes integrates that commit', async () => {
  const { api, say, end, start, state, edit, read, cwd, branch } = await setup('reply');
  assert.equal(await end('Nothing to do.'), undefined);
  const job = await start();
  assert.match(job.instruction, /end your reply with a brief summary/);
  edit(job, 42);
  const shown = await end('The answer is now 42.');
  assert.deepEqual(Object.keys(shown), ['systemMessage']);
  const ticket = await state(job.id);
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.summary, 'The answer is now 42.');
  assert.deepEqual(ticket.evidence.gates, ['check', 'regression']);
  for (const fact of [
    job.id,
    ticket.evidence.sha.slice(0, 12),
    branch,
    'Checks passed',
    '-module.exports = 40\n+module.exports = 42',
    'Reply “yes” to integrate this commit',
  ])
    assert.ok(shown.systemMessage.includes(fact), fact + ' in ' + shown.systemMessage);
  assert.equal(git(cwd, 'branch', '--list', branch), '');
  // Shown once. The model learns of it with the answer, and only then.
  assert.equal(await end('Waiting'), undefined);
  await read();
  const told = String(say('yes'));
  assert.ok(told.includes(job.id) && told.includes('respond'), told);
  assert.equal((await api.respond({ id: job.id })).state, 'delivered');
  assert.equal(git(cwd, 'rev-parse', branch), ticket.evidence.sha);
  assert.doesNotMatch(String(say('Thanks.')), /was shown to the person/);
});

test('A compacted conversation is told which ticket it is doing, and where', async () => {
  const { end, start, compact, edit } = await setup('compacted');
  assert.doesNotMatch(compact(), /You are doing/);
  const job = await start();
  const told = compact();
  assert.ok(
    told.includes(`You are doing ${job.id} Fix the answer\nEdit only in ${job.worktree} `),
    told,
  );
  assert.ok(told.length < 500, told);
  // Shown to the person, it is no longer being done.
  edit(job, 42);
  await end('The answer is now 42.');
  assert.doesNotMatch(compact(), /You are doing/);
  // Without the delivery at the end of a reply, the conversation finishes the ticket itself.
  const other = await setup('compacted-by-hand', { views: { atEnd: false } });
  const kept = await other.start();
  assert.ok(other.compact().includes(kept.worktree));
  other.say('Stop it.');
  await other.api.manage({ id: kept.id, action: 'stop' });
  assert.doesNotMatch(other.compact(), /You are doing/);
});

test('A question holds the delivery until the person speaks, whoever wakes the model', async () => {
  const { say, end, start, state, edit } = await setup('held');
  const job = await start();
  assert.equal(await end('I read the file. Should zero stay allowed?'), undefined);
  edit(job, 42);
  const asked = await end('It returns 42 now. Should zero stay allowed? (yes/no)');
  assert.match(asked.systemMessage, /follow your answer/);
  // Relais keeps the cache alive, or a background task ends: no answer yet.
  assert.equal(await end('Waiting'), undefined);
  edit(job, 42);
  assert.equal(await end('The report is ready.'), undefined);
  assert.equal((await state(job.id)).state, 'working');
  assert.match(String(say('What would change?')), /not delivered yet/);
  assert.match((await end('Zero would fail. Keep it?')).systemMessage, /follow your answer/);
  // The answer calls for no edit, and for no request either.
  assert.match(String(say('Yes, keep it.')), /when your reply ends/);
  assert.match((await end('Understood.')).systemMessage, /Reply “yes”/);
  const ticket = await state(job.id);
  assert.equal(ticket.state, 'approval');
  assert.equal(ticket.evidence.summary, 'Zero would fail. Keep it?');
});

test('A model that waits for its own ticket is told that nobody else does it', async () => {
  const { api, say, end, start, state, edit } = await setup('idle');
  const job = await start();
  // A small model takes "working" for an agent at work.
  const waits = await api.ticket({ id: job.id, wait: true });
  assert.deepEqual([waits.state, waits.worktree], ['working', job.worktree]);
  assert.match(waits.instruction, /does this ticket itself[\s\S]*end your reply/);
  assert.equal((await api.ticket({ id: job.id })).worktree, job.worktree);
  const asked = await end('The ticket is running. I will show you its result.');
  assert.equal(asked.decision, 'block');
  for (const fact of [job.id, job.worktree, 'does this ticket itself'])
    assert.ok(asked.reason.includes(fact), asked.reason);
  // Once for each message of the person.
  assert.equal(await end('I am waiting for it.', { active: true }), undefined);
  assert.equal(await end('Waiting'), undefined);
  const told = String(say('Fix the value in answer.cjs, it must return 42.'));
  assert.ok(told.includes(`${job.id} is still to do`) && told.includes(job.worktree), told);
  await assert.rejects(api.respond({ id: job.id }), /Nothing of R-\w+ is delivered yet/);
  assert.equal((await end('It is still running.')).decision, 'block');
  edit(job, 42);
  assert.match((await end('It returns 42.', { active: true })).systemMessage, /Reply “yes”/);
  assert.equal((await state(job.id)).state, 'approval');
});

test('A ticket left as it was for a reason is not sent back', async () => {
  const { say, end, start } = await setup('idle-for-a-reason');
  const tasks = [{ id: 'agent', status: 'running' }];
  await start();
  // Its own subagents work in copies, and it takes their changes afterwards.
  assert.equal(await end('Two agents are at work.', { tasks }), undefined);
  assert.doesNotMatch(String(say('Fix the value in answer.cjs too.')), /still to do/);
  assert.equal(await end('Which value do you want?'), undefined);
  assert.equal(await end('Waiting'), undefined);
  // They ask about something else: no order to go on with the work.
  for (const aside of ['Which files are there?', 'Run the tests.']) {
    assert.doesNotMatch(String(say(aside)), /still to do/);
    assert.equal(await end('Only answer.cjs, and they pass.'), undefined);
  }
  // It waits for them without a question in its last paragraph.
  for (const said of [
    'Should zero stay allowed?\n\nI recommend yes: the cart relies on it.',
    'I would rename the function first. I wait for your go-ahead before I edit anything.',
  ]) {
    assert.match(String(say('Fix the value in answer.cjs.')), /still to do/);
    assert.equal(await end(said), undefined);
  }
});

test('A ticket that needs no change is closed without another yes', async () => {
  const { api, end, start, state, edit } = await setup('needless');
  const job = await start();
  const asked = await end('answer.cjs is right as it is.');
  assert.match(asked.reason, /still to do[\s\S]*manage retire/);
  const closed = await api.manage({ id: job.id, action: 'retire', text: 'Nothing to change.' });
  assert.equal(closed.state, 'retired');
  assert.equal(await end('It needed no change.', { active: true }), undefined);
  // One that holds work is still theirs to give up.
  const other = await start();
  edit(other, 42);
  const retire = { id: other.id, action: 'retire', text: 'Nothing to change.' };
  await assert.rejects(api.manage(retire), /already started/);
  assert.equal((await state(other.id)).state, 'working');
});

test('A ticket nobody began costs no request when another change is approved', async () => {
  const { api, say, send, end, start, state, edit, read, follow } = await setup('beside-idle');
  follow();
  const idle = await start();
  assert.equal(await end('Which value do you want?'), undefined);
  say('Set the value to 42 in answer.cjs meanwhile.');
  const job = await api.draft({ ...draft('beside-idle'), title: 'Set it to 42', route: 'here' });
  edit(job, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  await read();
  assert.equal(JSON.parse(await send('I reviewed and approve.')).continue, false);
  assert.equal((await state(job.id)).state, 'delivered');
  assert.equal((await state(idle.id)).state, 'working');
});

test('A commit they refused is not shown again as long as nothing changed', async () => {
  const { api, say, end, start, state, edit, read } = await setup('refused');
  const job = await start();
  edit(job, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  await read();
  say('No, use 43 instead.');
  assert.equal((await api.respond({ id: job.id })).worktree, job.worktree);
  // A yes to this offer must not be a yes to the commit.
  const why = '43 breaks the check, so I left the value. Tell me if you want me to change both.';
  // Every correction asks for that last line: it is no other name for the commit.
  assert.equal(await end(why + '\n\nCommit: fix: keep 42 for the check'), undefined);
  assert.equal((await state(job.id)).state, 'working');
  assert.match(String(say('Change both.')), /waits for its correction/);
  const asked = await end('It is as it was.');
  assert.equal(asked.decision, 'block');
  assert.match(asked.reason, /waits for its correction[\s\S]*call manage finish to show it again/);
  assert.doesNotMatch(asked.reason, /retire/);
  // They keep it after all.
  say('Keep 42 then.');
  await api.manage({ id: job.id, action: 'finish', text: 'It returns 42.' });
  assert.equal((await state(job.id)).state, 'approval');
});

test('A review that asks for changes hands the work back to this conversation', async () => {
  const options = ['--review', 'always'];
  const { end, start, state, edit } = await setup('read-twice', { mode: 'reject', options });
  const job = await start();
  edit(job, 42);
  const asked = await end('It returns 42.');
  assert.equal(asked.decision, 'block');
  assert.match(asked.reason, /independent review asks for changes[\s\S]*\n> Case to fix\n/);
  assert.ok(asked.reason.includes(job.worktree), asked.reason);
  assert.equal((await state(job.id)).state, 'working');
  // Left as it is for a reason, the same content is not read twice.
  assert.equal(await end('That case cannot happen.', { active: true }), undefined);
  assert.equal((await state(job.id)).state, 'working');
  edit(job, '42 // checked');
  const again = await end('That case is covered now.');
  assert.match(again.reason, /second independent review[\s\S]*\n> Case to fix\nNothing was delivered/);
  assert.equal((await state(job.id)).state, 'paused');
});

test('Work the person interrupted is delivered at the end of a later reply', async () => {
  const { say, end, start, state, edit } = await setup('resumed');
  const job = await start();
  edit(job, 42);
  // Escape: no hook runs. A message typed during a turn does the same.
  assert.match(String(say('Go on.')), /holds changes not delivered yet/);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  assert.equal((await state(job.id)).evidence.summary, 'It returns 42.');
});

test('Background work of the change is asked about once, a server of before is not', async () => {
  const { end, start, state, edit } = await setup('background');
  const server = { id: 'server', status: 'running' };
  assert.equal(await end('The server is up.', { tasks: [server] }), undefined);
  const job = await start();
  edit(job, 42);
  const tasks = [server, { id: 'suite', status: 'running' }];
  // Already sent back once for this reply: the question comes with the next.
  const first = await end('It returns 42.', { tasks, active: true });
  assert.equal(first.decision, undefined);
  assert.match(first.systemMessage, /still running/);
  const asked = await end('It returns 42.', { tasks });
  assert.equal(asked.decision, 'block');
  assert.match(asked.reason, /background work still runs[\s\S]*manage finish/);
  const waits = await end('I wait for the suite.', { tasks, active: true });
  assert.equal(waits.decision, undefined);
  assert.match(waits.systemMessage, /still running/);
  assert.equal((await end('Not yet.', { tasks })).decision, undefined);
  assert.equal((await state(job.id)).state, 'working');
  assert.match((await end('The suite passed.', { tasks: [server] })).systemMessage, /Reply “yes”/);
});

test('A yes sent before the change could be read approves nothing', async () => {
  const { api, say, end, start, state, edit, read, cwd, branch } = await setup('early');
  const checks = slow(cwd, 'early');
  const job = await start();
  edit(job, 42);
  // Claude Code reports a message as it is typed, checks under way or not.
  const typed = await end('It returns 42.', {
    meanwhile: async () => {
      await checks.started();
      say('yes');
      checks.go();
    },
  });
  assert.equal(typed.decision, 'block');
  assert.match(typed.reason, /approves nothing[\s\S]*under your reply[\s\S]*call ticket/);
  await assert.rejects(api.respond({ id: job.id }));
  assert.equal((await state(job.id)).state, 'approval');
  assert.equal(git(cwd, 'branch', '--list', branch), '');
  // Shown under the answer without the model, once it asks nothing itself.
  const asked = await end('It returns 42. Is zero used elsewhere?', { active: true });
  assert.match(asked.systemMessage, /shown after your answer/);
  assert.match(String(say('No.')), /shows its change under your reply/);
  const shown = (await end('Good.')).systemMessage;
  assert.ok(shown.includes('+module.exports = 42') && shown.includes('Reply “yes”'), shown);
  await read();
  say('yes');
  assert.equal((await api.respond({ id: job.id })).state, 'delivered');

  const next = await start();
  edit(next, 43);
  assert.match((await end('It returns 43.')).systemMessage, /Reply “yes”/);
  assert.match(String(say('yes')), /before its change could be read/);
  await assert.rejects(api.respond({ id: next.id }));
  assert.equal((await state(next.id)).state, 'approval');
  assert.match((await end('It is below.')).systemMessage, /43[\s\S]*Reply “yes”/);
  assert.equal(await end('Waiting'), undefined);
  await read();
  say('yes');
  assert.equal((await api.respond({ id: next.id })).state, 'delivered');
});

test('Stopped from another terminal while its checks run, a ticket stays stopped', async () => {
  const { api, say, end, start, state, edit, cwd } = await setup('halted');
  const checks = slow(cwd, 'halted');
  const job = await start();
  edit(job, 42);
  const done = await end('It returns 42.', {
    meanwhile: async () => {
      await checks.started();
      cli(cwd, 'stop', job.id);
    },
  });
  assert.equal(done.decision, undefined);
  assert.ok(done.systemMessage.includes(job.id), done.systemMessage);
  assert.equal((await state(job.id)).state, 'paused');
  assert.equal(String(say('Fine.')).includes('not delivered yet'), false);
  // Taken up again, it already holds the change: no edit is left to make.
  checks.go();
  say(`Resume ${job.id}.`);
  assert.equal((await api.dispatch({ id: job.id })).state, 'working');
  assert.match((await end('Nothing is left to edit.')).systemMessage, /Reply “yes”/);
  assert.equal((await state(job.id)).state, 'approval');
});

test('A yes to stopping the ticket under way is heard', async () => {
  const { api, say, start, state, edit } = await setup('dropped');
  const job = await start();
  edit(job, 42);
  say('Forget about this change.');
  await api.ticket({ id: job.id });
  assert.equal((await api.manage({ action: 'stop', id: job.id })).action, 'stop');
  say('yes');
  await api.respond({ id: job.id });
  assert.equal((await state(job.id)).state, 'paused');
});

test('Edits made after the change was shown are said once', async () => {
  const { end, start, state, edit } = await setup('late');
  const job = await start();
  edit(job, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  assert.equal(await end('Waiting'), undefined);
  // The person's own Stop hook asked for a fix at the same time.
  edit(job, '42 // checked');
  const asked = await end('The linter is happy.', { active: true });
  assert.equal(asked.decision, 'block');
  assert.ok(asked.reason.includes(job.id), asked.reason);
  assert.match(asked.reason, /worktree changed since/);
  assert.equal(await end('I added a comment. Do you want it?', { active: true }), undefined);
  assert.equal((await state(job.id)).state, 'approval');
});

test('A worktree that cannot be delivered says so, then delivers once put right', async () => {
  const { say, end, start, state, edit } = await setup('moved');
  const job = await start();
  edit(job, 42);
  const branch = git(job.worktree, 'branch', '--show-current');
  git(job.worktree, 'switch', '-qc', 'elsewhere');
  const asked = await end('It returns 42.');
  assert.equal(asked.decision, 'block');
  assert.ok(asked.reason.includes(job.id) && /Nothing was checked/.test(asked.reason), asked.reason);
  const left = await end('The branch is wrong.', { active: true });
  assert.equal(left.decision, undefined);
  assert.ok(left.systemMessage.includes(job.id));
  assert.equal(await end('Waiting'), undefined);
  git(job.worktree, 'switch', '-q', branch);
  say('Go on.');
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  assert.equal((await state(job.id)).state, 'approval');
});

test('A failed check goes back to the model once for the same content', async () => {
  const { say, end, start, state, edit } = await setup('failing');
  const job = await start();
  edit(job, 41);
  const failed = await end('The answer is now 41.');
  assert.equal(failed.decision, 'block');
  assert.ok(failed.reason.includes(job.id), failed.reason);
  assert.match(failed.reason, /41[\s\S]*without weakening the checks/);
  const before = await state(job.id);
  assert.equal(before.state, 'working');
  const same = await end('This failure does not come from my change.', { active: true });
  assert.equal(same.decision, undefined);
  assert.match(same.systemMessage, /nothing changed since/);
  assert.equal((await state(job.id)).rev, before.rev);
  assert.match(String(say('Look at it again.')), /failed its checks and nothing changed/);
  assert.equal(await end('It still does not.'), undefined);
  edit(job, 42);
  assert.match((await end('Now 42.', { active: true })).systemMessage, /Reply “yes”/);
  assert.equal((await state(job.id)).evidence.summary, 'Now 42.');
});

test('Agents that fill the machine hold up nothing that the conversation does itself', async () => {
  const { api, say, end, start, state, edit, read, cwd, branch } = await setup('full');
  const agents = await Promise.all([1, 2, 3].map((n) => serve('slot', { id: 'R-000000000' + n })));
  const job = await start();
  edit(job, 41);
  assert.equal((await end('The answer is now 41.')).decision, 'block');
  edit(job, 42);
  assert.match((await end('Now 42.', { active: true })).systemMessage, /Checks passed/);
  const { evidence } = await state(job.id);
  await read();
  say('yes');
  assert.equal((await api.respond({ id: job.id })).state, 'delivered');
  assert.equal(git(cwd, 'rev-parse', branch), evidence.sha);
  await Promise.all(agents.map((agent) => agent.close()));
});

test('A one-line change is approved in the form that opens as the reply ends', async () => {
  const { say, end, start, state, edit, cwd, branch } = await setup('at-end-form');
  const job = await start();
  edit(job, 42);
  let asked = 0;
  const review = async (message, field) => {
    asked++;
    assert.equal(field.default, false);
    assert.match(field.title, /^Integrate commit [a-f0-9]{12}$/);
    assert.match(message, /-module.exports = 40\n\+module.exports = 42/);
    assert.equal(git(cwd, 'branch', '--list', branch), '');
    return 'approved';
  };
  const done = await end('The answer is now 42.', { review });
  assert.equal(asked, 1);
  assert.match(done.systemMessage, /integrated in relais\/at-end-form\/integration/);
  const ticket = await state(job.id);
  assert.equal(ticket.state, 'delivered');
  assert.equal(git(cwd, 'rev-parse', branch), ticket.evidence.sha);
  assert.match(String(say('Next.')), /approved it in the terminal/);
});

test('A push asked for is still to do once that form is approved', async () => {
  const project = 'at-end-owed';
  const { api, say, end, state, edit, cwd, branch } = await setup(project);
  git(cwd, 'remote', 'add', 'origin', join(home, project + '.git'));
  const review = async () => 'approved';
  const change = async (text, value, reply) => {
    say(text);
    const job = await api.draft({ ...draft(project), route: 'here' });
    edit(job, value);
    const done = await end(reply, { review });
    assert.equal((await state(job.id)).state, 'delivered');
    assert.match(
      done.systemMessage,
      /integration, on this machine only: main unchanged, nothing pushed\. To push it: git push/,
    );
    return done;
  };
  const push = `more than this commit, such as a push, do it now: git push origin ${branch}, that command alone`;
  const asked = await change('Fix the value in answer.cjs, then push it.', 42, 'It returns 42.');
  assert.equal(asked.decision, 'block');
  assert.ok(asked.reason.includes(push), asked.reason);
  assert.equal(await end('Pushed.', { active: true }), undefined);
  // So is what the reply itself kept for later.
  const after = 'It returns 42.\n\nAfter approval:\n- restart the server\n- tell Marc';
  assert.ok((await change('Tidy answer.cjs.', '42 // tidy', after)).reason.includes(push));
  assert.equal(await end('Restarted, and Marc knows.', { active: true }), undefined);
  // Nothing else to do: the form was the last word.
  const quiet = await change('Tidy it again.', '42 // tidier', 'It still returns 42.');
  assert.deepEqual(Object.keys(quiet), ['systemMessage']);
});

test('Declining that form leaves the commit pending for a later answer', async () => {
  const { api, say, end, start, state, edit, read, cwd, branch } = await setup('at-end-later');
  const job = await start();
  edit(job, 42);
  const left = await end('The answer is now 42.', { review: async () => 'later' });
  assert.match(left.systemMessage, /\+module.exports = 42\n\nReply “yes”/);
  assert.equal((await state(job.id)).state, 'approval');
  assert.equal(git(cwd, 'branch', '--list', branch), '');
  await read();
  say('yes');
  assert.equal((await api.respond({ id: job.id })).state, 'delivered');
});

test('A long change asks for its full review, and a push is announced', async () => {
  const { api, say, end, start, state, edit, read } = await setup('at-end-push', { push: true });
  const job = await start();
  edit(job, 42 + ' // checked'.repeat(700));
  const { systemMessage } = await end('The answer is now 42.');
  assert.match(systemMessage, /Full review · file:/);
  assert.match(systemMessage, /“I reviewed and approve”.*push it to the remote base/);
  assert.ok(systemMessage.length < 1500, systemMessage);
  await read();
  say('yes');
  await assert.rejects(api.respond({ id: job.id }), /recognised/);
  assert.equal((await state(job.id)).state, 'approval');
});

test('A project whose checks start to approve asks for the explicit step', async () => {
  const { end, start, state, edit } = await setup('relaxed');
  const job = await start();
  edit(job, 42);
  await client.admin('update-project', { project: 'relaxed', approval: 'checks' });
  const asked = await end('It returns 42.');
  assert.equal(asked.decision, 'block');
  assert.match(asked.reason, /checks now approve[\s\S]*manage finish/);
  assert.match((await end('Later.', { active: true })).systemMessage, /nothing is delivered yet/);
  assert.equal((await state(job.id)).state, 'working');
});

test('Where the checks approve, the end of a reply integrates nothing', async () => {
  const { api, end, start, state, edit } = await setup('automatic', { options: ['--auto-land'] });
  const job = await start();
  assert.match(job.instruction, /Call manage finish \(id, brief text\)/);
  edit(job, 42);
  assert.equal(await end('The answer is now 42.'), undefined);
  assert.equal((await state(job.id)).state, 'working');
  await api.manage({ action: 'finish', id: job.id, text: 'Returns 42.' });
  assert.notEqual((await state(job.id)).state, 'working');
});

test('A long change that nobody would approve is read by a second agent', async () => {
  const { api, start, state } = await setup('automatic-long', { options: ['--auto-land'] });
  const job = await start();
  const code = Array.from({ length: 450 }, (_, n) => `const line${n} = ${n}\n`).join('');
  writeFileSync(join(job.worktree, 'answer.cjs'), code + 'module.exports = 42\n');
  await api.manage({ action: 'finish', id: job.id, text: 'Returns 42.' });
  let done;
  for (let n = 0; n < 200; n++) {
    done = await state(job.id);
    if (!['working', 'review'].includes(done.state)) break;
    await delay(100);
  }
  assert.deepEqual([done.state, done.evidence.review], ['approval', 'No defects found']);
});

test('Interrupted while its checks run, a ticket goes on where it was', async () => {
  const { say, end, start, state, edit, cwd, branch } = await setup('interrupted');
  const checks = slow(cwd, 'interrupted');
  const job = await start();
  edit(job, 42);
  const nothing = await end('The answer is now 42.', {
    meanwhile: async (child) => {
      await checks.started();
      child.kill();
    },
  });
  assert.equal(nothing, undefined);
  // Stopped, then taken back.
  let ticket;
  for (let n = 0; n < 100; n++) {
    ticket = await state(job.id);
    if (ticket.state === 'working' && ticket.attempts > 1) break;
    await delay(100);
  }
  assert.deepEqual([ticket.state, ticket.attempts], ['working', 2]);
  assert.equal(git(cwd, 'branch', '--list', branch), '');
  assert.equal(readFileSync(join(job.worktree, 'answer.cjs'), 'utf8'), 'module.exports = 42\n');
  // Checked after a later reply, it is still described by the one that wrote it.
  checks.go();
  say('Go on.');
  assert.match((await end('I run them again.')).systemMessage, /Reply “yes”/);
  assert.equal((await state(job.id)).evidence.summary, 'The answer is now 42.');
});

test('A reply that changed two tickets asks for each of them by name', async () => {
  const names = ['pair-a', 'pair-b'];
  for (const name of names) {
    repo(join(home, 'pair', name));
    cli(join(home, 'pair', name), 'init', '--project', name, ...checks);
  }
  const projects = (await client.me()).projects.filter((p) => names.includes(p.id));
  const { api, say, end } = conversation(projects, join(home, 'pair'), true, undefined, { atEnd: true });
  const jobs = [];
  for (const name of names) {
    say(`Fix the value in ${name}.`);
    jobs.push(await api.draft({ ...draft(name), route: 'here' }));
  }
  for (const job of jobs) writeFileSync(join(job.worktree, 'answer.cjs'), 'module.exports = 42\n');
  const asked = await end('Both answers are 42.');
  assert.equal(asked.decision, 'block');
  for (const job of jobs) {
    assert.ok(asked.reason.includes(job.id), asked.reason);
    // The rules of one project say nothing of the checks of another.
    assert.match(job.instruction, /end your reply with a brief summary/);
  }
  assert.match(asked.reason, /“Commit: <title>” as the last line of its text/);
});

test('Of two tickets that one message starts, only the first has its short name', async () => {
  const names = ['twin-a', 'twin-b'];
  for (const name of names) {
    repo(join(home, 'twins', name));
    cli(join(home, 'twins', name), 'init', '--project', name, ...checks);
  }
  const projects = (await client.me()).projects.filter((p) => names.includes(p.id));
  const { api, say } = conversation(projects, join(home, 'twins'), true, undefined, { atEnd: true });
  const ids = [];
  for (const name of names) {
    say(`Draft a fix of the value in ${name}.`);
    const saved = await api.draft({ ...draft(name), route: 'here', start: false });
    ids.push(saved.split(' ')[0]);
  }
  say('Start both.');
  await api.dispatch({ ids });
  say('yes');
  const [first, second] = await api.respond({ id: ids[0] });
  assert.match(first.instruction, /\(also named \.[0-9a-f]{8}\)/);
  assert.ok(second.worktree && !second.instruction.includes('also named'), JSON.stringify(second));
  // Written before every command, the path of the worktree costs more than the rest of the ticket.
  assert.match(first.instruction, /After one cd your shell stays in it: run commands without cd/);
  // And each file sent on its own costs a read of the conversation.
  assert.match(first.instruction, /send all your edits together, with the test run/);
});

test('A long change made here is read by a second agent only above a limit they set', async () => {
  const code = Array.from({ length: 450 }, (_, n) => `const line${n} = ${n}\n`).join('');
  for (const [project, options, review] of [
    ['long-here', [], undefined],
    ['long-read', ['--review-lines', '400'], 'No defects found'],
  ]) {
    const { end, start, state } = await setup(project, { options });
    const job = await start();
    writeFileSync(join(job.worktree, 'answer.cjs'), code + 'module.exports = 42\n');
    await end('It returns 42.');
    const done = await state(job.id);
    assert.deepEqual([done.state, done.evidence.review], ['approval', review]);
  }
});

test('The words of a full review integrate the commit as the message arrives', async () => {
  const { api, send, end, start, state, edit, read, follow, cwd, branch } = await setup('reviewed');
  follow();
  const job = await start();
  edit(job, 42 + ' // checked'.repeat(700));
  assert.match((await end('It returns 42.')).systemMessage, /“I reviewed and approve”/);
  await read();
  // Nothing is left to say: the person reads one line, and no model is called.
  const told = JSON.parse(await send('I reviewed and approve.'));
  assert.equal(told.continue, false);
  assert.match(
    told.stopReason,
    /approved · commit [0-9a-f]{12} integrated in relais\/reviewed\/integration, on this machine only: main unchanged, nothing pushed\.$/,
  );
  const ticket = await state(job.id);
  assert.equal(ticket.state, 'delivered');
  assert.equal(git(cwd, 'rev-parse', branch), ticket.evidence.sha);
  // A model that never heard it, the hook being too slow, gets the same answer.
  const heard = await api.respond({ id: job.id });
  assert.equal(heard.state, 'delivered');
  assert.match(heard.instruction, /main unchanged, nothing pushed\.$/);
  assert.equal((await state(job.id)).rev, ticket.rev);
  assert.equal(git(cwd, 'rev-parse', branch), ticket.evidence.sha);

  // The same words later approve nothing: no delivery is on the table.
  assert.doesNotMatch(await send('I reviewed and approve.'), /integrated/);
});

test('An edit in the folder of the person is sent to a ticket once, and passes when it insists', async () => {
  const { say, send, move, touch, start, end, edit, read, cwd } = await setup('astray');
  const file = join(cwd, 'answer.cjs');
  assert.equal(touch(file), undefined);
  say('Fix the value in answer.cjs.');
  const told = touch(file);
  assert.match(told, /goes in a ticket.*Begin with: cd \S+ # <commit title>/);
  // The other edits of the same request leave before it has read that.
  assert.equal(touch(join(cwd, 'new.cjs')), told);
  await delay(1100);
  assert.equal(touch(file), undefined);

  // The next message starts again, and names the worktree that is open.
  const job = await start();
  assert.equal(touch(join(job.worktree, 'answer.cjs')), undefined);
  assert.ok(touch(file).includes(`Edit only in ${job.worktree}`));
  edit(job, 42);
  await end('It returns 42.');
  await read();

  say('Is that value normal?');
  assert.match(touch(file), /asked a question: answer it/);

  // They were already working on that file, and on another one.
  const before = readFileSync(file, 'utf8');
  writeFileSync(file, 'module.exports = 41\n');
  writeFileSync(join(cwd, 'mode.txt'), 'theirs');
  say('Change it in my folder, without committing.');
  assert.equal(touch(file), undefined);
  // What follows builds on that change, which no ticket would start from.
  writeFileSync(file, 'module.exports = 43\n');
  await end('It returns 43.');
  assert.doesNotMatch(await send('Now rename the value.'), opening);
  assert.equal(touch(file), undefined);
  // A branch of the conversation finds that change too.
  move('fork');
  assert.doesNotMatch(await send('Now rename it again.'), opening);
  // Undone, it holds nothing back, whatever they change themselves since.
  writeFileSync(file, before);
  assert.match(await send('Now rename the value.'), opening);
  assert.match(touch(file), /goes in a ticket/);
  writeFileSync(join(cwd, 'theirs.txt'), 'Later');
  assert.match(await send('Rename the value again.'), opening);

  // Settings, ignored files, other folders and subagents are none of its business.
  writeFileSync(join(cwd, '.git', 'info', 'exclude'), 'local.env\n');
  say('Fix the value in answer.cjs again.');
  for (const other of [join(cwd, '.claude', 'settings.json'), join(cwd, 'local.env'), join(home, 'x')])
    assert.equal(touch(other), undefined, other);
  assert.equal(touch(file, { agent_id: 'a1' }), undefined);
  assert.match(touch(file), /goes in a ticket/);

  // No ticket can start from a command of theirs that edits files.
  say('/tidy answer.cjs');
  assert.equal(touch(file), undefined);
  // The conflicts of a merge are in their folder, and nowhere else.
  const merging = join(cwd, '.git', 'MERGE_HEAD');
  writeFileSync(merging, git(cwd, 'rev-parse', 'HEAD') + '\n');
  assert.doesNotMatch(await send('Resolve the conflicts in answer.cjs.'), opening);
  assert.equal(touch(file), undefined);
  rmSync(merging);
  assert.match(touch(file), /goes in a ticket/);

  // Nor is a folder where no ticket could run.
  const plain = join(home, 'astray-plain');
  mkdirSync(plain);
  cli(plain, 'init', '--project', 'astray-plain');
  say('Write the notes.');
  assert.equal(touch(join(plain, 'notes.md')), undefined);
});

test('A message typed while the model works adds to the one before', async () => {
  const transcript_path = join(home, 'adds.jsonl');
  const order = 'Find out why the value is wrong, then fix it without touching the tests.';
  const row = (type, text) => JSON.stringify({ type, message: { content: [{ type: 'text', text }] } });
  const rows = [row('user', order), row('assistant', 'I read answer.cjs first.')];
  const question = 'Why only on Mondays?';
  const cut = [...rows, row('user', '[Request interrupted by user]')];
  const ask = async (project, after, closing) => {
    const chat = await setup(project);
    await chat.send(order);
    writeFileSync(transcript_path, after.join('\n') + '\n');
    if (closing) await chat.end(closing);
    const told = await chat.send(question, { transcript_path });
    assert.doesNotMatch(told, opening);
    return { ...chat, request: { ...draft(project), route: 'here' } };
  };
  const { api, state, request } = await ask('adds', rows);
  const job = await api.draft(request);
  assert.equal((await state(job.id)).keepTests, true);
  // Both messages together start one job.
  assert.match(await api.draft({ ...request, title: 'Another value' }), /already started/);

  // Cut short or answered, the order starts nothing any more.
  for (const [project, after, closing] of [
    ['adds-cut', cut],
    // The question itself may already be written there.
    ['adds-cut-asked', [...cut, row('user', question)]],
    ['adds-answered', rows, 'The value was never updated.'],
  ]) {
    const late = await ask(project, after, closing);
    await assert.rejects(late.api.draft(late.request), /authorise/);
  }

  // What they asked not to do stands until they speak of it.
  const { send } = await setup('adds-held');
  for (const text of ['Fix the value but don’t commit.', 'It is in answer.cjs.', 'Make it 42.'])
    assert.match(await send(text), /Open no ticket/);
  assert.doesNotMatch(await send('Fine, commit it.'), /Open no ticket/);
});

test('What their folder holds and the worktree does not is told with the ticket', async () => {
  const { api, start, cwd } = await setup('lacks');
  const commit = (text) => {
    writeFileSync(join(cwd, 'cart.cjs'), text);
    git(cwd, 'add', 'cart.cjs');
    const who = ['-c', 'user.name=Studio', '-c', 'user.email=studio@example.invalid'];
    git(cwd, ...who, 'commit', '-qm', 'Cart');
  };
  const plain = await start();
  assert.equal(plain.notice, undefined);
  await api.manage({ id: plain.id, action: 'retire', text: 'Nothing to change.' });

  git(cwd, 'switch', '-qc', 'feat/cart');
  commit('module.exports = []\n');
  commit('module.exports = [1]\n');
  for (const name of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) writeFileSync(join(cwd, name), 'Mine');
  const { notice, worktree } = await start();
  assert.match(notice, /on feat\/cart, with 2 commits this worktree does not have/);
  assert.match(notice, /Not committed in their folder.*: a\.txt, b\.txt, c\.txt and 1 more\./);
  assert.equal(existsSync(join(worktree, 'cart.cjs')), false);
});

test('A ticket is done in the conversation unless an agent is asked for', async () => {
  const { api, say, edit, end } = await setup('no-route');
  say('Fix the value in answer.cjs.');
  const job = await api.draft({ ...draft('no-route'), route: undefined });
  assert.match(job.instruction, /^You do it, not an agent/);
  edit(job, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
});

test('In a conversation on several projects, a change without a commit is remembered too', async () => {
  const names = ['spread-a', 'spread-b'];
  const root = join(home, 'spread');
  for (const name of names) {
    repo(join(root, name));
    cli(join(root, name), 'init', '--project', name, ...checks);
  }
  const projects = (await client.me()).projects.filter((p) => names.includes(p.id));
  const views = { atEnd: true };
  const { say, send, end, touch, folder } = conversation(projects, root, true, undefined, views);
  saveScope(folder, 'Tests', projects, client.profile.device);
  const [file, other] = names.map((name) => join(root, name, 'answer.cjs'));
  assert.match(String(say('Fix the value in spread-a but don’t commit.')), /Open no ticket/);
  writeFileSync(file, 'module.exports = 42\n');
  await end('It returns 42.');
  assert.doesNotMatch(await send('Now rename the value.'), /For a new ticket here|begin with: cd/);
  assert.equal(touch(file), undefined);
  // A command opens a ticket on the folder they work in, and this is another.
  assert.match(touch(other), /goes in a ticket.*Call mcp__relais__draft now/);
});

test('The message after an approval without a reply is heard like any other', async () => {
  const { api, say, send, end, start, edit, read, follow } = await setup('silent');
  follow();
  const job = await start();
  edit(job, 42);
  await end('It returns 42.');
  await read();
  assert.match(await send('J’ai relu et je valide.'), /^\{"continue":false/);
  // A yes right after it approves nothing and starts nothing.
  assert.equal(String(say('yes')), '');
  await assert.rejects(api.respond({ id: job.id }));
  const request = { ...draft('silent'), title: 'Another value', route: 'here' };
  await assert.rejects(api.draft(request), /authorise/);
  assert.equal(await end('Nothing waits for an answer.'), undefined);
  assert.match(await send('Fix the value in answer.cjs.'), opening);
  edit(await api.draft(request), '42 // again');
  assert.match((await end('Again.')).systemMessage, /Reply “yes”/);
});

test('Any other approval stays with the model', async () => {
  for (const [project, words, ended] of [
    ['plain-yes', 'yes', true],
    // It may answer something else the reply asked to check.
    ['plain-checked', 'J’ai vérifié, je confirme.', true],
    // Sent while the model still writes the change on the screen.
    ['plain-midway', 'I reviewed and approve.', false],
  ]) {
    const { api, send, end, start, state, edit } = await setup(project);
    const job = await start();
    edit(job, 42);
    assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
    // Sent before anyone could read it, even a full approval does nothing.
    assert.match(await send('I reviewed and approve.'), /before its change could be read/);
    assert.equal((await state(job.id)).state, 'approval');
    await api.ticket({ id: job.id });
    if (ended) await end('Here is the change.');
    assert.doesNotMatch(await send(words), /integrated/);
    assert.equal((await state(job.id)).state, 'approval');
    assert.equal((await api.respond({ id: job.id })).state, 'delivered');
  }

  const pushed = await setup('plain-push', { push: true });
  const next = await pushed.start();
  pushed.edit(next, 42);
  await pushed.end('It returns 42.');
  await pushed.read();
  assert.doesNotMatch(await pushed.send('I reviewed and approve.'), /integrated it/);
  assert.equal((await pushed.state(next.id)).state, 'approval');
});

test('An approval that cannot be applied says why at once', async () => {
  const { send, end, start, state, edit, read, cwd, branch } = await setup('overtaken');
  const job = await start();
  edit(job, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  writeFileSync(join(cwd, 'other.txt'), 'Later work\n');
  git(cwd, 'add', '.');
  git(
    cwd,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=studio@example.invalid',
    'commit',
    '-qm',
    'Later',
  );
  await read();
  assert.match(await send('I reviewed and approve.'), /could not integrate it: .*base/i);
  assert.equal((await state(job.id)).state, 'approval');
  assert.equal(git(cwd, 'branch', '--list', branch), '');
});

test('A commit approved elsewhere is not called a failure', async () => {
  const { send, end, start, state, edit, read } = await setup('elsewhere');
  const job = await start();
  edit(job, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  const shown = await state(job.id);
  await client.change(shown, 'approve', { sha: shown.evidence.sha });
  await read();
  const told = await send('I reviewed and approve.');
  assert.match(told, /is approved, its integration is still pending/);
  assert.doesNotMatch(told, /could not integrate/);
});

test('The first reads can leave with the draft, in a folder that stays with its ticket', async () => {
  const { api, send, edit, end, read } = await setup('together');
  let told;
  const named = async (words, more) => opening.exec((told = await send(words, more)))?.[1];
  const first = await named('Fix the value in answer.cjs.');
  assert.doesNotMatch(told, /Delivered work/);
  assert.equal(existsSync(first), false);
  const job = await api.draft({ ...draft('together'), route: 'here' });
  assert.equal(realpathSync(first), job.worktree);
  // Both names are said to be one folder, or the model checks it by itself.
  assert.ok(job.instruction.includes(`this worktree (also named ${basename(first)})`));
  assert.match(readFileSync(join(first, 'answer.cjs'), 'utf8'), /40/);
  edit(job, 42);
  await end('It returns 42.');
  await read();
  assert.equal(await named('I reviewed and approve.'), undefined);

  // The folder of the last delivery holds it whole: nothing to read through Git.
  const second = await named('Fix the value in answer.cjs again.', { cwd: job.worktree });
  assert.match(told, /Delivered work is in the folder your shell is in, not in the project folder/);
  assert.notEqual(second, first);
  const next = await api.draft({ ...draft('together'), route: 'here' });
  assert.equal(realpathSync(second), next.worktree);
  assert.equal(realpathSync(first), job.worktree);

  assert.ok((await send('What does answer.cjs return?')).includes(`work is in ${job.worktree}, not`));
  // Changed since, it holds something else. The folder of a ticket under way is
  // about to.
  writeFileSync(join(job.worktree, 'answer.cjs'), 'module.exports = 41\n');
  assert.match(
    await send('What does answer.cjs return?', { cwd: next.worktree }),
    /Delivered work is on relais\/together\/integration, not in the project folder/,
  );
});
