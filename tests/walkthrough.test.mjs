import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { kit } from '../scripts/guide/kit.mjs';
import { relay } from '../scripts/guide/film.mjs';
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
function lines(lang, film) {
  const html = relay(kit(lang, ''), film);
  return [...html.matchAll(/data-utterance="(?:request|reply)">([^<]+)/g)].map((match) =>
    match[1].replaceAll('\u00a0', ' '),
  );
}

for (const lang of ['fr', 'en']) {
  test(`The full guide conversation delivers one reviewed ticket (${lang})`, async () => {
    const fr = lang === 'fr';
    const project = fr ? 'boutique' : 'shop';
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
    git(cwd, 'add', file, tests);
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
      '--sensitive',
      file,
      '--budget',
      '2',
      ...(sandbox ? [] : ['--trusted', '--accept']),
    );
    const { projects } = await resolveScope(client, cwd);
    const { api, say } = conversation(projects, cwd);
    const turns = lines(lang, 'team');
    assert.equal(turns.length, 6);
    const [request, opinion, yes, plan, answer, delivery] = turns;
    for (const kind of ['overview', 'questions']) assert.equal(lines(lang, kind)[0], request);
    say(request);
    const { id, point } = await api.draft({
      ...draft(project),
      title: request,
      criteria: 'Test the cutoff at 49 and 50 and with a coupon.',
      scope: [file, tests],
      risk: 'high',
      route: 'delegated',
    });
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
    const work = await api.respond({ id });
    assert.equal(work.point.kind, 'question');
    for (const kind of ['team', 'questions']) {
      const question = relay(kit(lang, ''), kind).match(
        /class="speech asking"[^>]*><b>Agent<\/b><span>([^<]+)/,
      );
      assert.equal(question[1].replaceAll('\u00a0', ' '), work.point.text);
    }
    const before = cli(cwd, 'runs', id);
    assert.deepEqual(
      before.map((r) => r.role),
      ['plan', 'consult', 'worker'],
    );
    say(answer);
    const result = await api.respond({ id, text: answer });
    assert.equal(result.point.kind, 'delivery');
    assert.ok(result.evidence.review);
    const runs = cli(cwd, 'runs', id);
    assert.deepEqual(
      runs.map((r) => r.role),
      ['plan', 'consult', 'worker', 'worker', 'review'],
    );
    assert.equal(runs[3].resume, true);
    assert.ok(runs[2].session);
    assert.equal(runs[2].session, runs[3].session);
    say(delivery);
    assert.equal((await api.respond({ id })).state, 'delivered');
    const branch = `relais/${project}/integration`;
    assert.ok(git(cwd, 'show', branch + ':' + file).includes(`return ${amount} >= 50 ? 0 : 5`));
    assert.ok(git(cwd, 'show', branch + ':' + tests).includes('52 - 4'));
    assert.equal(git(cwd, 'rev-parse', branch), result.evidence.sha);
    assert.ok(git(cwd, 'show', 'main:' + file).includes('return 5'));
    assert.equal(git(cwd, 'status', '--porcelain'), '');
    assert.equal((await client.get(id)).ticket.lastAnswer, answer);
  });

  test(`All other guide approvals respect the same consent rules (${lang})`, () => {
    for (const [kind, replies] of [
      ['overview', ['delivery']],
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
    const [, answer] = lines(lang, 'questions');
    assert.equal(answer, lines(lang, 'team').at(-2));
    assert.equal(turnIntent(answer).canAnswer, true);
  });
}
