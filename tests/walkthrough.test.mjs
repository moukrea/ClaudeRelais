import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { kit } from '../scripts/guide/kit.mjs';
import { kinds, script, walk } from '../scripts/guide/walk.mjs';
import {
  cli,
  client,
  conversation,
  draft,
  git,
  home,
  opening,
  repo,
  resolveScope,
  sandbox,
  turnIntent,
} from './fixtures/chat.mjs';

// The words in the bubbles, including punctuation, must work at the prompt.
// Only the model responses are scripted. The chat hooks, sessions, worktrees,
// budget, decisions, checks and integration branch belong to the native CLI.
function lines(lang, kind) {
  const say = script(lang);
  return {
    question: [say.background, say.answer, say.delivery],
    sensitive: [say.request, say.yes],
    typo: [say.typo],
    cross: [say.cross, say.yes, say.delivery, say.delivery],
    auto: [say.launch],
    list: [say.offer],
  }[kind];
}
// What a reader sees, with the typographic spaces and entities undone.
const shownIn = (lang) =>
  kinds
    .map((kind) => walk(kit(lang, ''), kind))
    .join('\n')
    .replaceAll('\u00a0', ' ')
    .replaceAll('&amp;', '&');

const commit = (cwd, title, ...files) => {
  git(cwd, 'add', ...files);
  const who = ['-c', 'user.name=Studio', '-c', 'user.email=studio@example.invalid'];
  git(cwd, ...who, '-c', 'commit.gpgsign=false', 'commit', '-qm', title);
};
// The project of the guide: a cart, and a page that the person left half done.
async function shop(lang, project, ...options) {
  const fr = lang === 'fr';
  const cwd = join(home, project);
  const file = fr ? 'panier.js' : 'cart.js';
  const tests = fr ? 'panier.test.js' : 'cart.test.js';
  const amount = fr ? 'apresRemise' : 'afterDiscount';
  const page = fr ? 'accueil.js' : 'home.js';
  const pageCheck = page.replace('.js', '.test.js');
  const original = "module.exports = 'Studio'\n";
  const unfinished = "module.exports = ''\n";
  repo(cwd, 'shipping');
  for (const [name, text] of [
    [file, `module.exports = function cost(${amount}) {\n  return 5\n}\n`],
    [
      tests,
      `const assert = require('node:assert/strict')\nconst cost = require('./${file}')\nassert.equal(cost(49), 5)\n`,
    ],
    [page, original],
    [pageCheck, `require('node:assert/strict').ok(require('./${page}'), 'Missing title')\n`],
  ])
    writeFileSync(join(cwd, name), text);
  commit(cwd, 'Initial fee', file, tests, page, pageCheck);
  cli(
    cwd,
    'init',
    '--project',
    project,
    '--check',
    'node --test',
    '--regression',
    'node --check ' + file,
    '--budget',
    '2',
    ...options.map((option) => (option === 'FILE' ? file : option)),
    ...(sandbox ? [] : ['--trusted', '--accept']),
  );
  // The local draft is a real failing test, not a fictional failure of a model.
  const check = (dir, ...only) =>
    spawnSync(process.execPath, ['--test', ...only], {
      env: { PATH: process.env.PATH },
      cwd: dir,
      encoding: 'utf8',
      timeout: 12000,
    });
  assert.equal(check(cwd).status, 0);
  writeFileSync(join(cwd, page), unfinished);
  const broken = check(cwd);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /Missing title/);

  // What the last panel says: the tested commit is on the integration branch,
  // the base did not move and the draft is where the person left it.
  const branch = `relais/${project}/integration`;
  const rule = `return ${amount} >= 50 ? 0 : 5`;
  const delivered = (sha) => {
    assert.ok(git(cwd, 'show', branch + ':' + file).includes(rule));
    assert.ok(git(cwd, 'show', branch + ':' + tests).includes('52 - 4'));
    assert.equal(git(cwd, 'rev-parse', branch), sha);
    assert.ok(git(cwd, 'show', 'main:' + file).includes('return 5'));
    assert.equal(git(cwd, 'status', '--porcelain'), 'M ' + page);
    assert.equal(readFileSync(join(cwd, page), 'utf8'), unfinished);
    assert.equal(git(cwd, 'show', branch + ':' + page), original.trim());
    assert.deepEqual(
      git(cwd, 'diff', '--name-only', 'main', branch).split('\n').sort(),
      [file, tests].sort(),
    );
    // The same edit next to the draft: only the clean copy tells them apart.
    const copy = join(home, project + '-comparison');
    git(cwd, 'worktree', 'add', '--detach', copy, branch);
    try {
      assert.equal(check(copy).status, 0);
      writeFileSync(join(copy, page), unfinished);
      const direct = check(copy);
      assert.equal(direct.status, 1);
      assert.match(direct.stdout, /Missing title/);
      assert.equal(check(copy, tests).status, 0);
    } finally {
      git(cwd, 'worktree', 'remove', '--force', copy);
    }
  };
  return { cwd, file, tests, rule, delivered, scope: await resolveScope(client, cwd) };
}

for (const lang of ['fr', 'en']) {
  const name = lang === 'fr' ? 'boutique' : 'shop';

  test(`An agent asks, stops, and goes on with the answer (${lang})`, async () => {
    const { cwd, file, tests, delivered, scope } = await shop(lang, name);
    const { api, say } = conversation(scope.projects, cwd);
    const [request, answer, approval] = lines(lang, 'question');
    say(request);
    const { id, point } = await api.draft({
      ...draft(name),
      title: request,
      criteria: 'Test the cutoff at 49 and 50 and with a coupon.',
      scope: [file, tests],
      risk: 'low',
      route: 'delegated',
    });
    assert.equal(point.kind, 'question');
    assert.equal(point.text, script(lang).question);
    const roles = () => cli(cwd, 'runs', id).map((run) => run.role);
    assert.deepEqual(roles(), ['worker']);
    say(answer);
    const result = await api.respond({ id, text: answer });
    assert.equal(result.point.kind, 'delivery');
    assert.deepEqual(roles(), ['worker', 'worker']);
    const [first, resumed] = cli(cwd, 'runs', id);
    assert.equal(resumed.resume, true);
    assert.ok(first.session);
    assert.equal(first.session, resumed.session);
    say(approval);
    assert.equal((await api.respond({ id })).state, 'delivered');
    delivered(result.evidence.sha);
    assert.equal((await client.get(id)).ticket.lastAnswer, answer);
  });

  test(`A sensitive file gets a review before the person approves (${lang})`, async (t) => {
    if (!sandbox) return t.skip('Bubblewrap unavailable');
    const project = name + '-sensitive';
    const { cwd, file, tests, rule, delivered, scope } = await shop(
      lang,
      project,
      '--sensitive',
      'FILE',
    );
    const { api, say, send, reach, end } = conversation(scope.projects, cwd, true, scope, {
      atEnd: true,
    });
    const [request, yes] = lines(lang, 'sensitive');
    // The ticket opens by itself, with the words of the person.
    const told = await send(request);
    const tree = opening.exec(told)?.[1];
    assert.ok(tree, told);
    await reach(`cd ${tree} # feat: free shipping from 50`);
    const [{ id }] = (await client.list({ project, limit: 5 })).tickets;
    const ticket = async () => (await client.get(id)).ticket;
    assert.deepEqual([(await ticket()).criteria, (await ticket()).route], [request, 'here']);
    const source = readFileSync(join(tree, file), 'utf8');
    writeFileSync(join(tree, file), source.replace('return 5', rule));
    appendFileSync(join(tree, tests), 'assert.equal(cost(50), 0)\nassert.equal(cost(52 - 4), 5)\n');
    const { systemMessage } = await end('Shipping is free from 50 after discounts.');
    const { state, evidence } = await ticket();
    assert.deepEqual([state, evidence.review], ['approval', 'Threshold checked after discounts.']);
    for (const seen of ['Independent review', evidence.review, '+  ' + rule, 'Reply “yes”'])
      assert.ok(systemMessage.includes(seen), seen + ' in ' + systemMessage);
    // The conversation did the work. A second agent only read it.
    assert.deepEqual(
      cli(cwd, 'runs', id).map((run) => run.role),
      ['review'],
    );
    await delay(1600);
    say(yes);
    assert.equal((await api.respond({ id })).state, 'delivered');
    delivered(evidence.sha);
  });

  test(`The other words of the guide start or approve what they say (${lang})`, () => {
    for (const [kind, replies] of [
      ['typo', []],
      ['cross', [undefined, 'delivery', 'delivery']],
      ['auto', []],
      ['list', []],
    ]) {
      const [prompt, ...messages] = lines(lang, kind);
      assert.ok(turnIntent(prompt).canStart, prompt);
      assert.equal(messages.length, replies.length);
      for (const [index, text] of messages.entries()) {
        const intent = turnIntent(text);
        assert.equal(intent.decision, 'approve', text);
        assert.equal(intent.approvalFor, replies[index], text);
      }
    }
    assert.equal(turnIntent(script(lang).answer).canAnswer, true);
  });

  test(`Every sentence replayed here is one the guide shows (${lang})`, () => {
    const page = shownIn(lang);
    for (const [name, sentence] of Object.entries(script(lang)))
      assert.ok(page.includes(sentence), `${name} is not shown: ${sentence}`);
  });
}
