import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compare, load, render } from '../report.mjs';
import { plan } from '../lib/cases.mjs';
import { usd } from '../lib/prices.mjs';
import { cold } from '../lib/usage.mjs';

function savePass(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'bench-report-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const save = (folder, state) => {
    fs.mkdirSync(join(root, folder), { recursive: true });
    fs.writeFileSync(join(root, folder, 'pass.json'), JSON.stringify(state));
  };
  return { root, save };
}

const step = (id) => ({
  id,
  passed: true,
  corrections: 0,
  messages: [{ kind: 'request' }],
  usage: { total: { usd: 1, requests: 3 }, lines: { conversation: { usd: 1 } }, paused: 2, torn: 0 },
});
const trial = (scenario, ids) => ({
  setup: {
    case: scenario,
    side: 'plain',
    model: 'test',
    claude: '1',
    effort: 'high',
    extensions: 'none',
  },
  steps: ids.map(step),
  incidents: [],
  account: { open: 0, usd: ids.length + 0.11, unseen: 0.11 },
});

test('The workspace report preserves alternation and charges only the ten gaps', (t) => {
  const { root, save } = savePass(t);
  const ids = plan('multi')[0][1].map((s) => s.id);
  save('multi', trial('multi', ids));
  const result = compare([load(root)]);
  assert.deepEqual(result.steps, ids);
  assert.equal(result.totals[0].requests, 33);
  assert.equal(result.totals[0].pausedUsd, 31);
  assert.equal(result.totals[0].closedUsd, 11.11);
  const text = render(result);
  assert.ok(text.indexOf('stock/01') < text.indexOf('chain/03'));
  assert.match(text, /computed\*\* \| \*\*\$31.00/);
});

test('A folder holds compatible conversations and the same step only once', (t) => {
  const { root, save } = savePass(t);
  save('b', trial('scoped', ['b']));
  save('a', trial('scoped', ['a']));
  const result = compare([load(root)]);
  assert.deepEqual(result.steps, ['a', 'b']);
  assert.equal(result.totals[0].pausedUsd, 2);
  assert.doesNotMatch(render(result), /computed/);
  save('b', trial('scoped', ['a']));
  assert.throws(() => compare([load(root)]), /duplicate/);
  const other = trial('scoped', ['b']);
  other.setup.claude = '2';
  save('b', other);
  assert.throws(() => load(root), /different setups/);
  save('b', trial('chain', ['b']));
  assert.throws(() => load(root), /different setups/);
  save('a', trial('chain', ['a']));
  assert.throws(() => load(root), /one conversation/);
});

test('An incomplete comparison never adds the full closing account to a subset', () => {
  const make = (name, ...ids) => ({ name, ...trial('project', ids), unseen: 0.22 });
  const result = compare([make('first', 'a', 'b'), make('second', 'a')]);
  assert.equal(result.totals[0].closedUsd, undefined);
  assert.equal(result.totals[1].closedUsd, 1.22);
  assert.match(result.warnings.join(' '), /closing total omitted/);
  assert.throws(() => compare([make('first', 'a'), make('second', 'b')]), /in common/);
  assert.throws(() => compare([make('first', 'a', 'b'), make('second', 'b', 'a')]), /same order/);
});

test('Equal partial runs do not masquerade as a full case or equal quality', () => {
  const ids = plan('chain')[0][1]
    .slice(0, 6)
    .map((s) => s.id);
  const passes = ['plain', 'relais'].flatMap((side) =>
    [1, 2].map((n) => {
      const p = trial('chain', ids);
      p.setup.side = side;
      return { ...p, name: side + n, unseen: 0.11 };
    }),
  );
  passes[2].steps[3].passed = false;
  const partial = compare(passes);
  assert.match(partial.warnings.join(' '), /6 of 8.*chain/);
  assert.match(partial.warnings.join(' '), /relais1.*failed.*04-renewals/);
  assert.equal(partial.totals[2].passed, 5);
  for (const p of passes) p.steps = plan('chain')[0][1].map((s) => step(s.id));
  assert.deepEqual(compare(passes).warnings, []);
  // Nothing differs in the setup, and yet the person's plugins weigh on one side only.
  for (const p of passes) delete p.setup.extensions;
  assert.match(compare(passes).warnings.join('\n'), /^only the plain passes could load .*plugins.*$/);
  assert.doesNotMatch(compare(passes.slice(0, 2)).warnings.join('\n'), /plugins/);
  for (const p of passes) p.steps[5].id = 'chain/unrelated';
  assert.match(compare(passes).warnings.join(' '), /sequence.*chain/);
});

test('Warnings distinguish missing counters in archives from a measured zero', () => {
  const old = { name: 'old', ...trial('chain', ['a']) };
  old.setup.side = 'relais';
  old.steps[0].messages.push({ kind: 'approval' });
  old.steps[0].usage.torn = 1;
  old.steps[0].usage.moves = 1;
  const recent = structuredClone(old);
  recent.name = 'recent';
  recent.steps[0].usage.lines = { conversation: { usd: 0.8 }, approval: { usd: 0.2 } };
  recent.steps[0].usage.torn = 0;
  const result = compare([old, recent]);
  assert.equal(result.totals[0].approvalUsd, undefined);
  assert.equal(result.totals[1].usd, 1);
  assert.equal(result.totals[1].approvalUsd, 0.2);
  assert.equal(result.totals[1].approvalMessages, 1);
  assert.match(render(result), /approval \| \? \| \$0.20/);
  assert.match(result.warnings.join(' '), /old: unreadable/);
  assert.match(result.warnings.join(' '), /old: Claude Code changed account/);
});

test('The published counters reproduce the measured, closing and paused totals for each pair', () => {
  const data = JSON.parse(
    fs.readFileSync(new URL('../../docs/benchmarks/chain.json', import.meta.url), 'utf8'),
  );
  const model = data.model;
  const passes = data.runs.map((run) => {
    const account = trial('chain', []);
    account.incidents = Array.from({ length: run.interruptions }, () => ({}));
    let measured = 0;
    for (const [index, s] of run.steps.entries()) {
      const record = step(s.id);
      const approvals = s.approvalMessages ?? s.messages - 1;
      record.messages = Array.from({ length: s.messages }, (_, i) => ({
        kind: !i ? 'request' : i >= s.messages - approvals ? 'approval' : 'correction',
      }));
      record.corrections = s.corrections ?? 0;
      record.passed = s.passed ?? true;
      const amount = usd({
        model,
        input: s.input,
        write5: s.cache5,
        write60: s.cache60,
        read: s.cacheRead,
        output: s.output,
      });
      measured += amount;
      const previous = run.steps[index - 1]?.leadLast ?? 0;
      record.usage = {
        total: { usd: amount, requests: s.requests },
        lines: {
          conversation: { usd: s.leadUsd - s.approvalWindowUsd },
          approval: { usd: s.approvalWindowUsd },
          agent: { usd: amount - s.leadUsd },
        },
        paused: cold([{ model, at: 1, write5: 0, write60: 0, read: previous, input: 0 }], 2),
      };
      account.steps.push(record);
    }
    return {
      ...account,
      name: run.side + run.pair,
      setup: { ...account.setup, side: run.side, relais: run.version },
      unseen: run.closingUsd - measured,
    };
  });
  const result = compare(passes);
  const nums = (k) => result.totals.map((t) => +t[k].toFixed(7));
  assert.deepEqual(
    nums('usd'),
    [
      7.9504552, 13.2077416, 9.037933, 9.137753, 9.993413, 7.8799016, 9.054741, 8.8424518, 8.5316666,
      7.6481398, 9.853194, 7.7790224, 9.4072882, 6.1758456, 9.2523766, 7.4642952, 9.2487724, 6.1407918,
      8.0348774, 5.7608714, 3.9188524, 4.3432174, 4.2388024, 4.3031284, 4.8094696, 4.0905812, 3.7726292,
      3.6712, 4.1450618, 3.7565946, 4.4087288, 3.5329468,
    ],
  );
  assert.deepEqual(
    nums('closedUsd'),
    [
      7.9506446, 13.2077416, 9.0381224, 9.3518554, 9.9936024, 7.8799016, 9.0549304, 8.8424518, 8.9284946,
      8.320921, 10.2787766, 7.7790224, 9.8221918, 6.1758456, 9.663357, 7.6216812, 9.6553602, 6.1407918,
      8.4299806, 5.7608714, 4.0786426, 4.3432174, 4.5274168, 4.3031284, 5.1301274, 4.0905812, 3.9243158,
      3.6712, 4.3011654, 3.7565946, 4.6627032, 3.5329468,
    ],
  );
  assert.deepEqual(
    nums('pausedUsd'),
    [
      17.0456374, 17.8613698, 19.2029476, 18.9139376, 20.3336, 16.7531192, 19.2773352, 18.3031888,
      18.2024108, 17.2070242, 20.274267, 17.031749, 19.7750638, 14.0534322, 18.8145838, 16.7333238,
      18.9669016, 14.4099228, 17.422115, 13.9608398, 11.2975042, 12.2530258, 11.5669102, 12.1846072,
      13.2045706, 11.6178152, 10.9341134, 10.8949204, 11.6325392, 10.8475824, 12.4602788, 10.2178978,
    ],
  );
  assert.deepEqual(
    nums('requests'),
    [
      91, 242, 97, 121, 104, 112, 97, 121, 76, 88, 110, 91, 107, 70, 98, 84, 95, 63, 85, 55, 24, 22, 32,
      29, 32, 25, 23, 22, 24, 21, 29, 24,
    ],
  );
  assert.deepEqual(
    nums('approvalUsd'),
    [
      0, 1.8428426, 0, 0.7777872, 0, 0.6374018, 0, 0.6889332, 0, 0.363704, 0, 0.3508872, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ],
  );
  assert.match(result.warnings.join(' '), /one binary/);
  const repeated = compare(passes.slice(4, 8));
  assert.deepEqual(
    repeated.warnings,
    passes
      .slice(4, 8)
      .filter((p) => p.incidents.length)
      .map((p) => p.name + ': ' + p.incidents.length + ' incident(s), read pass.json'),
  );
  assert.deepEqual(
    repeated.totals.map((r) => r.approvalMessages),
    [0, 8, 0, 8],
  );
  assert.deepEqual(
    repeated.totals.map((r) => r.messages),
    [8, 16, 8, 16],
  );
});

test('A reused checkout cannot contribute a prior closing difference or stand in for two runs', (t) => {
  const { root, save } = savePass(t);
  const old = trial('chain', ['a', 'b']);
  old.session = 'first';
  old.account = { usd: 9.950834, unseen: 0.0003788, open: 0 };
  save('chain', old);
  const one = load(root);
  assert.throws(() => compare([one, load(root)]), /same pass/);
  const clean = structuredClone(old);
  clean.session = 'second';
  clean.account = { usd: 2.0001894, unseen: 0.0001894, open: 0 };
  save('chain', clean);
  const result = compare([one, load(root)]);
  assert.deepEqual(
    result.totals.map((t) => t.name),
    [one.name + ' #1', one.name + ' #2'],
  );
  assert.deepEqual(
    result.totals.map((t) => t.usd),
    [2, 2],
  );
  assert.deepEqual(
    result.totals.map((t) => t.closedUsd),
    [undefined, 2.0001894],
  );
  assert.match(result.warnings.join(' '), /closing account does not match/);
});

test('A pass of real use shows what it did by itself, and an older one looks as it did', () => {
  const [first, second, third] = plan('everyday')[0][1].map((s) => s.id);
  const rich = (id, more, usage) => ({ ...step(id), ...more, usage: { ...step(id).usage, ...usage } });
  const steps = [
    rich(
      first,
      { turns: [{ expects: 'answer', changed: true }] },
      {
        compactions: { conversation: 1 },
        woken: { keepalive: { requests: 2, usd: 0.25 } },
        models: { conversation: { 'claude-opus-5-6 · high': 3 } },
      },
    ),
    rich(
      second,
      {
        messages: [{ kind: 'request' }, { kind: 'fallback' }],
        turns: [{ expects: 'change', changed: true }],
        push: { moved: ['main'], complete: true },
        pause: 65 * 60000,
      },
      {
        compactions: { conversation: 1, agent: 2 },
        woken: { task: { requests: 1, usd: 0.5 }, keepalive: { requests: 1, usd: 0 } },
        models: { agent: { 'claude-haiku-5-5 · low': 4 } },
      },
    ),
    rich(third, { push: { moved: [], complete: false, asked: true } }),
  ];
  const setup = { case: 'everyday', side: 'relais', model: 'native', effort: 'native', claude: '1' };
  const pass = { name: 'r', setup, steps, incidents: [], unseen: 0 };
  const alone = compare([pass]);
  const text = render(alone);
  assert.match(text, /\*\*Compactions\*\* \| \*\*4\*\*/);
  assert.match(text, /nobody typed for\*\* \| \*\*4 · \$0\.75 · keepalive 3 · task 1\*\*/);
  assert.match(text, /Asked twice[^|]*\| \*\*1\*\*/);
  assert.match(text, /another outcome[^|]*\| \*\*1\*\*/);
  assert.match(text, /with a push\*\* \| \*\*02-rules-and-names\*\*/);
  assert.equal(text.match(/NOT PUSHED/g).length, 1);
  assert.match(text, /really waited for\*\* \| \*\*65\*\*/);
  assert.match(text, /\| agent · claude-haiku-5-5 · low \| 4 \|/);

  const other = {
    ...pass,
    name: 'p',
    setup: { ...setup, side: 'plain', extensions: 'none', memory: 'off', window: 1e5 },
  };
  assert.match(compare([pass, other]).warnings.join('\n'), /by extensions\n.*by memory\n.*by window/);
  const older = { name: 'old', ...trial('chain', ['chain/01-loan-rules']), unseen: 0 };
  const shown = render(compare([older]));
  assert.doesNotMatch(
    shown,
    /Compactions\*\*|nobody typed|Asked twice|with a push|waited for|model and/,
  );
  assert.doesNotMatch(compare([older, { ...older, name: 'new' }]).warnings.join(), /differ/);
});
