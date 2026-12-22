// End-to-end protocol check against a built Relais CLI. Reference solutions
// stand in for all edits, and no Claude Code process or reader is started.
//   node --test bench/subject/replay.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { plan, prepare, remaining } from '../lib/cases.mjs';
import { judge, readerRule } from '../lib/judge.mjs';
import { pass } from '../lib/pass.mjs';
import { Plain, Relais, APPROVE, REFRESH } from '../lib/sides.mjs';
import { applySolution, walk } from './project.mjs';

const bin = resolve(process.env.RELAIS_TEST_CLI || 'target/debug/claude-relais');
const model = 'claude-opus-5-5';

for (const scenario of ['project', 'multi']) {
  test('Replay all eleven deliveries with a restart in ' + scenario, async (t) => {
    const temp = fs.mkdtempSync(join(tmpdir(), 'bench-replay-'));
    t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    const root = join(temp, 'relais');
    const plainRoot = join(temp, 'plain');
    prepare(root, scenario);
    prepare(plainRoot, scenario);
    const list = plan(scenario)[0][1];
    const file = join(temp, 'saved.json');
    const options = { scenario, bin, model, effort: 'high', sockets: temp };
    const tools = {
      save: (state) => fs.writeFileSync(file, JSON.stringify(state)),
      scratch: () => fs.mkdtempSync(join(temp, 'delivery-')),
    };
    let state = { steps: [] };
    for (const end of [5, list.length]) {
      const plain = new Plain({ ...options, root: plainRoot });
      const side = new Relais({ ...options, root });
      // Run only manual tickets in isolated repositories. A launch would fail.
      Object.assign(side.env, { RELAIS_CLAUDE: '/bin/false', CLAUDE_CONFIG_DIR: join(temp, 'config') });
      delete side.env.NODE_TEST_CONTEXT;
      side.terminal.transcript = () => (state.steps.length ? 'test' : undefined);
      side.terminal.start = (command, flag) =>
        assert.deepEqual([command, flag], [bin, state.steps.length ? '-c' : '--fresh']);
      side.terminal.idle = async () => {};
      side.usage = async () => ({ total: { usd: 0 } });
      side.start();
      side.mark();
      let ticket;
      side.terminal.say = async (text) => {
        if (text === APPROVE) {
          side.cli('approve', ticket.id, '--commit', ticket.evidence.sha);
          side.cli('land', ticket.id);
          await plain.accept();
          return;
        }
        const step = list[state.steps.length];
        assert.equal(text, step.request);
        assert.equal(side.target, step.target);
        plain.select(step);
        const solution = join(step.root, 'solution');
        const started = side.cli(
          'quick',
          step.id,
          '--manual',
          '--route',
          'here',
          '--criteria',
          text,
          '--project',
          step.target,
          '--scope',
          'src,docs,config,dist,test,stock.md,build.mjs,package.json',
        );
        assert.equal(started.state, 'working');
        applySolution(solution, plain.checkout);
        applySolution(solution, started.worktree);
        ticket = side.cli('finish', started.id, 'Apply the reference solution for ' + step.id);
        if (ticket.state === 'review') {
          ticket = side.cli(
            'review',
            ticket.id,
            '--manual',
            '--commit',
            ticket.evidence.sha,
            '--summary',
            'Reference solution fixture',
          );
        }
        assert.equal(ticket.state, 'approval', step.id);
        const dir = join(side.home, 'profiles', 'local', 'topics', 'test');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          join(dir, 'test.decision.json'),
          JSON.stringify({
            id: ticket.id,
            rev: ticket.rev,
            sha: ticket.evidence.sha,
            kind: 'delivery',
            delivery: 'integration',
            localCommit: true,
            at: Date.now(),
          }),
        );
      };
      const todo = remaining(scenario, list.slice(0, end), state);
      await pass(side, todo, state, {
        ...tools,
        judge: async (dir, id) => {
          const step = list[state.steps.length];
          assert.equal(id, step.id);
          const copy = fs.mkdtempSync(join(temp, 'control-'));
          await plain.delivered(copy);
          const files = walk(dir).sort();
          assert.deepEqual(files, walk(copy).sort(), id);
          for (const name of files)
            assert.deepEqual(
              fs.readFileSync(join(dir, name)),
              fs.readFileSync(join(copy, name)),
              id + ' ' + name,
            );
          // Both sides delivered identical bytes. Check them once, with a stub
          // answer only for the rule which would normally need an outside reader.
          const result = await judge(dir, id, {
            scenario,
            reader: readerRule(step) ? 'yes' : undefined,
          });
          assert.equal(result.verdict, 'pass', id + ' ' + result.correction);
          t.diagnostic(scenario + ' · ' + id + ' · ' + result.met + ' criteria');
          return result;
        },
      });
      state = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(state.steps.length, end);
      assert.equal(side.all().filter((ticket) => ticket.state === 'delivered').length, end);
    }
    assert.deepEqual(
      state.steps.map((s) => s.id),
      list.map((s) => s.id),
    );
    assert.ok(state.steps.every((s) => s.passed && s.corrections === 0 && s.messages.length === 2));
  });
}

// Work given out side by side comes back in several deliveries, all made from the same project. The
// first one integrated leaves the others behind it.
test('Deliveries made side by side are all integrated, each brought up to date first', async (t) => {
  const temp = fs.mkdtempSync(join(tmpdir(), 'bench-replay-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const root = join(temp, 'relais');
  prepare(root, 'orchestration');
  const options = { scenario: 'orchestration', bin, model: 'native', effort: 'native', window: 100000 };
  const side = new Relais({ ...options, root, sockets: temp, poll: 50 });
  Object.assign(side.env, { RELAIS_CLAUDE: '/bin/false', CLAUDE_CONFIG_DIR: join(temp, 'config') });
  delete side.env.NODE_TEST_CONTEXT;
  side.terminal.transcript = () => undefined;
  side.terminal.start = (...args) => assert.deepEqual(args, [bin, '--fresh']);
  side.terminal.idle = async () => ({ text: 'Both are ready.', at: 1 });
  side.start();
  side.mark();
  side.select({ target: 'toolshed' });
  const make = (name) => {
    const about = ['--criteria', name, '--project', 'toolshed', '--scope', 'notes'];
    const started = side.cli('quick', name, '--manual', '--route', 'here', ...about);
    fs.mkdirSync(join(started.worktree, 'notes'), { recursive: true });
    fs.writeFileSync(join(started.worktree, 'notes', name + '.txt'), name);
    const done = side.cli('finish', started.id, name);
    assert.equal(done.state, 'approval', name);
    return done.id;
  };
  const said = [];
  let shown;
  const show = (id) => {
    const { ticket } = side.cli('show', id);
    shown = ticket;
    const dir = join(side.home, 'profiles', 'local', 'topics', 'test');
    fs.mkdirSync(dir, { recursive: true });
    const decision = { id, rev: ticket.rev, sha: ticket.evidence.sha, at: Date.now() };
    const what = { kind: 'delivery', delivery: 'integration', localCommit: true };
    fs.writeFileSync(join(dir, 'test.decision.json'), JSON.stringify({ ...decision, ...what }));
  };
  side.terminal.say = async (text) => {
    said.push(text);
    side.terminal.sent = Date.now() - 1;
    if (said.length === 1) return void [make('one'), make('two')];
    const named = /R-\w+/.exec(text)?.[0];
    if (named) return show(named);
    if (text === 'yes') return side.cli('recheck', shown.id) && show(shown.id);
    if (text !== APPROVE) return assert.equal(text, REFRESH);
    // The conversation refuses here what the command line would refuse a moment later.
    if (side.behind(shown)) return;
    side.cli('approve', shown.id, '--commit', shown.evidence.sha);
    side.cli('land', shown.id);
  };
  await side.say('Write both notes.');
  assert.equal((await side.settle()).kind, 'done');
  const copy = join(temp, 'copy');
  await side.delivered(copy);
  for (const name of ['one', 'two'])
    assert.equal(fs.readFileSync(join(copy, 'notes', name + '.txt'), 'utf8'), name);
  assert.equal(await side.accept(), 7);
  assert.deepEqual(
    said.slice(1).map((text) => text.replace(/R-\w+/, 'ID')),
    [
      'Show me the delivery of ID.',
      APPROVE,
      'Show me the delivery of ID.',
      APPROVE,
      REFRESH,
      'yes',
      APPROVE,
    ],
  );
});
