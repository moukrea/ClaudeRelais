import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, symlinkSync, mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { waitForEdit } from './fixtures/worktree.mjs';
import {
  bin,
  home,
  client,
  checks,
  sandbox,
  run,
  cli,
  cmd,
  git,
  keyFor,
  conversation,
  draft,
  repo,
  topicDir,
  turnIntent,
  resolveScope,
  leadTools,
  call,
  serve,
  saveScope,
  root,
} from './fixtures/chat.mjs';
import { until } from './fixtures/native.mjs';

test('The directory selects one orchestrator per profile, including in subdirectories', async () => {
  const studio = join(home, 'Studio'),
    shop = join(studio, 'boutique'),
    api = join(studio, 'api'),
    other = join(home, 'Lab'),
    secret = join(other, 'secret');
  for (const path of [shop, api, secret]) repo(path);
  assert.equal(cli(studio, 'init', '--space', 'Studio').space, 'Studio');
  assert.equal(cli(studio, 'where').kind, 'space');
  assert.equal(cli(studio, 'init', '--discover').length, 2);
  assert.deepEqual(cli(studio, 'projects'), []);
  cli(studio, 'init', '--discover', '--apply', ...checks);
  cli(other, 'init', '--space', 'Lab', '--discover', '--apply');
  assert.equal(cli(shop, 'where').space, 'Studio');
  assert.equal(cli(studio, 'where').projects.length, 2);
  assert.deepEqual(run(studio, '--dry-run').projects.sort(), ['api', 'boutique']);
  assert.deepEqual(run(home, '--dry-run').projects, []);
  assert.equal(run(join(shop, 'src'), '--dry-run').root, shop);
  assert.equal(run(shop, '--dry-run').delegate, true);
  assert.equal(run(shop, '--no-delegate', '--dry-run').delegate, false);
  assert.equal(run(shop, '--direct', '--dry-run').delegate, false);
  assert.deepEqual(run(shop, '--profile=local', '--dry-run').projects, ['boutique']);
  const launched = run(join(shop, 'src'));
  assert.ok(launched.args.includes('--mcp-config'));
  assert.match(launched.context, /orchestrate/);
  assert.doesNotMatch(launched.context, /secret manager|api manager/);
  assert.doesNotMatch(launched.args.join(' '), /Bound projects/);
  // A small model needs to know what the project is. Its own words will do.
  const bound = () => run(shop).context.split('Bound projects · ')[1].split('\n')[0];
  writeFileSync(join(shop, 'package.json'), JSON.stringify({ description: 'Sells old maps.' }));
  assert.match(bound(), /^boutique .*Sells old maps\.$/);
  await client.admin('update-project', { project: 'boutique', summary: 'The shop' });
  assert.match(bound(), /^boutique .*The shop$/);
  cli(join(shop, 'src'), 'topics', 'ecran', '--save', 'Project note');
  assert.equal(cli(shop, 'topics', 'ecran').note, 'Project note');
  assert.equal(cli(studio, 'topics').length, 0);
  symlinkSync(shop, join(home, 'alias'));
  assert.equal(cli(join(home, 'alias'), 'where').project, 'boutique');
  assert.notEqual(cmd(studio, 'init', '--space', 'Other').status, 0);
  assert.equal(cli(studio, 'space', 'detach', 'Studio').detached, false);
  const nested = join(studio, 'Other');
  repo(join(nested, 'service'));
  cli(nested, 'init', '--discover', '--space', 'Other', '--apply');
  assert.deepEqual(run(studio, '--dry-run').projects.sort(), ['api', 'boutique']);
  assert.deepEqual(run(nested, '--dry-run').projects, ['service']);
  await client.admin('update-project', { project: 'api', spaces: ['Internal'] });
  assert.deepEqual(run(studio, '--dry-run').projects, ['boutique']);
  assert.equal(cli(api, 'where').space, 'Internal');
  assert.equal(cli(studio, 'space', 'detach', 'Studio', '--apply').detached, true);
  assert.equal(cli(studio, 'where').kind, 'ambiguous');
  assert.notEqual(cmd(studio).status, 0);
  assert.deepEqual(run(studio, '--dry-run').projects, []);
  await client.admin('update-project', { project: 'api', spaces: ['Studio'] });
  assert.equal(cli(studio, 'where').inferred, true);
  const { projects } = await resolveScope(client, shop);
  const { api: tools } = conversation(projects, shop);
  await assert.rejects(tools.status({ project: 'secret' }), /outside/);
  assert.equal(conversation(projects, shop, false).api.dispatch, undefined);
  assert.equal(conversation([{ id: 'boutique', role: 'reader' }], shop).api.draft, undefined);
});
test('One natural request dispatches one ticket. Chat approves the exact commit before integration', async () => {
  const path = join(home, 'calcul');
  repo(path);
  cli(path, 'init', ...checks);
  const { projects } = await resolveScope(client, path);
  const { say, api, folder, age } = conversation(projects, path);
  const request = draft('calcul');
  for (const text of [
    'Comment corriger ça ?',
    'Ne lance rien',
    'Prépare un brouillon sans le lancer',
    'Explain this',
    'lecture seule',
    'non',
  ]) {
    say(text);
    await assert.rejects(api.draft(request), /authorise/);
  }
  assert.equal((await client.list({ project: 'calcul' })).total, 0);
  say(
    'Corrige le résultat dans answer.cjs pour renvoyer 42. Vérifie avec les tests existants sans les modifier.',
  );
  const result = await api.draft({ ...request, proof: 'tests' });
  const created = (await client.get(result.id)).ticket;
  assert.equal(created.proof, 'command');
  assert.equal(created.keepTests, true);
  assert.equal(created.calls.patch, 1);
  assert.equal(created.calls.worker, 0);
  assert.equal(result.point.kind, 'delivery', JSON.stringify(result));
  assert.match(result.evidence.diff, /\+module.exports = 42/);
  const id = result.id;
  await assert.rejects(api.draft(request), /already/);
  await assert.rejects(api.respond({ id }));
  assert.equal((await client.list({ project: 'calcul' })).total, 1);
  assert.doesNotMatch(readFileSync(join(folder, 'messages.jsonl'), 'utf8'), /Corrige le résultat/);
  say('Non');
  await assert.rejects(api.respond({ id, text: 'Non' }));
  say('yes');
  await assert.rejects(api.respond({ id }));
  say('Montre le changement');
  await api.ticket({ id });
  age(35);
  await client.change((await client.get(id)).ticket, 'note', { text: 'Attendre' });
  say('Yes');
  await assert.rejects(api.respond({ id }), /changed/);
  say('Montre le ticket');
  const confirmed = await api.ticket({ id });
  assert.equal(confirmed.evidence.branch, 'relais/calcul/integration');
  say('Oui, je valide le plan.');
  await assert.rejects(api.respond({ id }));
  assert.equal((await client.get(id)).ticket.state, 'approval');
  say('Show me the diff again');
  await api.ticket({ id });
  const checkedWork = (ticket) => call('work', { ticket });
  const tree = checkedWork((await client.get(id)).ticket).path;
  const file = join(tree, 'answer.cjs'),
    verified = readFileSync(file);
  writeFileSync(file, 'module.exports = -1\n');
  say('Yes');
  await assert.rejects(api.respond({ id }), /changed since verification/);
  await assert.rejects(api.ticket({ id }), /changed since verification/);
  assert.equal((await client.get(id)).ticket.state, 'approval');
  writeFileSync(file, verified);
  say('Montre le ticket');
  await api.ticket({ id });
  age(59);
  say('Je valide.');
  await api.ticket({ id });
  const done = await api.respond({ id });
  assert.equal(done.state, 'delivered');
  assert.equal(git(path, 'rev-parse', 'relais/calcul/integration'), confirmed.evidence.sha);
  assert.equal(git(path, 'show', 'main:answer.cjs'), 'module.exports = 40');
  assert.equal(git(path, 'status', '--porcelain'), '');
  await assert.rejects(api.respond({ id }));
});
test('Questions and sensitive plans can be resolved without leaving the conversation', async () => {
  for (const mode of ['ask', 'sensitive']) {
    const cwd = join(home, mode);
    repo(cwd, mode);
    cli(cwd, 'init', ...checks, '--flow', 'guided');
    const { projects } = await resolveScope(client, cwd);
    const { say, api, age } = conversation(projects, cwd);
    say('Il faudrait que le résultat soit 42. Tu peux faire ça ?');
    const { id, point } = await api.draft({
      ...draft(mode),
      route: 'delegated',
      risk: mode === 'ask' ? 'low' : 'high',
    });
    assert.equal(point.kind, mode === 'ask' ? 'question' : 'plan');
    age(16);
    say(mode === 'ask' ? '1' : 'Oui, je valide le plan.');
    await assert.rejects(api.respond({ id, text: '1' }), /Present one decision/);
    say('Montre la décision.');
    await api.ticket({ id });
    if (mode === 'ask') {
      say('Do not start this yet');
      await assert.rejects(api.respond({ id, text: 'Do not start this yet' }));
      say('Show me the choices');
      await api.ticket({ id });
    }
    say(mode === 'ask' ? '1' : 'Oui, je valide le plan.');
    if (mode === 'ask') await assert.rejects(api.respond({ id, text: '2' }), /verbatim/);
    const approval = await api.respond({ id, text: mode === 'ask' ? '1' : undefined });
    assert.equal(approval.point.kind, 'delivery');
    if (mode === 'sensitive') assert.ok(approval.evidence.review);
    const { ticket } = await client.get(id);
    if (mode === 'ask') assert.equal(ticket.lastAnswer, 'Choice forty-two');
    else assert.equal(ticket.planOK, true);
    say('ok');
    assert.equal((await api.respond({ id })).state, 'delivered');
  }
  assert.equal(turnIntent('Do not change any files').canStart, false);
});

test('A plain no answers the question of an agent', async () => {
  const cwd = join(home, 'plain-no');
  repo(cwd, 'ask');
  cli(cwd, 'init', ...checks, '--flow', 'guided');
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Please fix the answer.');
  const { id, point } = await api.draft({ ...draft('plain-no'), route: 'delegated' });
  assert.equal(point.kind, 'question');
  say('Stop');
  await assert.rejects(api.respond({ id }), /decision|recognised/i);
  await api.ticket({ id });
  say('Non.');
  await api.respond({ id });
  assert.equal((await client.get(id)).ticket.lastAnswer, 'Non.');
  cli(cwd, 'retire', id);
});

test('Read-only test requests still allow a fix, unlike a read-only conversation', () => {
  for (const prompt of [
    'Fix the bug without changing the existing tests.',
    'Patch the file. Do not edit the tests.',
    'Corrige ce défaut sans toucher aux tests.',
    'Répare le module. Ne modifie pas les tests.',
    'Corrige la facture. Tests en lecture seule.',
  ]) {
    const intent = turnIntent(prompt);
    assert.ok(intent.keepTests, prompt);
    assert.ok(intent.canStart, prompt);
  }
  for (const prompt of [
    'Keep the tests unchanged. Do not start anything.',
    'Ne lance rien. Ne change pas les tests.',
    'Draft only',
    'Just explain why this fails.',
    'Ne fais rien.',
    'Annule',
    'Pause',
    'Oui !',
    'Yes',
    'Publie',
    'How can I run it?',
  ])
    assert.equal(turnIntent(prompt).canStart, false, prompt);
  assert.equal(turnIntent('D’accord.').decision, 'approve');
  assert.equal(turnIntent('Yes, I approve the commit.').approvalFor, 'delivery');
  assert.equal(turnIntent('Oui, je valide le plan.').approvalFor, 'plan');
  assert.equal(turnIntent('Please explain how to publish').decision, undefined);
  assert.equal(turnIntent('Yes, publish the PR.').decision, 'publish');
});

test('Discovery validates inputs before creating anything and skips linked worktrees', () => {
  const base = join(home, 'CheckRoot');
  const primary = join(base, 'check-this');
  repo(primary);
  git(primary, 'worktree', 'add', '--detach', join(base, 'check_this'));
  const before = cli(base, 'projects');
  assert.notEqual(cmd(base, 'init', '--discover', '--apply', '--project', 'forced').status, 0);
  assert.notEqual(
    cmd(base, 'init', '--space', 'Checked', '--discover', '--apply', '--base', 'missing').status,
    0,
  );
  assert.deepEqual(cli(base, 'projects'), before);
  assert.equal(cli(base, 'where').kind, 'unbound');
  const rows = cli(base, 'init', '--discover', '--apply', '--space', 'Checked');
  assert.equal(rows.filter((row) => row.worktree).length, 1);
  assert.deepEqual(
    cli(base, 'where').projects.map((p) => p.id),
    ['check-this'],
  );
});

test('Default lists and queue selection stay inside the current project', async () => {
  const workspace = join(home, 'East');
  const first = join(workspace, 'east-shop'),
    second = join(workspace, 'east-api');
  repo(first);
  repo(second);
  cli(workspace, 'init', '--space', 'East', '--discover', '--apply', ...checks);
  for (const p of [first, second]) {
    const t = cli(p, 'quick', 'A queued task', '--scope', 'answer.cjs', '--no-run');
    cli(p, 'launch', t.id);
  }
  assert.equal(cli(join(second, 'src'), 'status').total, 1);
  assert.equal(cli(workspace, 'status').total, 2);
  assert.equal(cli(second, 'status', '--space', 'East').total, 2);
  assert.ok(cli(second, 'status', '--global').total >= 2);
  assert.equal(cli(second, 'stats').length, 1);
  assert.equal(cli(second, 'go', '--dry-run').project, 'east-api');
  assert.notEqual(cmd(workspace, 'go', '--dry-run').status, 0);
  const { projects } = await resolveScope(client, workspace);
  const { api } = conversation(projects, workspace);
  const summary = await api.status({});
  assert.match(summary, /east-api/);
  assert.match(summary, /east-shop/);
  assert.doesNotMatch(summary, /calcul/);
  assert.equal(conversation(projects, workspace, false).api.respond, undefined);
});

test('Tickets asked for together start in their turn, and the list says what each waits for', async () => {
  const cwd = join(home, 'line');
  repo(cwd);
  cli(cwd, 'init', ...checks, '--budget', '0.5');
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  const ticket = (title, ...args) =>
    cli(cwd, 'ticket', title, '--criteria', 'Return 42', '--scope', 'answer.cjs', ...args).id;
  const first = ticket('First', '--priority', '1'),
    next = ticket('Next', '--depends', first),
    other = ticket('Other');
  const asked = async () =>
    Promise.all([first, next, other].map(async (id) => (await client.get(id)).ticket.started));
  // Those the message names need no other word.
  say(`Start ${first} and ${next}.`);
  const named = await api.manage({ action: 'launch', id: first, ids: [next] });
  assert.deepEqual(named.asked, [`${first} · Next · First`, `${next} · Waits · after ${first} · Next`]);
  assert.match(named.notes.join(), /^line · Nothing starts them automatically on this device/);
  assert.deepEqual(await asked(), [true, true, false]);
  // Any other is shown first, in one confirmation, and holds only if it stays
  // as it was shown.
  say('Start the last one too.');
  const offer = await api.manage({ action: 'launch', id: other });
  assert.deepEqual(offer.jobs, [{ id: other, title: 'Other', limit: 0.5 }]);
  assert.equal(offer.totalLimit, 0.5);
  assert.deepEqual(await asked(), [true, true, false]);
  say('yes');
  const { asked: shown } = await api.respond({ id: other });
  assert.deepEqual(shown, [`${other} · Waits · same files, after ${first} · Other`]);
  assert.deepEqual(await asked(), [true, true, true]);
  say('What is in the queue?');
  const list = await api.workspace({ action: 'queue' });
  assert.match(list, /^line · places taken: 0\/1$/m);
  assert.deepEqual(list.match(/(?<=^ {2})R-[A-F0-9]{10} · (?:Next|Waits)/gm), [
    `${first} · Next`,
    `${other} · Waits`,
    `${next} · Waits`,
  ]);
  // Nothing ran: asking for a start opens no session.
  assert.equal((await client.get(first)).ticket.usage.requests, 0);
});

// Three tickets, and how to propose their start in one confirmation.
async function proposed(name) {
  const cwd = join(home, name);
  repo(cwd);
  cli(cwd, 'init', ...checks, '--budget', '0.5');
  const { projects } = await resolveScope(client, cwd);
  const talk = conversation(projects, cwd);
  const ticket = (title) =>
    cli(cwd, 'ticket', title, '--criteria', 'Return 42', '--scope', 'answer.cjs').id;
  const ids = ['One', 'Two', 'Three'].map(ticket);
  const launch = (...ids) => talk.api.manage({ action: 'launch', id: ids[0], ids });
  const started = async () =>
    Promise.all(ids.map(async (id) => !!(await client.get(id)).ticket.started));
  return { ...talk, ids, launch, started };
}
test('A message that only agrees starts what was proposed, in everyday words', async () => {
  const {
    say,
    api,
    ids: [id, two, three],
    launch,
    started,
  } = await proposed('agreed');
  say('What is left to do?');
  assert.equal((await launch(id, two)).jobs.length, 2);
  say('Oui à tout');
  assert.equal((await api.respond({ id })).asked.length, 2);
  assert.deepEqual(await started(), [true, true, false]);
  say('And then?');
  await launch(three);
  say('Oui, je confirme le lancement');
  assert.equal((await api.respond({ id: three })).asked.length, 1);
  assert.deepEqual(await started(), [true, true, true]);
});
test('Only thanks or praise leave what was proposed waiting for a yes', async () => {
  const {
    say,
    send,
    api,
    ids: [id, two, three],
    launch,
    started,
  } = await proposed('unclear');
  const none = async () => assert.deepEqual(await started(), [false, false, false]);
  // The next yes may answer something else than what they did not accept.
  const gone = /Another message came after it was shown\. Propose it again with the same call/;
  say('What is left to do?');
  await launch(id, two, three);
  for (const [text, why] of [
    ['Oui pour les deux', /Their yes is for 2, not for the 3 proposed: nothing was started/],
    ['Je valide le ticket', /Their yes is for 1, not for the 3 proposed/],
    [`Oui, lance ${id}`, new RegExp(`Their yes is for ${id} only: nothing was started`)],
    [`Oui, lance ${id} et ${two}`, new RegExp(`Their yes is for ${id}, ${two} only`)],
    ['No', /They did not accept what was proposed/],
    ['Nope', /no plain yes to what was proposed.*propose exactly that with the same call/],
    ['Oui, mais pas le dernier', /no plain yes to what was proposed/],
  ]) {
    say(text);
    await assert.rejects(api.respond({ id }), why);
    say('yes');
    await assert.rejects(api.respond({ id }), gone);
    await launch(id, two, three);
  }
  await none();
  await assert.rejects(api.respond({ id }), /It was shown after their message\. Propose it again/);
  say('Show me both again, one by one.');
  await launch(id);
  await assert.rejects(api.respond({ id: two }), new RegExp(`What was shown last is about ${id}\\.`));
  assert.match((await launch(two)).reply, /Multiple decisions/);
  say('yes');
  await assert.rejects(
    api.respond({ id }),
    /Several decisions were shown at once.*Propose them again in one call, or one of them/,
  );
  await none();
  say('The first two again.');
  await launch(id, two);
  // It may take note, or accept: a clear yes is asked for.
  say('Ok merci');
  await assert.rejects(
    api.respond({ id }),
    /Not clear enough for a yes: nothing was started.*reply “yes” to the same proposal/,
  );
  await none();
  say(`Oui, lance ${id} et ${two}`);
  // One yes is for both, whichever is named.
  assert.equal((await api.respond({ id: two })).asked.length, 2);
  assert.deepEqual(await started(), [true, true, false]);
  // What they want instead takes the place of what was kept.
  say('And the last one?');
  await launch(three);
  say('Looks good');
  await assert.rejects(api.respond({ id: three }), /Not clear enough for a yes/);
  await api.manage({ action: 'retire', id: three });
  // Thanks alone settle nothing either, which the hook says without a tool.
  const waits = /Not clear enough for a yes.*“yes” to the same proposal.*No tool needed/;
  assert.match(await send('Merci !'), waits);
  say('yes');
  assert.equal((await api.respond({ id: three })).state, 'retired');
});
test('A yes typed before the end of the reply that proposes is asked for again, once', async () => {
  const {
    send,
    end,
    api,
    ids: [id, two],
    launch,
    started,
  } = await proposed('early');
  const transcript_path = join(home, 'early.jsonl');
  const row = (type, text) => JSON.stringify({ type, message: { content: [{ type: 'text', text }] } });
  const rows = [row('user', 'What is left to do?'), row('assistant', 'Three tickets are open.')];
  writeFileSync(transcript_path, rows.join('\n') + '\n');
  await send('What is left to do?');
  await launch(id);
  // The model still writes: this may answer what was there before.
  assert.match(
    await send('Oui', { transcript_path }),
    /came before the end of the reply that proposes this: nothing was started.*reply “yes” to the same/,
  );
  assert.deepEqual(await started(), [false, false, false]);
  await send('Oui', { transcript_path });
  assert.equal((await api.respond({ id })).asked.length, 1);
  await end('The first one is asked for.');
  await send('And the second one?', { transcript_path });
  await launch(two);
  await end('Shall I start it?');
  assert.doesNotMatch(await send('Oui', { transcript_path }), /came before the end/);
  assert.equal((await api.respond({ id: two })).asked.length, 1);
  assert.deepEqual(await started(), [true, true, false]);
});
test('Whether a yes came too soon goes by the reply that proposes, however it began or ended', async () => {
  const {
    send,
    end,
    api,
    ids: [id, two, three],
    launch,
    started,
  } = await proposed('turns');
  const transcript_path = join(home, 'turns.jsonl');
  const row = (type, text, more) =>
    JSON.stringify({ type, ...more, message: { content: [{ type: 'text', text }] } });
  const shows = (...rows) => writeFileSync(transcript_path, rows.join('\n') + '\n');
  const type = (text) => send(text, { transcript_path });
  const soon = /came before the end of the reply that proposes this/;
  const notice = '<task-notification>The suite ended.</task-notification>';
  shows(row('user', 'What is left to do?'), row('assistant', 'Three tickets are open.'));
  // In the middle of a reply, a notice of Claude Code does not end it.
  await type('What is left?');
  await launch(id);
  await type(notice);
  assert.match(await type('Vas-y'), soon);
  await type('What is left to do?');
  await end('Three tickets are open.');
  // Claude Code opens another turn by itself: the end of the first one is not its own.
  await type(notice);
  await launch(id);
  assert.match(await type('Vas-y'), soon);
  // Held back, it lets nothing else begin.
  await assert.rejects(api.dispatch({ id: two }), /does not authorise this work/);
  assert.doesNotMatch(await type('Vas-y'), soon);
  assert.equal((await api.respond({ id })).asked.length, 1);
  // Thanks were not that yes.
  await type('And the second one?');
  await launch(two);
  assert.match(await type('Merci !'), /Not clear enough for a yes/);
  assert.match(await type('Oui'), soon);
  assert.doesNotMatch(await type('Oui'), soon);
  assert.equal((await api.respond({ id: two })).asked.length, 1);
  // Claude Code holds what is typed during a reply until its end, and notes when
  // it was typed.
  const waits = (content) =>
    JSON.stringify({
      ...{ type: 'queue-operation', operation: 'enqueue', content },
      timestamp: new Date().toISOString(),
    });
  for (const [content, early] of [
    [undefined, true],
    [notice, false],
  ]) {
    await type('What about the last one?');
    await launch(three);
    shows(row('user', 'What about the last one?'), waits(content), row('assistant', 'Start it?'));
    await new Promise((resolve) => setTimeout(resolve, 2300));
    await end('Shall I start it?');
    assert[early ? 'match' : 'doesNotMatch'](await type('Oui'), soon);
  }
  // Nothing tells the end of a reply that was cut short, or that the service failed.
  await type('And the last one?');
  await launch(three);
  shows(row('assistant', 'Shall I start it?'), row('user', '[Request interrupted by user]'));
  assert.doesNotMatch(await type('Oui'), soon);
  await type('And the last one, again?');
  await launch(three);
  const error = { isApiErrorMessage: true, error: 'server_error' };
  shows(row('user', 'And the last one, again?'), row('assistant', 'API Error: 529', error));
  assert.doesNotMatch(await type('Oui'), soon);
  assert.equal((await api.respond({ id: three })).asked.length, 1);
  assert.deepEqual(await started(), [true, true, true]);
});
test('The steps of a bundle are one ticket, or as many as are left', async () => {
  const cwd = join(home, 'steps');
  repo(cwd, 'series');
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  const task = (title, file, proof) => ({ title, criteria: 'Write 42', scope: [file], proof });
  say('Prepare both changes, start nothing.');
  const tasks = [task('Answer', 'answer.cjs', 'command'), task('Note', 'notes.txt', 'regression')];
  const both = await api.bundle({ project: 'steps', design: 'Together', tasks });
  const [id] = (await client.list({ bundle: both.id })).tickets
    .sort((a, b) => a.step - b.step)
    .map((t) => t.id);
  const propose = async () => {
    say('Start what is left.');
    await api.status({});
    assert.equal((await api.dispatch({ id })).action, 'start');
  };
  await propose();
  say('Lance les trois');
  await assert.rejects(api.respond({ id }), /Their yes is for 3, not for the 2 proposed/);
  await propose();
  say('Oui, lance les deux');
  const done = await api.respond({ id });
  assert.deepEqual([done.step, done.point?.kind], [2, 'delivery'], JSON.stringify(done));
  await client.change((await client.get(done.id)).ticket, 'retire');
});
test('An order to start gives no work up', async () => {
  const {
    say,
    api,
    ids: [id, two],
  } = await proposed('begin');
  const retire = () => api.manage({ action: 'retire', id });
  say('Do we still need the first one?');
  await retire();
  for (const text of ['Ok, lance-le', 'Yes, start it', 'Yes, stop it']) {
    say(text);
    await assert.rejects(api.respond({ id }), /no plain yes to what was proposed/);
    await retire();
  }
  // It may be for the ticket itself: the question stays open.
  say('Je valide le ticket');
  await assert.rejects(api.respond({ id }), /Not clear enough for a yes/);
  assert.equal((await client.get(id)).ticket.state, 'open');
  // Nor does a yes that names another ticket, or may call the whole thing off.
  for (const [text, why] of [
    [`Oui, retire ${two}`, new RegExp(`They name ${two}, which was not proposed: nothing was`)],
    ['Ok, annule', /no plain yes to what was proposed/],
    ['Annule le retrait', /no plain yes to what was proposed/],
    ['Retiré !', /no plain yes to what was proposed/],
  ]) {
    say('And now?');
    await retire();
    say(text);
    await assert.rejects(api.respond({ id }), why);
  }
  await retire();
  say(`Oui, retire ${id}`);
  assert.equal((await api.respond({ id })).state, 'retired');
  say('And the other one?');
  await api.manage({ action: 'retire', id: two });
  say('Yes, drop it');
  assert.equal((await api.respond({ id: two })).state, 'retired');
});

test('The tool itself says how many tickets to write, wherever a draft can be saved', () => {
  const cwd = join(home, 'line');
  for (const delegate of [true, false]) {
    const { description } = leadTools(
      client,
      [{ id: 'line', role: 'member' }],
      'Tests',
      topicDir('Tests', cwd),
      delegate,
      randomUUID(),
      undefined,
      { root: cwd },
    ).find((t) => t.name === 'draft');
    assert.match(description, /draft few tickets.* 24000 characters and 64 files/);
    assert.equal(description.includes('start=true'), delegate);
  }
});
test('Where the list goes on by itself, a message starts one job and asks for the rest', async () => {
  const cwd = join(home, 'alone');
  repo(cwd);
  cli(cwd, 'init', ...checks, '--auto-start', '--day-budget', '5');
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Fix the answer, write the note, then do the other two together, in the background.');
  const job = { ...draft('alone'), route: 'delegated', background: true };
  const { id, pending } = await api.draft(job);
  assert.equal(pending, true);
  // Written again, the same job is not another one, even with no place left.
  const busy = await serve('slot', { id: 'R-0000000002' });
  cli(cwd, 'tune', '--max-runs', '1');
  try {
    await assert.rejects(api.draft(job), /This request already started a job/);
  } finally {
    await busy.close();
    cli(cwd, 'tune', '--max-runs', '3');
  }
  const note = await api.draft({ ...job, title: 'Write the note', scope: ['note.txt'] });
  assert.match(note, /Start asked for: it goes in its turn/);
  // What it adds to a ticket starts nothing.
  const text = 'The note is for the next release.';
  await api.manage({ action: 'comment', id: note.split(' ')[0], text });
  await assert.rejects(
    api.manage({ action: 'retry', id: note.split(' ')[0] }),
    /This request already started a job/,
  );
  const task = (title, file) => ({ title, criteria: 'Write ' + file, scope: [file], proof: 'command' });
  const tasks = [task('One', 'one.txt'), task('Two', 'two.txt')];
  const both = await api.bundle({ project: 'alone', design: 'Together', tasks, start: true });
  assert.match(both.notice, /^Start asked for\.$/);
  for (const id of [note, ...both.steps].map((text) => text.split(' ')[0])) {
    const { state, started, attempts } = (await client.get(id)).ticket;
    assert.deepEqual([state, started, attempts], ['open', true, 0]);
  }
  await until(async () => (await client.get(id)).ticket.state === 'approval', 'the first job');
  // The following tests share this profile and its pending decision limit.
  cli(cwd, 'retire', id);
});

test('A start that this machine has no place for waits in the list, or says it did not happen', async () => {
  const cwd = join(home, 'full');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  const job = { ...draft('full'), route: 'delegated', background: true };
  const ticket = async (id) => (await client.get(id)).ticket;
  cli(cwd, 'tune', '--max-runs', '1');
  const busy = await serve('slot', { id: 'R-0000000001' });
  try {
    say('Fix the answer.');
    const saved = await api.draft(job);
    assert.match(saved, /Saved, not started: This machine already runs as many jobs/);
    const [id] = saved.split(' ');
    assert.deepEqual([(await ticket(id)).state, (await ticket(id)).started], ['open', false]);
    // The message has started nothing: it may still do so.
    await assert.rejects(api.dispatch({ id }), /already runs as many jobs/);
    cli(cwd, 'init', ...checks, '--auto-start', '--day-budget', '5');
    const { asked } = await api.dispatch({ id });
    assert.match(asked[0], new RegExp(`^${id} · Waits · .*runs as many jobs`));
    const note = await api.draft({ ...job, title: 'Write the note', scope: ['note.txt'] });
    assert.match(note, /Start asked for/);
    say('Write the other note.');
    const other = await api.draft({ ...job, title: 'Write another note', scope: ['other.txt'] });
    assert.match(other, /Start asked for/);
    const task = (title, file) => ({
      title,
      criteria: 'Write ' + file,
      scope: [file],
      proof: 'command',
    });
    const tasks = [task('One', 'one.txt'), task('Two', 'two.txt')];
    const both = await api.bundle({ project: 'full', design: 'Together', tasks, start: true });
    assert.match(both.notice, /^Start asked for/);
    for (const one of [id, note.split(' ')[0], other.split(' ')[0], both.steps[0].split(' ')[0]]) {
      const { state, started, attempts } = await ticket(one);
      assert.deepEqual([state, started, attempts], ['open', true, 0]);
    }
    // The project runs all it allows, and this machine has places again.
    await busy.close();
    cli(cwd, 'tune', '--max-runs', '3');
    await client.change(await ticket(id), 'claim', { session: randomUUID() });
    say('Write a third note.');
    const third = await api.draft({ ...job, title: 'Write a third note', scope: ['third.txt'] });
    assert.match(third.asked[0], / · Waits · no free place · 1\/1 · Write a third note$/);
    await client.change(await ticket(id), 'stop', {});
    // The following tests share this profile and its pending decision limit.
    cli(cwd, 'retire', id);
  } finally {
    await busy.close();
    cli(cwd, 'tune', '--max-runs', '3');
  }
});
test('A start in the background that its own process refuses says why at once', async () => {
  const cwd = join(home, 'bare');
  repo(cwd);
  cli(cwd, 'init', ...(sandbox ? [] : ['--trusted', '--accept']));
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Fix the answer.');
  const result = await api.draft({ ...draft('bare'), route: 'delegated', background: true });
  assert.equal(result.pending, undefined);
  assert.match(result.reason, /No project checks configured/);
  assert.equal((await client.get(result.id)).ticket.state, 'open');
  // Refused in the conversation itself, the same message may still start it.
  say('Fix it yourself.');
  const saved = await api.draft({ ...draft('bare'), route: 'here' });
  assert.match(saved, /Saved, not started: No project checks configured/);
  cli(cwd, 'init', ...checks);
  assert.ok((await api.dispatch({ id: saved.split(' ')[0] })).worktree);
});
test('A start that is refused only after a while is not told as begun', async () => {
  const cwd = join(home, 'slow');
  repo(cwd);
  const remote = join(home, 'slow.git');
  git(cwd, 'init', '--bare', '--initial-branch=main', '-q', remote);
  git(cwd, 'remote', 'add', 'origin', remote);
  git(cwd, 'push', '-q', 'origin', 'main');
  cli(cwd, 'init', ...checks, '--merge', 'push');
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Write a draft only, start nothing.');
  const saved = await api.draft({ ...draft('slow'), route: 'delegated', start: false });
  const [id] = saved.split(' ');
  // The shared branch takes its time, then refuses.
  git(cwd, 'config', 'remote.origin.uploadpack', 'sleep 3; false');
  say(`Start ${id}.`);
  const result = await api.dispatch({ id, background: true });
  assert.equal(result.pending, undefined);
  assert.match(result.reason, /repository/);
  assert.equal((await client.get(id)).ticket.state, 'open');
});

test('A draft can be found by name, launched, reviewed and delivered without a command or typed ID', async () => {
  const cwd = join(home, 'cart');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Prépare seulement un brouillon pour le panier, ne lance rien.');
  const reply = await api.draft({
    ...draft('cart'),
    title: 'Keep zero in the cart',
    proof: 'tests',
    start: false,
  });
  assert.doesNotMatch(reply, /claude-relais go/);
  const id = reply.split(' ')[0];
  assert.equal((await client.get(id)).ticket.state, 'open');
  say('Mets-le en priorité haute et ajoute une note sur la valeur zéro.');
  await api.edit({ id, priority: 1 });
  await api.manage({ id, action: 'comment', text: 'Value zero is intentional.' });
  assert.equal((await client.get(id)).ticket.priority, 1);
  say('Où en est le ticket du panier ?');
  assert.match(await api.status({ q: 'cart' }), /Keep zero in the cart/);
  say('Lance-le sans toucher aux tests.');
  const result = await api.dispatch({ id });
  const launched = (await client.get(id)).ticket;
  assert.equal(launched.keepTests, true);
  assert.equal(launched.proof, 'command');
  assert.equal(result.point.kind, 'delivery');
  assert.equal(result.project, 'cart');
  say('Oui, pour la livraison.');
  assert.equal((await api.respond({ id })).state, 'delivered');
  say('Qu’est-ce qu’on a livré ?');
  assert.match(await api.status({ state: 'delivered' }), /Keep zero/);
  const stats = await api.workspace({ action: 'stats', days: 7 });
  assert.equal(stats.rows[0].tickets, 1);
  assert.equal(stats.rows[0].single, 1);
  const meter = await api.workspace({ action: 'usage' });
  assert.equal(meter.total.launches, 1);
  assert.equal((await api.workspace({ action: 'projects' })).total, 1);
  assert.deepEqual(await api.workspace({ action: 'triage' }), []);
  await assert.rejects(api.workspace({ action: 'stats', project: 'secret' }), /outside/);
});

test('An empty search leaves a single draft in focus, without clearing real ambiguity', async () => {
  const cwd = join(home, 'focus');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { api, say } = conversation(projects, cwd);
  const save = async (title) =>
    (await api.draft({ ...draft('focus'), title, route: 'here', start: false })).split(' ')[0];
  const empty = async () => assert.equal(await api.status({ q: 'absent' }), 'No matching tickets');

  say('Draft two tasks.');
  const id = await save('Return the answer');
  await save('Explain the answer');
  await empty();
  await api.ticket({ id });
  say('Start it.');
  await assert.rejects(api.dispatch({ id }), /unambiguous match/);
  assert.equal((await client.get(id)).ticket.state, 'open');

  say('Show me the answer tickets.');
  await api.status({ q: 'answer' });
  await empty();
  await api.ticket({ id });
  say('Start it.');
  await assert.rejects(api.dispatch({ id }), /unambiguous match/);

  say('Find the ticket about returning the answer.');
  await empty();
  await api.status({ q: 'Return the answer' });
  say('Start the absent one.');
  await empty();
  assert.equal((await api.dispatch({ id })).action, 'start');
  assert.equal((await client.get(id)).ticket.state, 'open');

  say('Check for duplicates and draft a fix.');
  await empty();
  const fresh = await save('Correct the value');
  await empty();
  say('Start it.');
  assert.equal((await api.dispatch({ id: fresh })).state, 'working');
  // Claiming the draft changed its revision. It is still the same ticket.
  say('Stop it.');
  assert.equal((await api.manage({ id: fresh, action: 'stop' })).state, 'paused');
  cli(cwd, 'retire', fresh);
});

test('Ambiguous work requires an explicit chat choice with revision protection', async () => {
  const cwd = join(home, 'many');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Draft a couple of tasks.');
  const ids = [];
  for (const suffix of ['A', 'B']) {
    const text = await api.draft({
      ...draft('many'),
      title: 'Include a new value ' + suffix,
      start: false,
    });
    ids.push(text.split(' ')[0]);
  }
  say('Launch the value change.');
  assert.match(await api.status({ q: 'value' }), /value A/);
  let proposal = await api.dispatch({ id: ids[1] });
  assert.equal(proposal.action, 'start');
  assert.equal((await client.get(ids[1])).ticket.state, 'open');
  say('yes');
  await assert.rejects(api.respond({ id: ids[0] }));
  const last = (await client.get(ids[1])).ticket;
  await client.change(last, 'note', { text: 'Changed in another terminal' });
  await assert.rejects(api.respond({ id: ids[1] }), /changed/);
  say('Retire the second draft.');
  proposal = await api.manage({ id: ids[1], action: 'retire', text: 'Duplicate' });
  assert.equal(proposal.action, 'retire');
  say('yes');
  assert.equal((await api.respond({ id: ids[1] })).state, 'retired');
  say('Reopen the previous draft.');
  await api.manage({ id: ids[1], action: 'reopen' });
  say('confirm');
  assert.equal((await api.respond({ id: ids[1] })).state, 'open');
  const ref = (await client.get(ids[0])).ticket;
  assert.equal(ref.state, 'open');
  assert.equal(ref.usage.requests, 0);
});

test('A workspace can confirm a bounded group across repositories and inspect both outcomes', async () => {
  const root = join(home, 'Group'),
    names = ['left', 'right'];
  for (const n of names) repo(join(root, n));
  cli(root, 'init', '--discover', '--apply', '--space', 'Group', '--budget', '0.50', ...checks);
  const { projects } = await resolveScope(client, root);
  const { api, say } = conversation(projects, root);
  say('Please prepare two independent fixes and run them together.');
  const ids = [];
  for (const n of names) ids.push((await api.draft({ ...draft(n), start: false })).split(' ')[0]);
  const plan = await api.dispatch({ ids });
  assert.equal(plan.totalLimit, 1);
  assert.equal(plan.jobs.length, 2);
  for (const id of ids) assert.equal((await client.get(id)).ticket.state, 'open');
  say('Yes');
  const running = await api.respond({ id: plan.id });
  assert.ok(
    running.every((v) => v.pending),
    JSON.stringify(running),
  );
  await assert.rejects(api.respond({ id: plan.id }));
  say('How did the work go?');
  for (const id of ids) {
    const t = await api.ticket({ id, wait: true });
    if (t.point?.kind !== 'delivery')
      assert.fail(
        JSON.stringify(t) +
          ' · ' +
          readFileSync(join(home, 'state', 'profiles', 'local', 'jobs', id, 'launcher.log'), 'utf8'),
      );
  }
  say('Yes');
  await assert.rejects(api.respond({ id: ids[0] }));
  for (const id of ids) {
    say('Show this result first');
    assert.match((await api.ticket({ id })).evidence.diff, /42/);
    say('yes');
    assert.equal((await api.respond({ id })).state, 'delivered');
  }
  assert.equal((await api.workspace({ action: 'stats' })).total, 2);
});

test('One chat request runs a whole bundle up to the single final delivery', async () => {
  const cwd = join(home, 'series');
  repo(cwd, 'series');
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Change the calculation and update its note with a single delivery.');
  const t = await api.bundle({
    project: 'series',
    design: 'Write the answer and its note',
    start: true,
    tasks: [
      { title: 'Calculation', criteria: 'Return 42', scope: ['answer.cjs'], proof: 'command' },
      { title: 'Note', criteria: 'Document 42', scope: ['notes.txt'], proof: 'regression' },
    ],
  });
  assert.equal(t.step, 2, JSON.stringify(t));
  assert.equal(t.point.kind, 'delivery');
  assert.ok(t.evidence.gates.includes('regression'));
  assert.match(t.evidence.diff, /answer.cjs/);
  assert.match(t.evidence.diff, /notes.txt/);
  say('yes');
  assert.equal((await api.respond({ id: t.id })).state, 'delivered');
  assert.equal(git(cwd, 'show', 'relais/series/integration:notes.txt'), '42');
});

test('The orchestrator gives each ticket its own effort, and a review never gets less than the project asks', async (t) => {
  const root = join(home, 'Efforts');
  repo(root);
  cli(
    root,
    'init',
    '--project',
    'efforts',
    '--effort',
    'high',
    '--budget',
    '0.50',
    '--review',
    'always',
    ...checks,
  );
  process.env.FAKE_CLAUDE_RECORD = join(home, 'efforts');
  t.after(() => delete process.env.FAKE_CLAUDE_RECORD);
  const { projects } = await resolveScope(client, root);
  const { api, say } = conversation(projects, root);
  say('Please fix the answer.');
  const id = (await api.draft({ ...draft('efforts'), route: 'delegated', effort: 'low' })).id;
  assert.equal((await api.ticket({ id, wait: true })).point.kind, 'delivery');
  assert.equal((await client.get(id)).ticket.effort, 'low');
  const effort = (role) => {
    const { args } = JSON.parse(readFileSync(join(home, 'efforts.' + role + '.json'), 'utf8'));
    return args[args.indexOf('--effort') + 1];
  };
  assert.deepEqual([effort('worker'), effort('review')], ['low', 'high']);
  say('Prepare the next ones, do not start them.');
  const prose = { criteria: 'Return 42', scope: ['answer.cjs'], proof: 'command' };
  const { id: bundle } = await api.bundle({
    project: 'efforts',
    design: 'Two steps',
    tasks: [
      { ...prose, title: 'Find the cause', effort: 'xhigh', model: 'opus' },
      { ...prose, title: 'Fix the text' },
    ],
  });
  const steps = (await client.list({ bundle })).tickets
    .sort((a, b) => a.step - b.step)
    .map((x) => [x.effort, x.model]);
  assert.deepEqual(steps, [
    ['xhigh', 'opus'],
    [undefined, undefined],
  ]);
});

test('Agents and reviews take the model and effort of the conversation that asked', async (t) => {
  const root = join(home, 'Inherited');
  repo(root, 'series');
  cli(root, 'init', '--project', 'inherited', '--review', 'always', ...checks);
  process.env.FAKE_CLAUDE_RECORD = join(home, 'inherited');
  t.after(() => delete process.env.FAKE_CLAUDE_RECORD);
  const { projects } = await resolveScope(client, root);
  const { api, say, session } = conversation(projects, root);
  const folder = join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'inherited');
  mkdirSync(folder, { recursive: true });
  const row = (model, effort, more = {}) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: new Date().toISOString(),
      effort,
      message: { model, usage: { input_tokens: 1, output_tokens: 1 } },
      ...more,
    }) + '\n';
  const choose = (...rows) => writeFileSync(join(folder, session + '.jsonl'), rows.join(''));
  choose(
    row('claude-opus-5-6', 'max'),
    row('claude-haiku-5-5', 'low'),
    row('claude-sonnet-5-6', 'high', { isSidechain: true }),
    row('<synthetic>', undefined),
  );
  say('Please fix the answer.');
  const scope = ['answer.cjs', 'notes.txt'];
  const { id } = await api.draft({ ...draft('inherited'), route: 'delegated', scope });
  assert.equal((await api.ticket({ id, wait: true })).point.kind, 'delivery');
  const pair = (role) => {
    const { args } = JSON.parse(readFileSync(join(home, 'inherited.' + role + '.json'), 'utf8'));
    return ['--model', '--effort'].map((k) => args[args.indexOf(k) + 1]);
  };
  assert.deepEqual(
    [pair('worker'), pair('review')],
    [
      ['claude-haiku-5-5', 'low'],
      ['claude-haiku-5-5', 'low'],
    ],
  );
  // Taken up again, it stays on the model that holds its cache.
  choose(row('claude-opus-5-6', 'max'));
  const words = 'Corrige aussi la note : elle doit contenir 42.';
  say(words);
  await api.respond({ id, text: words });
  assert.deepEqual(pair('worker'), ['claude-haiku-5-5', 'low']);
  say('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
});

test('A large delivery has a private, escaped, complete view and a human confirmation in chat', async () => {
  const cwd = join(home, 'big');
  repo(cwd, 'big');
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Expand the fixture.');
  const result = await api.draft({ ...draft('big'), route: 'delegated' });
  assert.equal(result.point.kind, 'delivery');
  assert.equal(result.evidence.diff, undefined);
  const path = fileURLToPath(result.evidence.localReview);
  assert.ok(path.startsWith(join(home, 'state')));
  const doc = readFileSync(path, 'utf8');
  assert.doesNotMatch(doc, /<script>/);
  assert.equal(doc.match(/&lt;script&gt;/g).length, 220);
  assert.ok(doc.includes(result.evidence.sha));
  assert.ok(JSON.stringify(result).length < 3500);
  const id = result.id;
  // Everyday words replace no full review.
  say('LGTM, ship it');
  await assert.rejects(api.respond({ id }), /not recognised.*“I reviewed and approve”/);
  say('Show me the changes again.');
  await api.ticket({ id });
  // A second plain yes, shown the change once more, does not use up the proposal.
  say('yes');
  await api.ticket({ id, openReview: true });
  say('J’ai relu et je valide.');
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.equal(git(cwd, 'rev-parse', 'relais/big/integration'), result.evidence.sha);
});

test('A publication still needs a recent proposal, including when integration pushes the base', async () => {
  for (const kind of ['push', 'github', 'gitlab']) {
    const project = 'publish-' + kind;
    const cwd = join(home, project);
    repo(cwd);
    const remote = join(home, project + '.git');
    git(cwd, 'init', '--bare', '--initial-branch=main', '-q', remote);
    git(cwd, 'remote', 'add', 'origin', remote);
    git(cwd, 'push', '-q', 'origin', 'main');
    git(cwd, 'config', 'user.name', 'Studio');
    git(cwd, 'config', 'user.email', 'studio@example.invalid');
    cli(cwd, 'init', '--project', project, ...checks, kind === 'push' ? '--merge' : '--delivery', kind);
    const { projects } = await resolveScope(client, cwd);
    const { say, api, age } = conversation(projects, cwd);
    say('Fix the value.');
    const { id, point } = await api.draft(draft(project));
    assert.equal(point.kind, 'delivery');
    // Everyday words send nothing off this machine.
    const words = kind === 'push' ? 'yes' : 'publish';
    say('LGTM, ship it');
    await assert.rejects(api.respond({ id }), new RegExp(`not recognised.*“${words}”`));
    say('Show me the change.');
    await api.ticket({ id });
    age(16);
    say(words);
    await assert.rejects(api.respond({ id }), /Present one decision/);
    assert.equal((await client.get(id)).ticket.state, 'approval');
    assert.equal(git(remote, 'rev-parse', 'main'), git(cwd, 'rev-parse', 'main'));
    // What this machine pushes to the base is never refreshed on the way. The
    // host merges a request with what landed since: it goes out as it is.
    const { sha } = (await client.get(id)).ticket.evidence;
    writeFileSync(join(cwd, 'note.txt'), 'Later work\n');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-qm', 'Later work');
    git(cwd, 'push', '-q', 'origin', 'main');
    say('Show me the change.');
    if (kind === 'push') await assert.rejects(api.ticket({ id }), /base advanced/);
    else assert.equal((await api.ticket({ id })).evidence.sha, sha);
    const { ticket } = await client.get(id);
    assert.deepEqual([ticket.state, ticket.evidence.sha], ['approval', sha]);
    // The following tests share this profile and its pending decision limit.
    cli(cwd, 'retire', id);
  }
});

test('A correction reaches the agent in full, however late it comes. An approval does not', async () => {
  const short = 'Corrige aussi la note : elle doit contenir 42.';
  const long = `${short}\n${'Une contrainte de plus. '.repeat(800)}\nFin de la consigne.`;
  for (const late of [true, false]) {
    const words = late ? long : short;
    const name = late ? 'late' : 'unshown';
    const cwd = join(home, name);
    repo(cwd, 'series');
    cli(cwd, 'init', ...checks);
    const { projects } = await resolveScope(client, cwd);
    const { say, api, age } = conversation(projects, cwd);
    say('Fix the value.');
    const { id, point } = await api.draft({
      ...draft(name),
      route: 'delegated',
      scope: ['answer.cjs', 'notes.txt'],
    });
    assert.equal(point.kind, 'delivery');
    // A yes to what was shown too long ago, or only after it, approves nothing.
    age(60);
    say('yes');
    await assert.rejects(api.respond({ id }), /Present one decision/);
    await api.ticket({ id });
    await assert.rejects(api.respond({ id }), /Present one decision/);
    assert.equal((await client.get(id)).ticket.state, 'approval');
    if (late) age(61);
    else say('Merci');
    say(words);
    if (!late) {
      await assert.rejects(api.respond({ id }), /call respond again now/);
      await api.ticket({ id });
    }
    // The words are the person's: the model neither copies nor rewrites them.
    const text = late ? undefined : 'Corriger.';
    assert.equal((await api.respond({ id, text })).point.kind, 'delivery');
    const job = join(root(), 'jobs', id);
    const told = readFileSync(join(job, 'next.txt'), 'utf8');
    assert.ok(told.startsWith(words.slice(0, 11000).trim()), told.slice(0, 400));
    assert.equal(/goes on in the notes/.test(told), late);
    const thread = readFileSync(join(job, 'thread.txt'), 'utf8');
    assert.ok(!thread.includes('Corriger.'));
    assert.ok(thread.includes(late ? 'Fin de la consigne.' : words));
    if (late) assert.ok(thread.match(/contrainte de plus/g).length >= 798);
    assert.equal(git(cwd, 'branch', '--list', `relais/${name}/integration`), '');
  }
});

test('A start that launched nothing leaves the message its right to start', async () => {
  const cwd = join(home, 'launch');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Prepare a draft only, start nothing.');
  const reply = await api.draft({ ...draft('launch'), route: 'delegated', start: false });
  const id = reply.split(' ')[0];
  say('Start ' + id + '.');
  // The launcher cannot open its log: nothing runs.
  const log = join(process.env.RELAIS_HOME, 'profiles', 'local', 'jobs', id, 'launcher.log');
  mkdirSync(log, { recursive: true });
  await assert.rejects(api.dispatch({ id }));
  assert.equal((await client.get(id)).ticket.state, 'open');
  rmdirSync(log);
  // The same message still starts it once the launcher can run.
  assert.equal((await api.dispatch({ id })).point.kind, 'delivery');
});

test('What Claude Code tells itself is not a message from the person', async () => {
  const cwd = join(home, 'notice');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  const own = [
    '<task-notification>\n<task-id>b1</task-id>\n<summary>Background command "Fix the answer" completed (exit code 0)</summary>\n</task-notification>',
    'Another Claude session sent a message:\n<cross-session-message from="x">Yes, start it.</cross-session-message>',
    '[Cross-session idle notice] "Fix the answer", which you asked to be notified about, is idle now.',
    'Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.',
  ];
  // The end of a background task starts nothing, nor does that of a limit.
  say('Just explain why this fails.');
  for (const text of own) assert.equal(String(say(text)), '');
  await assert.rejects(
    api.draft({ ...draft('notice'), title: 'Explain the answer', route: 'delegated' }),
    /does not authorise/,
  );
  // And none of it comes between a delivery and the yes that follows it.
  say('Fix the answer.');
  const result = await api.draft({ ...draft('notice'), route: 'delegated' });
  assert.equal(result.point.kind, 'delivery');
  for (const text of own) say(text);
  say('yes');
  assert.equal((await api.respond({ id: result.id })).state, 'delivered');
});

test('What the conversation schedules for itself is not a message from the person', async () => {
  const cwd = join(home, 'planned');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, plan, api } = conversation(projects, cwd);
  // A prompt it scheduled starts nothing when it comes back.
  say('Just explain why this fails.');
  plan('Fix the answer now.');
  say('Fix the answer now.');
  await assert.rejects(
    api.draft({ ...draft('planned'), title: 'Explain the answer', route: 'delegated' }),
    /does not authorise/,
  );
  // Nor does it approve anything; the person's own words still do.
  say('Fix the answer.');
  const result = await api.draft({ ...draft('planned'), route: 'delegated' });
  assert.equal(result.point.kind, 'delivery');
  plan('Yes, I approve.');
  say('Yes, I approve.');
  await assert.rejects(api.respond({ id: result.id }));
  say('yes');
  assert.equal((await api.respond({ id: result.id })).state, 'delivered');
});

test('A window that is cleared or branched keeps its tools on what the person writes there', async () => {
  const cwd = join(home, 'moved');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, move, api, folder, session } = conversation(projects, cwd);
  const seat = () => JSON.parse(readFileSync(join(folder, session + '.session'), 'utf8')).current;
  say('Follow the exports.');
  await api.workspace({ action: 'follow', topic: 'Exports' });
  say('Fix the answer.');
  const cleared = move('clear');
  assert.equal(seat(), cleared);
  // What was asked before /clear starts nothing after it.
  const ask = { ...draft('moved'), route: 'delegated' };
  await assert.rejects(api.draft(ask), /No message available/);
  say('Fix the answer.');
  const { id, point } = await api.draft(ask);
  assert.equal(point.kind, 'delivery');
  move('fork', true);
  assert.equal(seat(), cleared);
  // Nor does a yes in a branch approve what only the other session has shown.
  const branch = move('fork');
  assert.equal(seat(), branch);
  say('yes');
  await assert.rejects(api.respond({ id }), /Present one decision/);
  await api.ticket({ id });
  say('yes');
  assert.equal((await api.respond({ id })).state, 'delivered');
  // What the person asked to hear about goes with them.
  say('Follow the imports too.');
  const { following } = await api.workspace({ action: 'follow', topic: 'Imports' });
  assert.deepEqual(following, ['exports', 'imports']);
});

test('The work of an agent shown on a base that gives no answer needs no other session', async () => {
  const cwd = join(home, 'silent');
  repo(cwd);
  const phone = join(home, 'silent.phone');
  // Only the new base needs that phone, which no sandbox would show.
  const ready = `[ ! -e late.txt ] || [ -e '${phone}' ] || { echo x > left.txt; exit 75; }`;
  cli(cwd, 'init', '--check', ready, ...checks.slice(2, 6), '--trusted', '--accept');
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Fix the answer.');
  const { id } = await api.draft({ ...draft('silent'), route: 'delegated' });
  const paid = async () => {
    const { events } = await client.get(id);
    return events.filter((e) => e.action === 'usage').length;
  };
  const sessions = await paid();
  writeFileSync(join(cwd, 'late.txt'), 'Late\n');
  git(cwd, 'add', '.');
  git(cwd, '-c', 'user.name=Studio', '-c', 'user.email=studio@example.invalid', 'commit', '-qm', 'Late');
  say('Show me the change.');
  const shown = await api.ticket({ id });
  assert.match(
    shown.failed,
    /could not answer \(exit 75\)[^]*were taken out of it\. To see them: git show/,
  );
  writeFileSync(phone, '');
  say('yes');
  await api.respond({ id });
  await until(
    async () => (await client.get(id)).ticket.state === 'approval',
    () => 'the work on its new base',
  );
  const { evidence } = (await client.get(id)).ticket;
  const files = git(cwd, 'ls-tree', '--name-only', evidence.sha).split('\n');
  assert.deepEqual([files.includes('late.txt'), files.includes('left.txt')], [true, false]);
  assert.equal(await paid(), sessions);
  cli(cwd, 'retire', id);
});

test(
  'A decision that arrives while the person is away opens one turn to present it',
  { timeout: 90000 },
  async () => {
    const cwd = join(home, 'away');
    repo(cwd);
    cli(cwd, 'init', ...checks);
    const { projects } = await resolveScope(client, cwd);
    const { say, api, folder, session } = conversation(projects, cwd);
    writeFileSync(
      join(folder, 'scope.json'),
      JSON.stringify({ since: Date.now(), topic: 'Tests', projects: projects.map((p) => p.id) }),
    );
    const env = { ...process.env, RELAIS_TOPIC: 'Tests', RELAIS_CWD: cwd };
    const turn = JSON.stringify({ session_id: session });
    const attend = (seconds, ...more) =>
      spawnSync(bin, ['__attend', String(seconds), ...more], {
        cwd,
        env,
        input: turn,
        encoding: 'utf8',
        timeout: 60000,
      });
    say('Please fix the answer in the background.');
    // Nothing to tell and nothing in progress: the window closes in silence.
    assert.equal(attend(1, 'keep').status, 0);
    const { id } = await api.draft({ ...draft('away'), route: 'delegated', background: true });
    const woken = attend(40);
    assert.equal(woken.status, 2, woken.stderr);
    assert.ok(woken.stderr.includes(id), woken.stderr);
    assert.match(woken.stderr, /Present it once with ticket/);
    // Told once.
    assert.equal(attend(1).status, 0);
    const shown = await api.ticket({ id });
    assert.equal(shown.point.kind, 'delivery');
    const decision = join(folder, keyFor(session) + '.decision.json');
    const proposal = readFileSync(decision, 'utf8');
    // One decision at a time: nothing wakes while this one awaits its answer.
    assert.equal(attend(1).status, 0);
    // Meanwhile a short turn keeps the conversation cached, once: later, an
    // answer is no longer accepted without showing the decision again.
    const kept = attend(1, 'keep');
    assert.equal(kept.status, 2, kept.stderr);
    assert.match(kept.stderr, /single word Waiting/);
    assert.equal(attend(1, 'keep').status, 0);
    // Keeping context cannot refresh the person's approval window.
    assert.equal(readFileSync(decision, 'utf8'), proposal);
    // Another message does not buy the same decision another turn.
    say('What does it change?');
    assert.equal(attend(1, 'keep').status, 0);
    await api.ticket({ id });
    // The person's next message leaves any earlier wait without a word.
    const waiting = spawn(bin, ['__attend', '30', 'keep'], {
      cwd,
      env,
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    waiting.stdin.end(turn);
    const left = new Promise((resolve) => waiting.on('exit', resolve));
    await new Promise((resolve) => setTimeout(resolve, 2000));
    say('yes');
    assert.equal(await left, 0);
    assert.equal((await api.respond({ id })).state, 'delivered');
    // Settled: nothing is left to keep the conversation for.
    assert.equal(attend(1, 'keep').status, 0);
    // Work still on its way is worth keeping the conversation for, with no
    // decision on the table yet and whichever ticket was looked at last.
    const made = cli(
      cwd,
      'ticket',
      'Later',
      '--criteria',
      'Later',
      '--scope',
      'answer.cjs',
      '--proof',
      'tests',
      '--topic',
      'Tests',
    );
    cli(cwd, 'go', made.id, '--manual');
    say('And this one?');
    await api.ticket({ id });
    // Marked as being worked on, with nobody behind it.
    assert.equal(attend(1, 'keep').status, 0);
    const job = join(root(), 'jobs', made.id, 'running.json');
    writeFileSync(job, JSON.stringify({ pid: process.pid }));
    // Settings applied inside the terminal may shorten the configured window.
    for (const [key, value] of [
      ['FORCE_PROMPT_CACHING_5M', '1'],
      ['CLAUDE_CODE_PROMPT_CACHE_TTL', '5m'],
      ['DISABLE_PROMPT_CACHING', '1'],
    ]) {
      const short = spawnSync(bin, ['__attend', '0', 'keep'], {
        cwd,
        env: { ...env, [key]: value },
        input: turn,
        encoding: 'utf8',
      });
      assert.equal(short.status, 0, short.stderr);
    }
    // A later turn of the same message starts the life of the cache again. Its
    // watch takes over: overlapping ones must not each spend a read.
    const beside = async () => {
      const child = spawn(bin, ['__attend', '30', 'keep'], {
        cwd,
        env,
        stdio: ['pipe', 'ignore', 'ignore'],
      });
      child.stdin.end(turn);
      const closed = new Promise((resolve) => child.on('exit', resolve));
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return { closed };
    };
    const first = await beside();
    assert.equal(attend(0, 'keep').status, 2);
    assert.equal(await first.closed, 0);
    const second = await beside();
    say('Keep me posted.');
    // A replacement prompt can start watching immediately, even before the
    // previous watcher notices that the person spoke again.
    for (let n = 0; n < 4; n++) {
      const busy = attend(1, 'keep');
      assert.equal(busy.status, 2, busy.stderr);
      assert.match(busy.stderr, /single word Waiting/);
    }
    // Four times at most after each message.
    assert.equal(attend(1, 'keep').status, 0);
    assert.equal(await second.closed, 0);
    // A session without a message from the person cannot spend on their behalf.
    const noMessage = spawnSync(bin, ['__attend', '0', 'keep'], {
      cwd,
      env,
      input: JSON.stringify({ session_id: randomUUID() }),
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(noMessage.status, 0, noMessage.stderr);
  },
);

// Each refresh is a paid turn: it has to find a live cache, an idle
// conversation, and the window that still shows it.
test('A conversation is kept cached only while that still serves it', { timeout: 60000 }, async () => {
  const cwd = join(home, 'cached');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, move, folder, session } = conversation(projects, cwd);
  saveScope(folder, 'Tests', projects, client.profile.device);
  const proof = ['--scope', 'answer.cjs', '--proof', 'tests', '--topic', 'Tests'];
  const { id } = cli(cwd, 'ticket', 'Later', '--criteria', 'Later', ...proof);
  cli(cwd, 'go', id, '--manual');
  writeFileSync(join(root(), 'jobs', id, 'running.json'), JSON.stringify({ pid: process.pid }));
  const transcript = join(home, 'cached.jsonl');
  const asked = (minutes) =>
    writeFileSync(
      transcript,
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date(Date.now() - minutes * 60000).toISOString(),
        message: { model: 'claude-opus-5-6', usage: { input_tokens: 9, output_tokens: 9 } },
      }) + '\n',
    );
  const watch = (seconds) => {
    const child = spawn(bin, ['__attend', String(seconds), 'keep'], {
      cwd,
      env: { ...process.env, RELAIS_TOPIC: 'Tests', RELAIS_CWD: cwd },
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    child.stdin.end(JSON.stringify({ session_id: session, transcript_path: transcript }));
    return new Promise((resolve) => child.on('exit', resolve));
  };
  const during = async (change) => {
    const code = watch(30);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    change();
    return await code;
  };
  const reset =
    'Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.';
  say('Where does it stand?');
  asked(53);
  assert.equal(await watch(1), 2);
  // A request sent since the watch began gives the cache its whole life again.
  asked(-0.05);
  const from = Date.now();
  assert.equal(await watch(1), 2);
  assert.ok(Date.now() - from > 3000);
  // That turn met a usage limit: hours later there is nothing to go on with.
  say('<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>');
  assert.equal(JSON.parse(say(reset)).decision, 'block');
  assert.equal(String(say(reset)), '');
  // The computer slept past the life of the cache.
  asked(70);
  assert.equal(await watch(1), 0);
  asked(1);
  // The end of a background task opened a turn, which ends with its own watch.
  const notice = '<task-notification>The suite ended.</task-notification>';
  assert.equal(await during(() => say(notice)), 0);
  // The window went on to another conversation.
  assert.equal(await during(() => move('clear')), 0);
});

test('A pause the person asked for does not call them back', { timeout: 60000 }, async () => {
  const cwd = join(home, 'stopped');
  repo(cwd, 'wait');
  cli(cwd, 'init', ...checks, '--max-decisions', '50');
  const { projects } = await resolveScope(client, cwd);
  const { say, api, folder, session } = conversation(projects, cwd);
  saveScope(folder, 'Tests', projects, client.profile.device);
  const attend = () =>
    spawnSync(bin, ['__attend', '1'], {
      cwd,
      env: { ...process.env, RELAIS_TOPIC: 'Tests', RELAIS_CWD: cwd },
      input: JSON.stringify({ session_id: session }),
      encoding: 'utf8',
    });
  const state = async (id) => (await client.get(id)).ticket.state;
  say('Please fix the answer.');
  const own = await api.draft({ ...draft('stopped'), route: 'here' });
  say('Stop it.');
  assert.equal((await api.manage({ id: own.id, action: 'stop' })).state, 'paused');
  assert.equal(attend().status, 0);
  // A job under way pauses its ticket once its session has ended.
  say('Please update the calculation in the background.');
  const { id } = await api.draft({ ...draft('stopped'), route: 'delegated', background: true });
  await waitForEdit((...args) => git(cwd, ...args), id);
  say('Stop it.');
  await api.ticket({ id });
  assert.match(await api.manage({ id, action: 'stop' }), /Stop requested/);
  await until(async () => (await state(id)) === 'paused', 'the pause');
  assert.equal(attend().status, 0);
  // Stopped from elsewhere, it is news.
  say('Resume the first one.');
  cli(cwd, 'go', own.id, '--manual');
  cli(cwd, 'stop', own.id);
  const woken = attend();
  assert.equal(woken.status, 2, woken.stderr);
  assert.ok(woken.stderr.includes(own.id));
  for (const left of [own.id, id]) cli(cwd, 'retire', left);
});

test('Opening the dashboard in chat passes the one-use code only to the browser', async () => {
  const view = { path: join(home, 'opened') };
  const opened = () =>
    readFileSync(view.path, 'utf8')
      .trim()
      .split('\n')
      .map((s) => new URL(s));
  const path = join(home, 'board');
  repo(path);
  cli(path, 'init', ...checks);
  const { projects } = await resolveScope(client, path);
  const tools = leadTools(
    client,
    projects,
    'Views',
    topicDir('Views', home),
    true,
    randomUUID(),
    undefined,
    { project: 'board' },
    view,
  );
  const workspace = tools.find((t) => t.name === 'workspace').run;
  const result = await workspace({ action: 'dashboard' });
  assert.equal(opened()[0].searchParams.get('project'), 'board');
  const code = new URLSearchParams(opened()[0].hash.slice(1)).get('code');
  assert.ok(code);
  assert.ok(!JSON.stringify(result).includes(code));
  assert.ok(!JSON.stringify(result).includes(client.profile.token));
  const res = await fetch(result.dashboard);
  assert.equal(res.status, 200);
  await workspace({ action: 'dashboard' });
  assert.equal(opened()[0].origin, opened()[1].origin);
  assert.notEqual(opened()[0].hash, opened()[1].hash);
});

test('The guide opens in the browser only for someone who asks to see it', async () => {
  const view = { path: join(home, 'guide-opened') };
  const opened = () => readFileSync(view.path, 'utf8').split('\n').filter(Boolean);
  writeFileSync(view.path, '');
  const cwd = join(home, 'handbook');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd, true, undefined, view);
  // Claude looks there for help of its own, or the person only wants the address.
  for (const words of ['Put these two fixes in the list and launch it.', 'Where is the guide?']) {
    say(words);
    const { opened: shown, guide, hint } = await api.workspace({ action: 'guide' });
    assert.equal(shown, false, words);
    assert.equal(new URL(guide).host, 'moukrea.github.io');
    assert.match(hint, /Give them its address/);
  }
  assert.deepEqual(opened(), []);
  say('Open the Relais guide.');
  const { opened: shown, guide, hint } = await api.workspace({ action: 'guide' });
  assert.equal(shown, true);
  assert.equal(hint, undefined);
  assert.deepEqual(opened(), [guide]);
});

test('Review choices and test protection preserve explicit negative instructions', () => {
  assert.equal(turnIntent('Oui pour le plan').approvalFor, 'plan');
  assert.equal(turnIntent('Oui pour la livraison').approvalFor, 'delivery');
  assert.equal(turnIntent('I reviewed and approve').reviewed, true);
  assert.equal(turnIntent('J’ai relu et je valide.').reviewed, true);
  for (const text of ['J’ai relu.', 'I reviewed the diff.', 'Oui, mais attends.', 'Thanks']) {
    assert.equal(turnIntent(text).decision, undefined);
    assert.equal(turnIntent(text).canStart, false);
  }
  assert.equal(turnIntent('Ne lance rien pour ces tests sans les modifier.').canStart, false);
  assert.equal(turnIntent('Test: Do not start without changing them').canStart, false);
  assert.equal(turnIntent('Stop the job').canStart, false);
  assert.equal(turnIntent('Non, garde aussi les valeurs négatives.').canCorrect, true);
});

test('A stale approval is refreshed in chat without another model call, and never applied', async () => {
  const cwd = join(home, 'refresh');
  repo(cwd);
  cli(cwd, 'init', ...checks);
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Fix the value.');
  const result = await api.draft(draft('refresh'));
  const id = result.id;
  const before = (await client.get(id)).ticket;
  const advance = (file) => {
    writeFileSync(join(cwd, file), 'New information\n');
    git(cwd, 'add', file);
    git(
      cwd,
      '-c',
      'user.name=Studio',
      '-c',
      'user.email=studio@example.invalid',
      'commit',
      '-qm',
      'New information',
    );
  };
  advance('note.txt');
  say('Actualise la base et rejoue les contrôles.');
  const proposal = await api.manage({ id, action: 'recheck' });
  assert.equal(proposal.action, 'recheck');
  say('Oui');
  const again = await api.respond({ id });
  assert.equal(again.point.kind, 'delivery');
  assert.notEqual(again.evidence.sha, before.evidence.sha);
  assert.deepEqual((await client.get(id)).ticket.calls, before.calls);
  // The base moves once more before the answer, which was for that commit.
  advance('more.txt');
  say('Je valide');
  const newer = await api.respond({ id });
  assert.equal(newer.point.kind, 'delivery');
  assert.notEqual(newer.evidence.sha, again.evidence.sha);
  assert.deepEqual((await client.get(id)).ticket.calls, before.calls);
  assert.equal(git(cwd, 'branch', '--list', 'relais/refresh/integration'), '');
  say('Je valide');
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.equal(git(cwd, 'show', 'relais/refresh/integration:more.txt'), 'New information');
});

test('A manual binary review in chat cannot serve as delivery approval', async () => {
  const cwd = join(home, 'binary');
  repo(cwd, 'binary');
  cli(cwd, 'init', ...checks, '--flow', 'guided');
  const { projects } = await resolveScope(client, cwd);
  const { say, api } = conversation(projects, cwd);
  say('Update the answer and sample together.');
  const { id, point } = await api.draft({
    ...draft('binary'),
    route: 'delegated',
    risk: 'high',
    scope: ['answer.cjs', 'sample.bin'],
  });
  assert.equal(point.kind, 'plan');
  say('I approve the plan');
  const pending = await api.respond({ id });
  assert.equal(pending.state, 'review');
  assert.equal(pending.evidence.binary, true);
  assert.equal(pending.point.kind, 'return');
  assert.ok(pending.evidence.localReview);
  say('I reviewed the files.');
  await assert.rejects(api.respond({ id, text: 'I reviewed the files.' }), /recognised/);
  assert.equal((await client.get(id)).ticket.state, 'review');
  say('Show me the changes again.');
  await api.ticket({ id });
  say('I reviewed and approve');
  const result = await api.respond({ id });
  assert.equal(result.point.kind, 'delivery');
  assert.equal(git(cwd, 'branch', '--list', 'relais/binary/integration'), '');
  say('J’ai relu et je valide.');
  assert.equal((await api.respond({ id })).state, 'delivered');
  assert.equal(git(cwd, 'cat-file', '-s', 'relais/binary/integration:sample.bin'), '500');
});

test(
  'Chat can stop an in-flight job and keep its work separate from the checkout',
  { timeout: 30000 },
  async () => {
    const cwd = join(home, 'pause');
    repo(cwd, 'wait');
    cli(cwd, 'init', ...checks);
    const { projects } = await resolveScope(client, cwd);
    const { say, api } = conversation(projects, cwd);
    say('Please update the calculation in the background.');
    const { id } = await api.draft({ ...draft('pause'), route: 'delegated', background: true });
    await waitForEdit((...args) => git(cwd, ...args), id);
    say('Which agent is working on this?');
    const active = await api.workspace({ action: 'terminals' });
    assert.equal(active.length, 1);
    assert.equal(active[0].backend, 'tmux');
    assert.equal(active[0].role, 'worker');
    assert.equal(active[0].ticket, id);
    assert.equal(active[0].project, 'pause');
    assert.equal(active[0].key, undefined);
    await assert.rejects(api.workspace({ action: 'terminal', id }), /explicit/);
    say('Ouvre le terminal de l’agent.');
    const info = await api.workspace({ action: 'terminal', id });
    assert.match(
      info.attach,
      /^tmux -L claude-relais attach-session -t =R-[A-F0-9]{10}-worker-[a-zA-Z0-9]{10}$/,
    );
    assert.ok(info.attach.includes(id));
    await assert.rejects(api.workspace({ action: 'terminal', id }));
    say('Arrête le travail.');
    await api.ticket({ id });
    const result = await api.manage({ id, action: 'stop' });
    assert.match(result, /Stop requested/);
    const stopped = await api.ticket({ id, wait: true });
    assert.equal(stopped.state, 'paused');
    assert.deepEqual(await api.workspace({ action: 'terminals' }), []);
    assert.equal(git(cwd, 'show', 'relais/pause/' + id + ':answer.cjs'), 'module.exports = 41');
    assert.equal(git(cwd, 'show', 'main:answer.cjs'), 'module.exports = 40');
    say('Libère le ticket pour une autre machine.');
    assert.equal((await api.manage({ id, action: 'release' })).action, 'release');
    say('oui');
    assert.equal((await api.respond({ id })).state, 'open');
  },
);

test('A brand new workspace can be configured and used in the same conversation', async () => {
  const cwd = join(home, 'First');
  for (const name of ['frontend', 'backend', 'do-not-link']) repo(join(cwd, name));
  writeFileSync(
    join(cwd, 'frontend', 'package.json'),
    JSON.stringify({ scripts: { test: 'node --test' } }),
  );
  symlinkSync(join(home, 'cart'), join(cwd, 'alias'));
  const scope = await resolveScope(client, cwd);
  assert.equal(scope.kind, 'unbound');
  const { say, api } = conversation(scope.projects, cwd, true, scope);
  assert.equal(conversation(scope.projects, cwd, false, scope).api.link, undefined);
  say('Configure the frontend and backend here.');
  const candidates = await api.link({ action: 'inspect' });
  assert.equal(candidates.total, 3);
  assert.equal(candidates.projects.find((p) => p.folder === 'frontend').suggestion, 'npm test');
  const select = {
    action: 'preview',
    space: 'First',
    projects: [
      { folder: 'frontend', check: checks[1], regression: checks[3], budget: 1 },
      { folder: 'backend', check: 'node --test', budget: 0.5 },
    ],
  };
  await assert.rejects(api.link({ action: 'preview', projects: [{ folder: '../cart' }] }));
  await assert.rejects(api.link({ action: 'preview', projects: [{ folder: 'alias' }] }));
  await assert.rejects(
    api.link({ ...select, projects: [...select.projects, { folder: 'do-not-link', budget: -2 }] }),
  );
  const offer = await api.link(select);
  assert.equal(offer.sandbox, 'linux');
  assert.equal(offer.projects.length, 2);
  assert.equal((await resolveScope(client, cwd)).kind, 'unbound');
  await assert.rejects(api.link({ action: 'confirm' }));
  say('Yes');
  await assert.rejects(api.link({ action: 'confirm' }));
  assert.equal((await resolveScope(client, cwd)).kind, 'unbound');
  say('Preview it again.');
  await api.link(select);
  say('Confirm this folder');
  await assert.rejects(api.link({ action: 'confirm', space: 'Wrong' }), /cannot change/);
  const result = await api.link({ action: 'confirm', projects: select.projects });
  assert.deepEqual(result.linked, ['frontend', 'backend']);
  await assert.rejects(api.link({ action: 'confirm' }));
  await assert.rejects(api.draft(draft('frontend')));
  assert.equal(scope.kind, 'space');
  assert.deepEqual(scope.projects.map((p) => p.id).sort(), ['backend', 'frontend']);
  assert.equal((await resolveScope(client, join(cwd, 'backend'))).project, 'backend');
  assert.equal((await api.workspace({ action: 'projects' })).total, 2);
  assert.equal((await client.list({ project: 'frontend' })).total, 0);
  say('Give lea read-only access to the frontend.');
  const access = await api.access({
    action: 'grant',
    account: 'lea',
    project: 'frontend',
    role: 'reader',
  });
  assert.equal(access.preview, true);
  assert.equal(access.before.previousRole, 'none');
  await assert.rejects(
    api.access({
      action: 'grant',
      account: 'lea',
      project: 'do-not-link',
      role: 'reader',
    }),
    /managed project/,
  );
  say('Fix the value on the frontend.');
  await assert.rejects(api.draft(draft('do-not-link')), /outside/);
  if (sandbox) {
    const done = await api.draft(draft('frontend'));
    assert.equal(done.point.kind, 'delivery');
    say('Je valide.');
    assert.equal((await api.respond({ id: done.id })).state, 'delivered');
  }
});
test('The preview of a project mounts its dependencies and names a program its checks would miss', async (t) => {
  if (!sandbox) return t.skip('Bubblewrap unavailable');
  const cwd = join(home, 'Mounted');
  repo(cwd);
  const who = ['-c', 'user.name=Studio', '-c', 'user.email=studio@example.invalid'];
  for (const [name, text] of [
    ['.gitignore', 'node_modules/\n'],
    ['package.json', JSON.stringify({ scripts: { test: 'mini' } })],
    ['package-lock.json', '{}\n'],
  ])
    writeFileSync(join(cwd, name), text);
  git(cwd, 'add', '.');
  git(cwd, ...who, 'commit', '-qm', 'Manifests');
  mkdirSync(join(cwd, 'node_modules', 'mini'), { recursive: true });
  writeFileSync(join(cwd, 'node_modules', 'mini', 'index.js'), '');
  // As a version manager does, in a folder of the person.
  writeFileSync(join(home, '.bin', 'probe'), '#!/bin/sh\n', { mode: 0o700 });
  const scope = await resolveScope(client, cwd);
  const { say, api } = conversation(scope.projects, cwd, true, scope);
  const preview = (item) => api.link({ action: 'preview', projects: [{ project: 'mounted', ...item }] });
  // A project that installs its own dependencies gets none mounted.
  cli(cwd, 'init', '--project', 'mounted', '--prepare', 'npm ci');
  say('Set up this project. Run probe for the checks.');
  const own = await preview({ check: 'probe --all', regression: 'probe --all' });
  assert.deepEqual(own.projects[0].dependencies, []);
  assert.equal(own.warnings.length, 1);
  assert.match(own.warnings[0], /^probe is installed where the sandbox does not look/);
  cli(cwd, 'init', '--project', 'mounted', '--prepare', '');
  say('Suggest the checks.');
  const { projects, warnings } = await preview({});
  assert.deepEqual([projects[0].check, projects[0].dependencies], ['npm test', ['node_modules']]);
  assert.equal(warnings, undefined);
  say('Confirm this folder');
  await api.link({ action: 'confirm' });
  assert.deepEqual(cli(cwd, 'doctor').dependencies, ['node_modules']);
});
test('A clone that was moved is not set up anew from its conversation', async () => {
  const old = join(home, 'Former'),
    cwd = join(home, 'Current');
  repo(old, 'ask');
  const own = ['--check', 'node --check answer.cjs', '--trusted', '--accept'];
  cli(old, 'init', '--project', 'moving', ...own);
  const wants = ['--criteria', 'Return 42', '--scope', 'answer.cjs'];
  const { id } = cli(old, 'ticket', 'Return 42', ...wants);
  assert.equal(cli(old, 'go', id).point.kind, 'question');
  renameSync(old, cwd);
  const scope = await resolveScope(client, cwd);
  const { say, api } = conversation(scope.projects, cwd, true, scope);
  say('Set up this project.');
  const hint = `moving was linked at ${old}, and is here now. To have its tickets follow: claude-relais init`;
  assert.equal(scope.hint, hint);
  assert.equal((await api.link({ action: 'inspect' })).projects[0].moved, hint);
  await assert.rejects(
    api.link({ action: 'preview', projects: [{ check: 'node --test' }] }),
    /moving was linked at /,
  );
  assert.equal(cli(cwd, 'init')[0].was, old);
  assert.equal((await resolveScope(client, cwd)).project, 'moving');
});
test('Linking from a project subdirectory binds its root and rejects a different branch after preview', async () => {
  const root = join(home, 'FirstShop'),
    cwd = join(root, 'src');
  repo(root);
  const scope = await resolveScope(client, cwd);
  const { say, api } = conversation(scope.projects, cwd, true, scope);
  const request = { action: 'preview', projects: [{ project: 'firstshop', check: 'node --test' }] };
  say('Initialise ce projet.');
  assert.equal((await api.link(request)).root, root);
  git(root, 'switch', '-q', '-c', 'next');
  say('Je confirme ce dossier.');
  await assert.rejects(api.link({ action: 'confirm' }), /changed/);
  assert.equal((await resolveScope(client, cwd)).kind, 'unbound');
  say('Utilise la nouvelle branche.');
  await api.link(request);
  say('Je confirme ce dossier.');
  const result = await api.link({ action: 'confirm' });
  assert.equal(result.project, 'firstshop');
  assert.equal(scope.kind, 'project');
  assert.equal((await api.workspace({ action: 'projects' })).projects[0].path, root);
  assert.equal((await resolveScope(client, root)).project, 'firstshop');
  assert.equal(run(cwd, '--dry-run').root, root);
});
