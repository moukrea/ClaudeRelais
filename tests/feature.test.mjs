// Play a one-line fix and a two-project handoff against the Rust CLI. The model
// replies are scripted. Git, ticket claims, the shared API contract and both
// test commands run for real. The separate remote-reply fixture tests transport.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { kit } from '../scripts/guide/kit.mjs';
import { script } from '../scripts/guide/walk.mjs';
import {
  client,
  draft,
  home,
  repo,
  cli,
  conversation,
  resolveScope,
  git,
  root,
  sandbox,
} from './fixtures/chat.mjs';
// The approvals are the ones the guide shows. The requests are this test's own.
const consent = (l) => script(l('fr', 'en')).yes;
const approveCommit = (l) => script(l('fr', 'en')).delivery;
const pricePatch = { before: 'product.price || null', after: 'product.price ?? null' };
const priceTask = (l) =>
  l(
    'Corrige price.js pour garder 0 pour un cadeau. Sans prix, renvoie null. Si le produit manque, garde l’erreur. Lance les tests sans les modifier.',
    'Fix price.js to keep 0 for a gift. Return null for a missing price. Keep the error for a missing product. Run the tests unchanged.',
  );
const shippingTask = (l) =>
  l(
    'Offre le port dès 50 € d’achats, garde 5 € en dessous. Modifie l’API et la boutique, puis teste-les ensemble.',
    'Make shipping free from $50. Keep $5 below that. Change the API and shop, then test them together.',
  );
const shippingAnswer = (l) =>
  l('Après remise. À 48 €, on paie 5 € de port.', 'After discounts. At $48, charge $5 for shipping.');
const shippingQuestion = (l) =>
  l(
    '52 € avant remise, 48 € après. Le port est offert ?',
    '$52 before the coupon, $48 after. Is shipping free?',
  );
const seed = (dir, mode, files) => {
  repo(dir, mode);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  git(dir, 'add', '.');
  git(
    dir,
    '-c',
    'user.name=Studio',
    '-c',
    'user.email=lea@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'Initial checkout',
  );
};
// Recheck the express contract on today's CLI. Model replies are scripted.
// Historical conversation costs are loaded from the archived trials, never
// inferred from these local fixtures.
for (const lang of ['fr', 'en'])
  test(
    'A named one-line fix keeps the ticket and checks with no extra implementation call · ' + lang,
    async () => {
      const { l } = kit(lang, '');
      const project = 'gifts-' + lang;
      const dir = join(home, project);
      const title = 'Preserve a zero price';
      const file = 'price.js';
      const { before, after } = pricePatch;
      const unit = 'price.test.cjs';
      const checks = `const assert = require('node:assert/strict')
const price = require('./price.js')
for (const value of [0, 4, -2, 1.5]) assert.equal(price({price: value}),value)
assert.equal(price({}),null)
assert.throws(()=>price(undefined),TypeError)
`;
      seed(dir, 'normal', {
        [file]: 'module.exports = product => ' + before + '\n',
        [unit]: checks,
      });
      cli(
        dir,
        'init',
        '--project',
        project,
        '--check',
        'node --test',
        '--regression',
        'node --check price.js',
        ...(sandbox ? [] : ['--trusted', '--accept']),
      );
      const { projects } = await resolveScope(client, dir);
      const { say, api } = conversation(projects, dir);
      const machine = join(process.env.RELAIS_HOME, 'machine.json');
      writeFileSync(machine, JSON.stringify({ dedicated: true }));
      try {
        assert.match(say(priceTask(l), project).toString(), /product\.price \|\| null/);
        const proposal = await api.draft({
          ...draft(project),
          scope: [file],
          title,
          criteria: 'Only a missing price should return null. Do not edit tests.',
          before,
          after,
        });
        assert.equal(proposal.point?.kind, 'delivery', JSON.stringify(proposal));
        assert.equal(proposal.verified.testsUnchanged, true);
        const { ticket } = await client.get(proposal.id);
        assert.equal(ticket.evidence.inline, true);
        assert.equal(ticket.usage.requests, 0);
        assert.equal(ticket.state, 'approval');
        assert.equal(git(dir, 'branch', '--list', 'relais/' + project + '/integration'), '');
        say(consent(l));
        assert.equal((await api.respond({ id: ticket.id })).state, 'delivered');
        const landed = 'relais/' + project + '/integration';
        assert.equal(git(dir, 'show', landed + ':' + file), 'module.exports = product => ' + after);
        assert.equal(git(dir, 'show', landed + ':' + unit), checks.trim());
        assert.equal(git(dir, 'show', 'main:' + file), 'module.exports = product => ' + before);
      } finally {
        rmSync(machine);
      }
    },
  );

const job = (id, file) => readFileSync(join(root(), 'jobs', id, file), 'utf8');
const settle = async (id) => {
  for (let n = 0; n < 250; n++) {
    const t = (await client.get(id)).ticket;
    if (t.point || t.state === 'delivered') return t;
    await delay(50);
  }
  assert.fail(job(id, 'launcher.log'));
};
for (const lang of ['fr', 'en'])
  test(
    'A two-project handoff rejects a five-unit overcharge across two real repositories · ' + lang,
    async () => {
      const { l } = kit(lang, '');
      const workspace = 'Studio-' + lang;
      const dir = join(home, workspace),
        provider = 'api-' + lang,
        consumer = l('boutique', 'shop');
      const upstream = join(dir, provider),
        downstream = join(dir, consumer);
      const prelude = "const assert = require('node:assert/strict')\n";
      seed(upstream, 'overnight-' + lang, {
        'fee.js': 'module.exports = afterDiscount => 5\n',
        'checks.cjs': prelude + "const fee = require('./fee.js')\nassert.equal(fee(49), 5)\n",
      });
      seed(downstream, 'overnight-' + lang, {
        'cart.js': 'module.exports = sum => sum + 5\n',
        'checks.cjs':
          prelude +
          `const total = require('./cart.js')
assert.equal(total(49, 5), 54)
assert.equal(total(50), 55)
if (process.env.RELAIS_PROJECTS) {
  const fee = require(process.env.RELAIS_PROJECTS + '/${provider}/fee.js')
  assert.equal(total(50, fee(50)), 50, 'Expected 50 with free shipping')
  assert.equal(total(48, fee(52 - 4)), 53)
}
`,
      });
      cli(
        dir,
        'init',
        '--discover',
        '--apply',
        '--space',
        workspace,
        '--budget',
        '2',
        '--check',
        'node checks.cjs',
        '--regression',
        'if [ -n "${RELAIS_PROJECTS:-}" ]; then node checks.cjs; else node --check checks.cjs; fi',
        ...(sandbox ? [] : ['--trusted', '--accept']),
      );
      const scope = await resolveScope(client, dir);
      const { say, api } = conversation(scope.projects, dir, true, scope);
      const card = 'shipping: 0 means free shipping';
      say('Share the interface with the shop.');
      await api.coordinate({ action: 'publish', provider, consumer, contract: card, requests: true });
      say('Yes');
      await api.coordinate({ action: 'confirm' });
      say(shippingTask(l));
      const plan = await api.coordinate({
        action: 'plan',
        topic: 'Shipping',
        design: 'Calculate shipping in API and render it in the shop.',
        tasks: [
          {
            project: provider,
            title: 'Compute shipping',
            criteria: 'Free from 50, else 5',
            scope: ['fee.js', 'checks.cjs'],
          },
          {
            project: consumer,
            title: 'Show the API fee',
            scope: ['cart.js'],
            criteria: 'Show the correct total',
            uses: [provider],
          },
        ],
        start: true,
      });
      assert.equal(plan.preview.totalLimit, 4);
      say(consent(l));
      const accepted = await api.coordinate({ action: 'confirm' });
      const [first, second] = accepted.steps;
      const question = (await client.get(first.id)).ticket;
      assert.equal(question.point.kind, 'question', JSON.stringify(question.point));
      assert.equal(question.point.text, shippingQuestion(l));
      assert.equal((await client.get(second.id)).ticket.attempts, 0);
      assert.equal(question.usage.requests, 1);
      const reply = shippingAnswer(l);
      say(reply);
      const ready = await api.respond({ id: first.id, text: reply });
      assert.equal(ready.point.kind, 'delivery', JSON.stringify(ready));
      assert.equal((await client.get(second.id)).ticket.attempts, 0);
      const runs = cli(upstream, 'runs', first.id);
      assert.equal(runs.length, 2);
      assert.equal(runs[0].session, runs[1].session);
      assert.equal(runs[1].resume, true);
      say(approveCommit(l));
      const ok = await api.respond({ id: first.id });
      assert.equal(ok.state, 'delivered');
      assert.equal(ok.next.id, second.id);
      const verified = await settle(second.id);
      assert.equal(verified.state, 'approval', JSON.stringify(verified.point));
      assert.equal(verified.delivery, undefined);
      assert.equal(verified.attempts, 1);
      assert.equal(verified.usage.requests, 2);
      const checkoutRuns = cli(downstream, 'runs', second.id);
      assert.equal(checkoutRuns.length, 2);
      assert.equal(checkoutRuns[0].session, checkoutRuns[1].session);
      assert.equal(checkoutRuns[1].resume, true);
      const logs = readdirSync(join(root(), 'jobs', second.id, 'logs'))
        .sort()
        .filter((name) => name.endsWith('-regression.log'))
        .map((name) => job(second.id, 'logs/' + name));
      assert.equal(logs.length, 2);
      assert.match(logs[0], /Expected 50 with free shipping/);
      assert.match(logs[0], /55 !== 50/);
      assert.equal(logs[1].trim(), '');
      assert.ok(job(second.id, 'dossier.txt').includes(card));
      assert.equal((await client.get(first.id)).ticket.state, 'delivered');
      assert.equal(
        git(upstream, 'rev-parse', 'relais/' + provider + '/integration'),
        ready.evidence.sha,
      );
      say(l('Montre la livraison de la boutique.', 'Show the shop delivery.'));
      await api.ticket({ id: second.id });
      assert.equal(verified.point.kind, 'delivery', JSON.stringify(verified));
      assert.deepEqual(verified.evidence.peers, [{ project: provider, sha: ready.evidence.sha }]);
      say(approveCommit(l));
      assert.equal((await api.respond({ id: second.id })).state, 'delivered');
      const integration = 'relais/' + consumer + '/integration';
      assert.match(git(downstream, 'show', integration + ':cart.js'), /shipping \?\? 5/);
      assert.equal(git(downstream, 'rev-parse', integration), verified.evidence.sha);
      assert.equal(git(downstream, 'show', 'main:cart.js'), 'module.exports = sum => sum + 5');
      for (const repo of [upstream, downstream]) assert.equal(git(repo, 'status', '--porcelain'), '');
    },
  );
