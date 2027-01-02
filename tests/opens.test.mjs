// The first call that names the worktree of a message opens its ticket: the
// model asks for nothing, loads no tool and copies nothing.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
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
  keyFor,
  opening,
  promptFile,
  repo,
  resolveScope,
  root,
  sandbox,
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

async function setup(project, ...more) {
  const cwd = join(home, project);
  repo(cwd);
  cli(cwd, 'init', '--project', project, ...checks, ...more);
  const scope = await resolveScope(client, cwd);
  const chat = conversation(scope.projects, cwd, true, scope, { atEnd: true });
  const tickets = async () => (await client.list({ project, limit: 60 })).tickets;
  // The worktree the last message was told of.
  const place = () => {
    const turn = JSON.parse(readFileSync(promptFile(chat.folder, chat.session), 'utf8'));
    return join(root(), 'trees', '.' + keyFor(turn.tree ?? turn.nonce).slice(0, 8));
  };
  const ask = async (text, more) => {
    const told = await chat.send(text, more);
    const tree = opening.exec(told)?.[1];
    if (tree) assert.equal(tree, place());
    return { told, tree };
  };
  // The ticket under way is given up, and the reply ends.
  const drop = async () => {
    for (const { id, state } of await tickets())
      if (state === 'working') {
        cli(cwd, 'stop', id);
        cli(cwd, 'retire', id);
      }
    await chat.end('Done.');
  };
  return { ...chat, cwd, tickets, place, ask, drop, branch: `relais/${project}/integration` };
}
const answer = (tree, text) => writeFileSync(join(tree, 'answer.cjs'), `module.exports = ${text}\n`);
const subject = (tree) => git(realpathSync(tree), 'log', '-1', '--format=%s');
const who = ['-c', 'user.name=Studio', '-c', 'user.email=studio@example.invalid'];
// The base goes on without the ticket.
const later = (cwd, ...files) => {
  for (const file of files) writeFileSync(join(cwd, file), '{}\n');
  git(cwd, 'add', '.');
  git(cwd, ...who, 'commit', '-qm', 'Later work');
};
const refused = (heard) => {
  assert.equal(heard?.permissionDecision, 'deny', JSON.stringify(heard));
  return heard.permissionDecisionReason;
};
// Claude Code tells with it whether the reply before was cut short.
function transcript(name, ...said) {
  const path = join(home, name + '.jsonl');
  const rows = said.map((text, n) => ({
    type: n % 2 ? 'assistant' : 'user',
    message: { content: [{ type: 'text', text }] },
  }));
  writeFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n'));
  return { transcript_path: path };
}

test('The first command of a message opens its ticket, before it runs', async () => {
  const { ask, reach, end, api, tickets, cwd, branch } = await setup('opens');
  const words = 'Fix the value in answer.cjs: it must be 42.';
  const { told, tree } = await ask(words);
  assert.ok(tree, told);
  assert.doesNotMatch(told, /draft/);
  assert.ok(told.replace(tree, 'PATH').trim().length <= 260, told);
  assert.equal(existsSync(tree), false);
  assert.equal((await tickets()).length, 0);

  // A command elsewhere opens nothing.
  assert.equal(await reach('cat answer.cjs'), undefined);
  assert.equal((await tickets()).length, 0);

  const title = 'fix: return the right value';
  const heard = await reach(`cd ${tree} # ${title}\ncat answer.cjs`);
  assert.equal(heard.hookEventName, 'PreToolUse');
  assert.equal(heard.permissionDecision, undefined);
  assert.equal(readFileSync(join(tree, 'answer.cjs'), 'utf8'), 'module.exports = 40\n');
  const [{ id }] = await tickets();
  const { ticket } = await client.get(id);
  assert.equal(ticket.title, title);
  assert.equal(ticket.criteria, words);
  assert.equal(ticket.state, 'working');
  assert.equal(ticket.route, 'here');
  const said = heard.additionalContext;
  assert.ok(said.includes(id) && said.includes(realpathSync(tree)), said);
  assert.match(said, /You do it, not an agent/);
  assert.match(said, /end your reply with a brief summary/);
  assert.match(said, /The person gets the whole diff from Relais/);
  assert.ok(said.replace(realpathSync(tree), 'PATH').length <= 875, `${said.length}: ${said}`);

  // The next ones run as they are, whatever comment they hold.
  assert.equal(await reach(`cd ${tree} && node answer.cjs`), undefined);
  assert.equal(await reach(`cd ${tree} # run it\nnode answer.cjs`), undefined);
  assert.equal(await reach(join(tree, 'answer.cjs'), 'Read'), undefined);
  answer(tree, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  await delay(1600);
  await ask('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.equal(git(cwd, 'log', '-1', '--format=%s', branch), title);
});

test('Commands on the line of a title stay out of it, and the model hears that none ran', async () => {
  const { ask, reach, tickets } = await setup('opens-line');
  const { tree } = await ask('Fix the value in answer.cjs: it must be 42.');
  const title = 'Fix the value; keep the rest';
  const { additionalContext } = await reach(`cd ${tree} # ${title} && git status --short && cat a.js`);
  assert.deepEqual(
    (await tickets()).map((t) => t.title),
    [title],
  );
  assert.match(additionalContext, /You do it, not an agent[^]*none of those commands ran/);
  // The next line is where they go.
  assert.equal(await reach(`cd ${tree} # look around\ngit status --short && cat a.js`), undefined);
});

test('The rules are said to the first ticket of a conversation, and again once it is compacted', async () => {
  const { ask, reach, end, compact, tickets, cwd } = await setup('opens-rules');
  const sizes = [];
  for (const [n, words] of ['Fix the value.', 'Fix the value again.', 'Fix it once more.'].entries()) {
    if (n === 2) compact();
    const { told, tree } = await ask(words);
    const { additionalContext } = await reach(`cd ${tree} # fix: value ${n}`);
    sizes.push([
      told.replace(tree, 'PATH').trim().length,
      additionalContext.replace(realpathSync(tree), 'PATH').length,
    ]);
    assert.equal(/brief summary/.test(additionalContext), n !== 1, additionalContext);
    const [{ id }] = (await tickets()).filter((t) => t.state === 'working');
    cli(cwd, 'stop', id);
    cli(cwd, 'retire', id);
    await end('Done.');
  }
  assert.ok(sizes[1][0] <= 100 && sizes[1][1] <= 260, JSON.stringify(sizes));
  assert.ok(sizes[2][0] > 100 && sizes[2][1] > 400, JSON.stringify(sizes));
});

test('A yes opens a ticket on what was proposed', async () => {
  const { ask, reach, end, drop, tickets } = await setup('opens-yes');
  for (const words of ['oui vas-y', 'Oui.', 'ok', 'Yes, fix it.']) {
    await ask('Is the value right?');
    await end('No: it is 40 instead of 42. I can fix it in answer.cjs. Do you want me to?');
    await delay(1100);
    const { told, tree } = await ask(words);
    assert.ok(tree, `${words} · ${told}`);
    await reach(`cd ${tree} && cat answer.cjs`);
    const [{ id }] = (await tickets()).filter((t) => t.state === 'working');
    const { title, criteria } = (await client.get(id)).ticket;
    assert.match(criteria, /^Proposed to them just before:\nNo: it is 40 instead of 42\./);
    assert.ok(criteria.endsWith(words), criteria);
    if (words !== 'Yes, fix it.') assert.equal(title, 'No: it is 40 instead of 42');
    await drop();
  }
  // Said to a question about the ticket under way, it starts no other.
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  await end('Should zero stay allowed?');
  await delay(1100);
  assert.equal((await ask('Yes.')).tree, undefined);
  // A separate job is told apart from it.
  await end('It will.');
  const { told } = await ask('Add a note.');
  assert.match(told, /completes the work under way goes in its worktree\. For a separate job/);
  assert.match(told, opening);
});

test('An opening that failed is tried again with the same command', async (t) => {
  if (!sandbox) return t.skip('Bubblewrap unavailable');
  const { ask, reach, end, api, tickets, cwd, place } = await setup('opens-again');
  const [here, away] = [join(cwd, 'node_modules'), join(home, 'opens-again.modules')];
  writeFileSync(join(cwd, '.gitignore'), 'node_modules/\n');
  later(cwd, 'package.json', 'package-lock.json');
  mkdirSync(here);
  cli(cwd, 'init', '--project', 'opens-again', '--deps', 'node_modules');
  renameSync(here, away);
  const { tree } = await ask('Fix the value in answer.cjs.');
  for (let n = 0; n < 2; n++)
    assert.match(refused(await reach(`cd ${tree} # fix: value`)), /Install dependencies/);
  renameSync(away, here);
  const { additionalContext } = await reach(`cd ${tree} # fix: return 42`);
  assert.match(additionalContext, /is open/);
  assert.equal((await tickets()).length, 1);
  answer(tree, 42);
  assert.match((await end('It returns 42.')).systemMessage, /Reply “yes”/);
  assert.equal(subject(tree), 'fix: return 42');
  await delay(1600);
  await ask('yes');
  assert.equal((await api.respond({ id: (await tickets())[0].id })).state, 'delivered');
  await end('Integrated.');
  // Put right by the person, it goes on after what they answer.
  renameSync(here, away);
  const order = 'Set mode.txt to dark.';
  const next = (await ask(order)).tree;
  assert.match(refused(await reach(`cd ${next} # feat: dark mode`)), /Install dependencies/);
  const missing = 'node_modules is missing there. Tell me when it is installed.';
  await end(missing);
  renameSync(away, here);
  await delay(1100);
  await ask('It is installed.', transcript('opens-installed', order, missing));
  assert.equal(place(), next);
  const opened = await reach(`cd ${next} # feat: dark mode`);
  assert.match(opened.additionalContext, /is open/);
  const all = await tickets();
  assert.deepEqual(all.map((t) => t.state).sort(), ['delivered', 'working']);
});

test('A one-line change opened by a command is approved in the form as any other', async () => {
  const { ask, reach, end } = await setup('opens-form');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  answer(tree, 42);
  let title;
  const review = async (_, field) => {
    title = field.title;
    return 'approved';
  };
  const { systemMessage } = await end('It returns 42.', { review });
  assert.match(title, /^Integrate commit [a-f0-9]{12}$/);
  assert.match(systemMessage, /integrated in relais\/opens-form\/integration/);
});

test('Work saved as it was stopped takes the name of the whole', async () => {
  const { ask, reach, end, api, tickets, cwd } = await setup('opens-resumed');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: return 42`);
  answer(tree, 41);
  const [{ id }] = await tickets();
  cli(cwd, 'stop', id);
  await end('Stopped.');
  await ask(`Resume ${id}.`);
  const job = await api.dispatch({ id });
  assert.doesNotMatch(job.instruction, /for this commit alone/);
  answer(job.worktree, 42);
  await end('It returns the right value now, and the check passes.');
  assert.equal(subject(job.worktree), 'fix: return 42');
});

test('Another name for the commit needs no other run of the checks', async (t) => {
  const project = 'opens-renamed';
  const disk = (process.env.RELAIS_TEST_DISK = join(home, project + '.disk'));
  t.after(() => delete process.env.RELAIS_TEST_DISK);
  const { ask, reach, end, api, tickets, cwd, branch } = await setup(project);
  const [runs, script] = [join(home, project + '.runs'), join(home, project + '.check.cjs')];
  writeFileSync(script, `require('fs').appendFileSync(${JSON.stringify(runs)}, 'x')`);
  cli(cwd, 'init', '--project', project, '--check', `node ${script}`, '--trusted', '--accept');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  answer(tree, 42);
  await end('It returns 42.');
  const ran = readFileSync(runs, 'utf8');
  await delay(1600);
  const [{ id }] = await tickets();
  await ask('The title of the commit is wrong, it must be “fix: return 42”.');
  await api.respond({ id });
  writeFileSync(disk, '');
  const { systemMessage } = await end('Renamed.\n\nCommit: fix: return 42');
  assert.match(systemMessage, /Reply “yes”/);
  assert.equal(subject(tree), 'fix: return 42');
  // It is another commit for the disk, which has it at once.
  assert.match(readFileSync(disk, 'utf8'), /"paths"/);
  assert.equal(git(realpathSync(tree), 'rev-list', '--count', 'main..HEAD'), '1');
  assert.equal(readFileSync(runs, 'utf8'), ran);
  const { proposal } = JSON.parse(readFileSync(join(root(), 'jobs', id, 'work.json'), 'utf8'));
  assert.equal(proposal.whole, 'fix: return 42');
  // What the change does is still said in the words that described it.
  assert.equal((await client.get(id)).ticket.evidence.summary, 'It returns 42.');
  await delay(1600);
  await ask('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.equal(git(cwd, 'log', '-1', '--format=%s', branch), 'fix: return 42');
});

test('Another name is given to the commit they speak of, and to no other', async () => {
  const { ask, reach, end, api, tickets } = await setup('opens-renames');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  answer(tree, 42);
  await end('It returns 42.');
  const [{ id }] = await tickets();
  await delay(1600);
  await ask('No, the value must come from a constant.');
  await api.respond({ id });
  assert.equal(await end('I left it as it is: which constant?\n\nCommit: fix: use one'), undefined);
  assert.equal(subject(tree), 'fix: value');
  // The title they give is the one of another ticket.
  const other = await ask('Set mode.txt to dark, with the commit title “feat: dark mode”.');
  await reach(`cd ${other.tree} # feat: mode`);
  writeFileSync(join(other.tree, 'mode.txt'), 'dark\n');
  await end('It is dark.\n\nCommit: feat: dark mode');
  assert.deepEqual([subject(other.tree), subject(tree)], ['feat: dark mode', 'fix: value']);
  // That one waits after a failed check, and this message says nothing of it.
  await ask(`Rename the commit of ${id}.`);
  assert.match((await end('Renamed.\n\nCommit: fix: return 42')).systemMessage, /Reply “yes”/);
  assert.equal(subject(tree), 'fix: return 42');
});

test('A commit is renamed under the base merged on it, even with a question left', async () => {
  const { ask, reach, end, api, tickets, cwd, branch } = await setup('opens-moved');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  answer(tree, 42);
  await end('It returns 42.');
  const [{ id }] = await tickets();
  later(cwd, 'later.json');
  await delay(1600);
  await ask('The title of the commit is wrong, it must be “fix: return 42”.');
  await api.respond({ id });
  const log = (...args) => git(realpathSync(tree), 'log', 'main..HEAD', ...args);
  assert.notEqual(log('--merges', '--format=%s'), '');
  const files = git(realpathSync(tree), 'rev-parse', 'HEAD^{tree}');
  const asks = 'Renamed. Should zero stay allowed?\n\nCommit: fix: return 42';
  assert.doesNotMatch((await end(asks)).systemMessage, /Reply “yes”/);
  assert.equal(log('--no-merges', '--format=%s'), 'fix: return 42');
  assert.equal(git(realpathSync(tree), 'rev-parse', 'HEAD^{tree}'), files);
  assert.equal(git(realpathSync(tree), 'status', '--porcelain'), '');
  await delay(1100);
  await ask('Yes, keep it allowed.');
  assert.match((await end('It stays allowed.')).systemMessage, /Reply “yes”/);
  await delay(1600);
  await ask('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.equal(git(cwd, 'show', `${branch}:answer.cjs`), 'module.exports = 42');
  assert.equal(git(cwd, 'show', `${branch}:later.json`), '{}');
  assert.equal(git(cwd, 'log', '--no-merges', '-1', '--format=%s', `main..${branch}`), 'fix: return 42');
});

test('A request takes the new name of its commit, whatever was tried on the way', async () => {
  const project = 'opens-request';
  const { ask, reach, end, api, tickets, cwd } = await setup(project);
  const remote = join(home, project + '.git');
  git(cwd, 'init', '--bare', '--initial-branch=main', '-q', remote);
  git(cwd, 'remote', 'add', 'origin', remote);
  git(cwd, 'push', '-q', 'origin', 'main');
  git(cwd, 'config', 'user.name', 'Studio');
  git(cwd, 'config', 'user.email', 'studio@example.invalid');
  cli(cwd, 'init', '--project', project, ...checks, '--delivery', 'github');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  answer(tree, 41);
  assert.equal((await end('It returns 41.')).decision, 'block');
  answer(tree, 42);
  assert.match((await end('It returns 42.', { active: true })).systemMessage, /Checks passed/);
  const [{ id }] = await tickets();
  await delay(1600);
  await ask('The title of the commit is wrong, it must be “fix: return 42”.');
  await api.respond({ id });
  await end('Renamed.\n\nCommit: fix: return 42');
  assert.equal(subject(tree), 'fix: return 42');
  const { proposal } = JSON.parse(readFileSync(join(root(), 'jobs', id, 'work.json'), 'utf8'));
  assert.equal(proposal.whole, 'fix: return 42');
});

test('Nothing new is written where a delivered ticket was', async () => {
  const { ask, reach, end, api, tickets, cwd, branch } = await setup('opens-over');
  const first = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${first.tree} # fix: value`);
  answer(first.tree, 42);
  await end('It returns 42.');
  await delay(1600);
  const [{ id }] = await tickets();
  await ask('yes');
  await api.respond({ id });
  await end('Integrated.');
  const old = realpathSync(first.tree);
  const { tree } = await ask('Fix the word in mode.txt.');
  for (const call of [
    [join(first.tree, 'mode.txt'), 'Edit'],
    [join(old, 'mode.txt'), 'Write'],
    [`cd ${first.tree} # fix: word\ncat mode.txt`],
  ]) {
    const why = refused(await reach(...call));
    assert.ok(why.includes(`worktree of ${id}, which is over`), why);
    assert.ok(why.includes(`cd ${tree} # <commit title>`), why);
  }
  // It can still be read, and what was kept for after the approval is done there.
  assert.equal(await reach(join(first.tree, 'mode.txt'), 'Read'), undefined);
  assert.equal(await reach(`cd ${first.tree} && git log -1`), undefined);
  assert.match((await reach(`cd ${tree} # fix: word`)).additionalContext, /is open/);
  assert.equal(await reach(`cd ${first.tree} # what was there\ncat mode.txt`), undefined);
  // Nor is it once that worktree has gone: a plain folder would take its place.
  git(cwd, 'merge', '-q', '--ff-only', branch);
  const { removed } = cli(cwd, 'tidy');
  assert.ok(removed.some((row) => row.id === id) && !existsSync(old), JSON.stringify(removed));
  const why = refused(await reach(join(old, 'mode.txt'), 'Write'));
  assert.ok(why.includes(`worktree of ${id}, which is over`), why);
});

test('An order and what was typed before it began make one ticket, where the first one said', async () => {
  const { ask, reach, tickets } = await setup('opens-adds');
  const order = 'Find out why the value is wrong, then fix it.';
  const whole = transcript('opens-adds', order, 'I read it first.');
  const first = await ask(order);
  const second = await ask('Why only on Mondays?', whole);
  assert.equal(second.tree, undefined);
  const third = await ask('Also fix the comment above it.', whole);
  assert.equal(third.tree, first.tree);
  await reach(`cd ${first.tree} && cat answer.cjs # fix: value and comment`);
  const [{ id }] = await tickets();
  const { title, criteria } = (await client.get(id)).ticket;
  assert.equal(title, 'fix: value and comment');
  assert.match(criteria, /^Find out why[^]+Why only on Mondays\?[^]+Also fix the comment/);
});

test('A long message stays whole in the ticket it opens, and in the one it adds to', async () => {
  const { ask, reach, tickets, drop } = await setup('opens-long');
  const rules = (n) => 'Keep this rule. '.repeat(n) + 'The end.';
  const order = 'Fix the value in answer.cjs: it must be 42.\n' + rules(700);
  const added = 'Also fix the comment above it.\n' + rules(600);
  const { tree } = await ask(order);
  await reach(`cd ${tree} # fix: return the right value`);
  const criteria = async () => {
    const [{ id }] = await tickets();
    return (await client.get(id)).ticket.criteria;
  };
  assert.equal(await criteria(), order);
  await drop();

  const more = await setup('opens-longer');
  const first = await more.ask(order);
  await more.ask(added, transcript('opens-longer', order, 'I read it first.'));
  await more.reach(`cd ${first.tree} # fix: value and comment`);
  const [{ id }] = await more.tickets();
  assert.equal((await client.get(id)).ticket.criteria, `${order}\n\n${added}`);
});

test('Whatever call comes first opens the ticket, and the title may come with the second', async () => {
  const { ask, reach, end, api, tickets, cwd, branch } = await setup('opens-late');
  const { tree } = await ask('Fix the value in answer.cjs.\nIt must be 42.');
  assert.match((await reach(join(tree, 'answer.cjs'), 'Read')).additionalContext, /is open/);
  assert.equal(await reach(`cd "${tree}" # fix: return 42.\ncat mode.txt`), undefined);
  // Only the first of them names it.
  assert.equal(await reach(`cd ${tree} # look around\nls`), undefined);
  const [{ id }] = await tickets();
  assert.equal((await client.get(id)).ticket.title, 'Fix the value in answer.cjs.');
  answer(tree, 42);
  await end('It returns 42.');
  await delay(1600);
  await ask('yes');
  await api.respond({ id });
  assert.equal(git(cwd, 'log', '-1', '--format=%s', branch), 'fix: return 42');

  // A new file is not written beside the worktree.
  const next = await ask('Add a note.');
  assert.match((await reach(join(next.tree, 'note.md'), 'Write')).additionalContext, /is open/);
  assert.ok(lstatSync(next.tree).isSymbolicLink());
});

test('A commit that no command named takes its title from the reply', async () => {
  const { ask, reach, end, tickets } = await setup('opens-named');
  const { tree } = await ask('The value is wrong, fix it.');
  const heard = await reach(`cd ${tree} && cat answer.cjs`);
  assert.match(heard.additionalContext, /last line of your reply “Commit: <title>”/);
  answer(tree, 42);
  // Without that line, the summary still says what changed.
  await end('The value is now the one of the page. It had never been updated.');
  assert.equal(subject(tree), 'The value is now the one of the page');
  await delay(1600);
  const { told } = await ask('No, compute it from 40 instead.');
  assert.match(told, /last line of your reply “Commit: <title>”, for this commit alone/);
  answer(tree, '40 + 2');
  await end('It adds 2 to 40.\n\nCommit: fix: compute the value from 40');
  assert.equal(subject(tree), 'fix: compute the value from 40');
  const [{ id }] = await tickets();
  assert.equal((await client.get(id)).ticket.evidence.summary, 'It adds 2 to 40.');
  // A request made of both keeps the name of the whole.
  const { proposal } = JSON.parse(readFileSync(join(root(), 'jobs', id, 'work.json'), 'utf8'));
  assert.equal(proposal.whole, 'The value is now the one of the page');
  assert.equal(proposal.commit, 'fix: compute the value from 40');
});

test('A title stays with its commit, whatever holds that commit back', async () => {
  const { ask, reach, end } = await setup('opens-kept');
  // A question holds it until they answer.
  const first = await ask('The value is wrong, fix it.');
  await reach(join(first.tree, 'answer.cjs'), 'Read');
  answer(first.tree, 42);
  const asked = await end('It returns 42. Should zero stay allowed?\n\nCommit: fix: return 42');
  assert.match(asked.systemMessage, /follow your answer/);
  await ask('No, leave it.');
  await end('Fine, left as it is.');
  assert.equal(subject(first.tree), 'fix: return 42');
  // The words that follow a failed check speak of that check.
  await delay(1600);
  await ask('No, compute it from 40 instead.');
  answer(first.tree, '40 + 3');
  assert.equal((await end('It adds to 40.\n\nCommit: fix: compute it from 40')).decision, 'block');
  answer(first.tree, '40 + 2');
  await end('The check that failed expected 42, so I put the sum right.', { active: true });
  assert.equal(subject(first.tree), 'fix: compute it from 40');
});

test('Where the checks approve, the text of manage finish names the commit', async () => {
  const { ask, reach, api, tickets } = await setup('opens-auto', '--auto-land');
  const { tree } = await ask('The value is wrong, fix it.');
  const { additionalContext } = await reach(join(tree, 'answer.cjs'), 'Read');
  assert.match(additionalContext, /manage finish[^]*last line of that text “Commit: <title>”/);
  answer(tree, 42);
  const [{ id }] = await tickets();
  await api.manage({ action: 'finish', id, text: 'It returns 42.\n\nCommit: fix: return 42' });
  assert.equal((await client.get(id)).ticket.evidence.summary, 'It returns 42.');
  assert.equal(subject(tree), 'fix: return 42');
});

test('The answer to a question leaves the work that was asked to do, at the same place', async () => {
  const { ask, reach, end, drop, tickets, place } = await setup('opens-answer');
  const order = 'Fix the value in answer.cjs without touching the tests.';
  const question = 'The value is 40. Should I also rename it?';
  const whole = transcript('opens-answer', order, question);
  for (const words of ['No.', 'No, just the value.', 'Yes, keep it.', 'Rename it.']) {
    const { tree } = await ask(order);
    await end(question);
    await delay(1100);
    await ask(words, whole);
    assert.equal(place(), tree, words);
    assert.match((await reach(`cd ${tree} # fix: value`)).additionalContext, /is open/, words);
    const [{ id }] = (await tickets()).filter((t) => t.state === 'working');
    const { criteria, keepTests } = (await client.get(id)).ticket;
    assert.ok(criteria.includes(order) && criteria.endsWith(words), criteria);
    assert.equal(keepTests, true);
    await drop();
  }
  // A yes to what it would lift lifts it.
  await ask(order);
  const lifts = 'The test expects 41. Shall I update the test as well?';
  await end(lifts);
  await delay(1100);
  await ask('Yes.', transcript('opens-lifts', order, lifts));
  await reach(`cd ${place()} # fix: value`);
  const [lifted] = (await tickets()).filter((t) => t.state === 'working');
  assert.notEqual((await client.get(lifted.id)).ticket.keepTests, true);
  await drop();
  // An order of its own is another job.
  await ask(order);
  await end(question);
  const other = await ask('Add a line to mode.txt.', whole);
  await reach(`cd ${other.tree} # docs: mode`);
  const [{ id }] = (await tickets()).filter((t) => t.state === 'working');
  const { criteria } = (await client.get(id)).ticket;
  // The same rules hold for it, and neither the order nor the question.
  assert.equal(criteria, 'Add a line to mode.txt.');
  assert.equal((await client.get(id)).ticket.keepTests, true);
  await drop();
  // Given up, it starts nothing any more.
  for (const words of ['Stop, forget it.', 'Later.']) {
    const { tree } = await ask(order);
    await end(question);
    await delay(1100);
    assert.equal((await ask(words, whole)).tree, undefined, words);
    assert.match(refused(await reach(`cd ${tree} # fix: value`)), /starts no work/);
    assert.equal(existsSync(tree), false);
    await end('Fine.');
  }
});

test('A commit held back until it works is made once they say that it does', async () => {
  const { ask, reach, end, api, touch, tickets, cwd } = await setup('opens-held');
  const { tree } = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${tree} # fix: value`);
  answer(tree, 42);
  const wait = 'Don’t commit yet, I want to try it.';
  await ask(wait);
  // Seeing to it themselves, they ask for no commit either.
  await ask('I’ll do it myself.');
  assert.doesNotMatch(String((await end('Fine.'))?.systemMessage), /Reply “yes”/);
  assert.equal(subject(tree), 'Initial');
  await ask(wait);
  const reply = 'Try it, and tell me when I can commit it.';
  await end(reply);
  const [{ id }] = await tickets();
  await ask('It works.', transcript('opens-held', wait, reply));
  await api.manage({ action: 'finish', id, text: 'It returns 42.' });
  await end('Here is the commit.');
  await delay(1600);
  await ask('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
  await end('Integrated.');

  // Wanted without a commit, a change that is made holds the next job no more.
  const live = 'Set mode.txt to dark, but don’t commit.';
  const next = 'Done. I can also add a note. Shall I?';
  await ask(live);
  await end('Which one, dark or black?');
  await delay(1100);
  assert.match((await ask('Dark.', transcript('opens-live', live, 'Which?'))).told, /Open no ticket/);
  assert.equal(touch(join(cwd, 'mode.txt')), undefined);
  await end(next);
  await delay(1100);
  assert.match((await ask('Yes please.', transcript('opens-live', live, next))).told, opening);
});

test('A command never goes on where no worktree is', async () => {
  const { ask, reach, end, send, move, tickets } = await setup('opens-nowhere');
  const { tree } = await ask('Fix the value in answer.cjs.');
  // Its next lines would run in their folder, a new file would leave a plain one.
  for (const call of [
    [`cd ${tree} # fix: value`, 'Bash', { rpc: join(home, 'gone.sock') }],
    [join(tree, 'note.md'), 'Write', { rpc: join(home, 'gone.sock') }],
  ])
    assert.match(refused(await reach(...call)), /Run this again/);
  await end('It is 40 there.');
  await ask('Thanks.');
  for (const call of [[`cd ${tree} # fix: value\nrm mode.txt`], [join(tree, 'note.md'), 'Write']])
    assert.match(refused(await reach(...call)), /Nothing is at this path.*starts no work/);
  await end('You are welcome.');
  const next = await ask('Fix the value in answer.cjs.');
  assert.ok(
    refused(await reach(`cd ${tree} # fix: value`)).includes(`cd ${next.tree} # <commit title>`),
  );
  // A copy sent to the background has no tools of its own.
  const session_id = move('fork', true);
  const [, copy] = opening.exec(await send('Fix the label.', { session_id }));
  assert.match(refused(await reach(`cd ${copy} # fix: label`, 'Bash', { session_id })), /copy/);
  for (const path of [tree, next.tree, copy]) assert.equal(existsSync(path), false);
  assert.equal((await tickets()).length, 0);
});

test('What an opening says reaches the conversation, even when a subagent made the call', async () => {
  const { ask, reach } = await setup('opens-subagent');
  const { tree } = await ask('Fix the value in answer.cjs.');
  assert.equal(await reach(`cd ${tree} # fix: value`, 'Bash', { agent_id: 'a1' }), undefined);
  assert.ok(lstatSync(tree).isSymbolicLink());
  const { additionalContext } = await reach(`cd ${tree} && cat answer.cjs`);
  assert.match(additionalContext, /is open[^]*brief summary/);
  assert.equal(await reach(`cd ${tree} && ls`), undefined);
});

test('A message that asks for no work opens nothing', async () => {
  const { ask, reach, end, place, tickets } = await setup('opens-asked');
  assert.equal((await ask('Is the value right?')).tree, undefined);
  await end('It is.');
  for (const words of ['Thanks.', 'Fix the value but don’t commit.']) {
    const { tree } = await ask(words);
    assert.equal(tree, undefined, words);
    const heard = await reach(`cd ${place()} # fix: value`);
    assert.equal(heard.permissionDecision, 'deny', words);
    assert.match(heard.permissionDecisionReason, /^Relais · /);
    assert.equal(existsSync(place()), false);
    await end('Done.');
  }
  assert.equal((await tickets()).length, 0);
});

test('In plan mode the ticket opens once the plan is accepted', async () => {
  const { ask, reach, tickets } = await setup('opens-plan');
  const { told, tree } = await ask('Fix the value in answer.cjs.', { permission_mode: 'plan' });
  assert.match(told, /Once they accept the plan, begin with: cd /);
  assert.equal(await reach('cat answer.cjs'), undefined);
  const early = await reach(`cd ${tree} # fix: value`, 'Bash', { permission_mode: 'plan' });
  assert.match(refused(early), /once they accept the plan/);
  assert.equal((await tickets()).length, 0);
  assert.match((await reach(`cd ${tree} # fix: value`)).additionalContext, /is open/);
});

test('One message starts one job, whatever opened it', async () => {
  const { ask, reach, api, tickets } = await setup('opens-once');
  const { tree } = await ask('Fix the value in answer.cjs, and add a note.');
  const job = await api.draft({ ...draft('opens-once'), route: 'here' });
  // That ticket has the worktree of the message: nothing else opens there.
  assert.equal(realpathSync(tree), job.worktree);
  assert.equal(await reach(`cd ${tree} # docs: note`), undefined);
  assert.equal((await tickets()).length, 1);
});

test('A message that corrects a change starts nothing else, however often it is tried', async () => {
  const { ask, reach, end, api, tickets } = await setup('opens-corrects');
  const first = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${first.tree} # fix: value`);
  answer(first.tree, 42);
  await end('It returns 42.');
  await delay(1600);
  const [{ id }] = await tickets();
  const { told, tree } = await ask('Name the constant total. Then add a page for the report.');
  assert.match(told, new RegExp(`corrects or completes ${id} goes to respond`));
  await api.respond({ id });
  for (const call of [[`cd ${tree} # feat: add the report`], [join(tree, 'page.txt'), 'Write']]) {
    const why = refused(await reach(...call));
    assert.match(why, new RegExp(`already started ${id}, in .*call draft: it is saved for later`));
    assert.ok(why.includes(realpathSync(first.tree)), why);
  }
  assert.equal((await tickets()).length, 1);
});

test('What only the draft tool can say goes through it, and work left open is recalled', async () => {
  const { ask, reach, end, place, tickets, cwd } = await setup('opens-special');
  for (const words of ['Fix the value with Haiku.', 'Fix the value and have it reviewed.']) {
    const { told, tree } = await ask(words);
    assert.equal(tree, undefined, told);
    assert.match(told, /send draft in one message/);
    assert.match(refused(await reach(`cd ${place()} # fix: value`)), /Call draft first/);
    await end('Done.');
  }
  // What they named stands through the answer to a question.
  const [order, question] = ['Fix the value with Haiku.', 'It is 40. Should I also rename it?'];
  await ask(order);
  await end(question);
  await delay(1100);
  await ask('No, just the value.', transcript('opens-special', order, question));
  assert.match(refused(await reach(`cd ${place()} # fix: value`)), /Call draft first/);
  await end('Done.');
  assert.equal((await tickets()).length, 0);
  const { told, tree } = await ask('Fix the value in answer.cjs.');
  assert.doesNotMatch(told, /left open/);
  await reach(`cd ${tree} # fix: value`);
  const [{ id }] = await tickets();
  cli(cwd, 'stop', id);
  await end('Stopped.');
  assert.match((await ask('Reprends la correction de la valeur.')).told, /left open here.*use dispatch/);
});

test('New work waits for the approval it comes with', async () => {
  const { ask, reach, end, api, tickets } = await setup('opens-next');
  const first = await ask('Fix the value in answer.cjs.');
  await reach(`cd ${first.tree} # fix: value`);
  answer(first.tree, 42);
  await end('It returns 42.');
  await delay(1600);
  const [{ id }] = await tickets();
  const { told, tree } = await ask('Yes, and also add a note.');
  assert.match(told, /Call respond first/);
  assert.ok(tree, told);
  // Both leave in one message: neither has read what the other was told.
  const calls = [[`cd ${tree} # docs: note`], [join(tree, 'answer.cjs'), 'Read']];
  for (const heard of await Promise.all(calls.map((call) => reach(...call))))
    assert.match(refused(heard), /Call respond first/);
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.match((await reach(`cd ${tree} # docs: note`)).additionalContext, /is open/);
  assert.equal(readFileSync(join(tree, 'answer.cjs'), 'utf8'), 'module.exports = 42\n');
});

test('A project that runs its tickets another way keeps the draft tool', async () => {
  const { ask, reach, place, tickets } = await setup('opens-guided', '--flow', 'guided');
  const { told, tree } = await ask('Fix the value.');
  assert.equal(tree, undefined);
  assert.match(told, /send draft in one message/);
  // Sent before draft has answered, its first read opens nothing by itself.
  assert.match(refused(await reach(`cd ${place()} && cat answer.cjs`)), /Call draft first/);
  assert.equal((await tickets()).length, 0);
});
