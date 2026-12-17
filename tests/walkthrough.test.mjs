import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { kit } from '../scripts/guide/kit.mjs';
import { kinds, script, walk } from '../scripts/guide/walk.mjs';
import {
  cli,
  client,
  conversation,
  draft,
  git,
  home,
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
    team: [say.request, say.answer, say.delivery],
    protected: [say.request, say.opinion, say.yes, say.plan, say.answer, say.delivery],
    express: [say.typo, say.delivery],
    cross: [say.cross, say.yes, say.delivery, say.delivery],
  }[kind];
}
// What a reader sees, with the typographic spaces and entities undone.
const shownIn = (lang) =>
  kinds
    .map((kind) => walk(kit(lang, ''), kind))
    .join('\n')
    .replaceAll('\u00a0', ' ')
    .replaceAll('&amp;', '&');

for (const lang of ['fr', 'en']) {
  for (const kind of ['team', 'protected'])
    test(`Shipping stays separate from a broken draft (${lang}, ${kind})`, async () => {
      const sensitive = kind === 'protected';
      const fr = lang === 'fr';
      const project = (fr ? 'boutique' : 'shop') + (sensitive ? '-protected' : '');
      const page = fr ? 'accueil.js' : 'home.js';
      const pageCheck = page.replace('.js', '.test.js');
      const unfinished = "module.exports = ''\n";
      const original = "module.exports = 'Studio'\n";
      const cwd = join(home, project);
      const file = fr ? 'panier.js' : 'cart.js';
      const tests = fr ? 'panier.test.js' : 'cart.test.js';
      const amount = fr ? 'apresRemise' : 'afterDiscount';
      repo(cwd, 'shipping');
      writeFileSync(join(cwd, file), `module.exports = function cost(${amount}) {\n  return 5\n}\n`);
      writeFileSync(
        join(cwd, tests),
        `const assert = require('node:assert/strict')\nconst cost = require('./${file}')\nassert.equal(cost(49), 5)\n`,
      );
      writeFileSync(join(cwd, page), original);
      writeFileSync(
        join(cwd, pageCheck),
        `require('node:assert/strict').ok(require('./${page}'), 'Missing title')\n`,
      );
      git(cwd, 'add', file, tests, page, pageCheck);
      git(
        cwd,
        '-c',
        'user.name=Studio',
        '-c',
        'user.email=studio@example.invalid',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'Initial fee',
      );
      cli(
        cwd,
        'init',
        '--project',
        project,
        '--check',
        'node --test',
        '--regression',
        'node --check ' + file,
        ...(sensitive ? ['--sensitive', file, '--flow', 'guided'] : []),
        '--budget',
        '2',
        ...(sandbox ? [] : ['--trusted', '--accept']),
      );
      // The local draft is a real failing test, not a fictional failure of a model.
      const check = (dir) =>
        spawnSync(process.execPath, ['--test'], {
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
      const { projects } = await resolveScope(client, cwd);
      const { api, say } = conversation(projects, cwd);
      const turns = lines(lang, kind);
      assert.equal(turns.length, sensitive ? 6 : 3);
      const [request, opinion, yes, plan] = turns;
      const [answer, delivery] = turns.slice(-2);
      say(request);
      const job = await api.draft({
        ...draft(project),
        title: request,
        criteria: 'Test the cutoff at 49 and 50 and with a coupon.',
        scope: [file, tests],
        risk: sensitive ? 'high' : 'low',
        route: 'delegated',
      });
      const { id, point } = job;
      let work = job;
      if (sensitive) {
        assert.equal(point.kind, 'plan');
        say(opinion);
        const preview = await api.manage({ id, action: 'consult', text: opinion });
        assert.equal(preview.limit, 0.75);
        assert.deepEqual(
          cli(cwd, 'runs', id).map((r) => r.role),
          ['plan'],
        );
        say(yes);
        const second = await api.respond({ id });
        assert.ok(second.response.includes(tests));
        assert.equal((await api.ticket({ id })).point.kind, 'plan');
        say(plan);
        work = await api.respond({ id });
      }
      assert.equal(work.point.kind, 'question');
      assert.equal(script(lang).question, work.point.text);
      const before = cli(cwd, 'runs', id);
      const roles = sensitive ? ['plan', 'consult', 'worker'] : ['worker'];
      assert.deepEqual(
        before.map((r) => r.role),
        roles,
      );
      say(answer);
      const result = await api.respond({ id, text: answer });
      assert.equal(result.point.kind, 'delivery');
      assert.equal(!!result.evidence.review, sensitive);
      const runs = cli(cwd, 'runs', id);
      assert.deepEqual(
        runs.map((r) => r.role),
        [...roles, 'worker', ...(sensitive ? ['review'] : [])],
      );
      const [first, resumed] = runs.filter((r) => r.role === 'worker');
      assert.equal(resumed.resume, true);
      assert.ok(first.session);
      assert.equal(first.session, resumed.session);
      say(delivery);
      assert.equal((await api.respond({ id })).state, 'delivered');
      const branch = `relais/${project}/integration`;
      assert.ok(git(cwd, 'show', branch + ':' + file).includes(`return ${amount} >= 50 ? 0 : 5`));
      assert.ok(git(cwd, 'show', branch + ':' + tests).includes('52 - 4'));
      assert.equal(git(cwd, 'rev-parse', branch), result.evidence.sha);
      assert.ok(git(cwd, 'show', 'main:' + file).includes('return 5'));
      assert.equal(git(cwd, 'status', '--porcelain'), 'M ' + page);
      assert.equal(readFileSync(join(cwd, page), 'utf8'), unfinished);
      assert.equal(git(cwd, 'show', branch + ':' + page), original.trim());
      assert.deepEqual(
        git(cwd, 'diff', '--name-only', 'main', branch).split('\n').sort(),
        [file, tests].sort(),
      );

      // Run the exact same edit twice. The direct example uses the dirty checkout.
      // The clean checkout tests that version with the committed home page.
      const copy = join(home, project + '-comparison');
      git(cwd, 'worktree', 'add', '--detach', copy, branch);
      try {
        assert.equal(check(copy).status, 0);
        writeFileSync(join(copy, page), unfinished);
        const direct = check(copy);
        assert.equal(direct.status, 1);
        assert.match(direct.stdout, /Missing title/);
        assert.equal(
          spawnSync(process.execPath, ['--test', tests], { env: { PATH: process.env.PATH }, cwd: copy })
            .status,
          0,
        );
      } finally {
        git(cwd, 'worktree', 'remove', '--force', copy);
      }
      assert.equal((await client.get(id)).ticket.lastAnswer, answer);
    });

  test(`All other guide approvals respect the same consent rules (${lang})`, () => {
    for (const [kind, replies] of [
      ['express', ['delivery']],
      ['cross', [undefined, 'delivery', 'delivery']],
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
