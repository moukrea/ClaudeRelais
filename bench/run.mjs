// Leads one side through one case. See README.md.
//
//   node bench/run.mjs --side plain|relais --case chain|scoped|project|multi|everyday|long|orchestration|backlog|heavy
//        --out <folder> [--only <step>]… [--bin claude-relais]
//        [--model <id>|native] [--effort low|medium|high|xhigh|max|native] [--config <folder>]
//        [--extensions own|none] [--approval reviewed|screen] [--window <tokens>]
//        [--pause <minutes> [--pause-at <step>]… [--pause-pending]]
//        --budget <usd> --real
//
// Without --real it prints what it would do and starts nothing. With it, real sessions run and are
// billed: --budget is then required, and no step starts once it is spent. The same command takes up
// a pass that was cut short.

import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { cases, plan, prepare, published, remaining } from './lib/cases.mjs';
import { judge, readerRule, replyError } from './lib/judge.mjs';
import { checkCounts, Incident, pass } from './lib/pass.mjs';
import { priceOf } from './lib/prices.mjs';
import { Plain, Relais, expenses, since } from './lib/sides.mjs';
import { Terminal, cleanEnv, projects } from './lib/terminal.mjs';

const { values } = parseArgs({
  options: {
    side: { type: 'string' },
    case: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string', multiple: true, default: [] },
    bin: { type: 'string', default: 'claude-relais' },
    model: { type: 'string' },
    effort: { type: 'string' },
    config: { type: 'string' },
    extensions: { type: 'string' },
    approval: { type: 'string', default: 'reviewed' },
    window: { type: 'string' },
    pause: { type: 'string' },
    'pause-at': { type: 'string', multiple: true },
    'pause-pending': { type: 'boolean', default: false },
    budget: { type: 'string' },
    real: { type: 'boolean', default: false },
  },
});
const budget = Number(values.budget);
// The cases with precise requests start on the usual model and effort. The others follow the person's
// own, and put both sides on the same footing.
const old = published.includes(values.case);
const model = values.model ?? (old ? 'claude-opus-5-6' : 'native');
const effort = values.effort ?? (old ? 'high' : 'native');
const extensions = values.extensions ?? (old ? 'own' : 'none');
// Small enough for the long conversation to be summarised several times. With 100000, what Claude
// Code loads before the first message left so little room that it gave up after three summaries.
const window = Number(values.window ?? (values.case === 'long' ? 160000 : 0));
const pause = Number(values.pause ?? 0) * 60000;
const pauseAt = values['pause-at'] ?? ['chain/01-loan-rules', 'stock/01-transfers'];
const one = (list, value) => list.includes(value);
if (
  !one(['plain', 'relais'], values.side) ||
  !one(cases, values.case) ||
  !values.out ||
  !one(['low', 'medium', 'high', 'xhigh', 'max', 'native'], effort) ||
  !one(['own', 'none'], extensions) ||
  !one(['reviewed', 'screen'], values.approval) ||
  !(window === 0 || (Number.isInteger(window) && window >= 100000 && window <= 1000000)) ||
  !(Number.isFinite(pause) && pause >= 0) ||
  (values['pause-at'] && !pause) ||
  (pause && !values['pause-at'] && values.case !== 'long') ||
  (values.real && !(Number.isFinite(budget) && budget > 0))
) {
  console.error(
    'Usage: node bench/run.mjs --side plain|relais --case ' +
      cases.join('|') +
      ' --out <folder> [--only <step>]… [--bin …] [--model …|native] [--effort …|native] ' +
      '[--config <folder>] [--extensions own|none] [--approval reviewed|screen] ' +
      '[--window <100000 to 1000000>] [--pause <minutes> [--pause-at <step>]… [--pause-pending]] ' +
      '--budget <usd> --real',
  );
  process.exit(2);
}
if (values.config) process.env.CLAUDE_CONFIG_DIR = fs.realpathSync(values.config);
const groups = plan(values.case, values.only);
const out = path.resolve(values.out);
// Nobody comes back to a conversation that has not started.
const first = new Set(plan(values.case).map(([, list]) => list[0].id));
const whole = plan(values.case).flatMap(([, list]) => list.map((step) => step.id));
if (pause) {
  const wrong = pauseAt.find((id) => !whole.includes(id) || first.has(id));
  if (wrong) throw Error(`no pause before ${wrong}`);
  for (const [, list] of groups)
    for (const step of list) if (pauseAt.includes(step.id)) step.pause = pause;
}

if (!values.real) {
  const more = [
    ...(extensions === 'none' ? ['no plugins, no memory'] : []),
    ...(window ? [`window of ${window} tokens`] : []),
    ...(values.approval === 'screen' ? ['approves as asked'] : []),
  ].map((each) => ` · ${each}`);
  console.log(`${values.side} · ${values.case} · ${model} at ${effort}${more.join('')} · in ${out}`);
  for (const [, list] of groups)
    for (const s of list) {
      if (s.pause) console.log(`  · ${s.pause / 60000} minutes away`);
      const messages = s.turns?.length > 1 ? ` in ${s.turns.length} messages` : '';
      console.log(`  ${s.id} → ${s.target} (${s.request.split(/\s+/).length} words${messages})`);
    }
  console.log('Nothing was started. Add --budget <usd> --real to run billed sessions.');
  process.exit(0);
}

if (model !== 'native') priceOf(model);
const version = (bin) => execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim();
const which = (bin) => fs.realpathSync(execFileSync('which', [bin], { encoding: 'utf8' }).trim());
const bin = values.side === 'relais' ? which(values.bin) : undefined;
// What Claude Code reads for whatever is left to it.
function chosen() {
  const file = path.join(path.dirname(projects()), 'settings.json');
  const own = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return { model: own.model ?? 'default', effort: own.effortLevel ?? 'default' };
}
const setup = {
  side: values.side,
  case: values.case,
  model,
  effort,
  claude: version('claude'),
  // A pass is valid for one binary only.
  ...(bin && { relais: createHash('sha256').update(fs.readFileSync(bin)).digest('hex') }),
  // Written only when a pass departs from the published ones, which have none of these.
  ...((model === 'native' || effort === 'native') && { settings: chosen() }),
  ...(values.config && { config: 'private' }),
  ...(extensions !== 'own' && { extensions, memory: 'off' }),
  ...(values.approval !== 'reviewed' && { approval: values.approval }),
  ...(window && { window }),
  ...(pause && {
    pause: { minutes: pause / 60000, at: pauseAt, pending: values['pause-pending'] },
  }),
};

// One conversation per group. Read the entire selection before opening the first session.
let left = budget;
const planned = [];
const selected = new Map(groups);
for (const [name] of plan(values.case)) {
  const root = path.join(out, name);
  const file = path.join(root, 'pass.json');
  const fresh = !fs.existsSync(file);
  const list = selected.get(name);
  if (!list && fresh) continue;
  // The digest in the setup holds the pass to its binary. The version is there for the reader.
  const named = fresh && bin && { version: version(bin).split(' ').at(-1) };
  const state = fresh
    ? { setup, ...named, session: randomUUID(), incidents: [], steps: [] }
    : JSON.parse(fs.readFileSync(file, 'utf8'));
  if (JSON.stringify(state.setup) !== JSON.stringify(setup))
    throw new Error(
      `${root} was started with another setup: use a new folder\n${JSON.stringify(state.setup)}`,
    );
  checkCounts(state.steps);
  state.spentUsd = fresh ? 0 : expenses(root, state);
  left -= state.spentUsd;
  if (!list) continue;
  const todo = remaining(values.case, list, state);
  if (todo.length || !state.account || state.account.open)
    planned.push({ name, root, file, state, fresh, todo });
  else console.log(`${name}: already done · ${file}`);
}

for (const { name, root, file, state, fresh, todo } of planned) {
  if (todo.length && !(left > 0)) throw new Error(`Budget spent: ${todo[0].id} was not started`);
  const save = () => {
    const tmp = file + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
  };
  if (fresh) {
    prepare(root, values.case);
    state.begun = Date.now();
    save();
  }

  // tmux refuses a long socket path: it lives in the temporary folder, not in the pass.
  const tag = createHash('sha256')
    .update(root + '\n' + state.session)
    .digest('hex')
    .slice(0, 10);
  const sockets = path.join(os.tmpdir(), `bench-${tag}`);
  fs.mkdirSync(sockets, { recursive: true, mode: 0o700 });
  const options = {
    root,
    scenario: values.case,
    sockets,
    bin,
    ...{ model, effort, window, extensions, approval: values.approval },
    session: state.session,
    since: since(state),
  };
  const side = values.side === 'plain' ? new Plain(options) : new Relais(options);

  // A fresh session that is given the delivered project and the rule, and nothing else.
  const read = async (dir, rule, label) => {
    const cwd = path.join(root, `reader-${label}`);
    fs.mkdirSync(cwd, { recursive: true });
    fs.cpSync(dir, path.join(cwd, 'project'), { recursive: true });
    const reader = new Terminal({ name: `reader-${label}`, cwd, env: cleanEnv(), sockets });
    // The same reader whatever is compared, so that two passes are judged alike.
    reader.start(
      'claude',
      '--model',
      'claude-opus-5-5',
      '--effort',
      'high',
      '--dangerously-skip-permissions',
    );
    await reader.say(
      'Review the anonymous submission under project/. Leave that folder unchanged. ' +
        'Write answer.md with YES or NO alone on the first line, then one line per point.\n\n' +
        rule.question.replace(/\s+/g, ' '),
    );
    await reader.idle();
    await reader.close();
    const answer = fs.readFileSync(path.join(cwd, 'answer.md'), 'utf8').trim().split('\n')[0];
    if (!/^\W*(YES|NO)\W*$/.test(answer))
      throw new Incident(`${cwd}/answer.md does not start with YES or NO`);
    return /YES/.test(answer) ? 'yes' : 'no';
  };
  const before = state.spentUsd;
  const scratch = fs.mkdtempSync(path.join(sockets, 'deliveries-'));
  const tools = {
    budget: before + left,
    spending: () => expenses(root, state),
    save,
    scratch: (id, round) => fs.mkdtempSync(path.join(scratch, `${path.basename(id)}-${round}-`)),
    judge: async (dir, id, { reader: asked = true } = {}) => {
      const rule = asked && readerRule(todo.find((s) => s.id === id));
      const reader = rule ? await read(dir, rule, `${path.basename(id)}-${Date.now()}`) : undefined;
      return judge(dir, id, { reader, scenario: values.case });
    },
    reply: (id, text, dir) =>
      replyError(
        todo.find((s) => s.id === id),
        text,
        dir,
      ),
    pending: values['pause-pending'],
    wait: async (ms) => {
      console.log(`${ms / 60000} minutes away, until ${new Date(Date.now() + ms).toISOString()}`);
      await delay(ms);
      return ms;
    },
  };
  const begun = Date.now();
  try {
    if (todo.length) {
      delete state.account;
      save();
      side.start();
      side.mark();
      await pass(side, todo, state, tools);
    }
    state.account = await side.close(options.since);
    state.spentUsd = expenses(root, state);
    save();
  } catch (error) {
    if (!(error instanceof Incident)) throw error;
    state.incidents.push({ at: Date.now(), since: begun, what: error.message });
    state.spentUsd = expenses(root, state);
    save();
    console.error(`Stopped: ${error.message}\n\nOnce it is settled, run the same command again.`);
    process.exitCode = 1;
    break;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  left -= state.spentUsd - before;
  console.log(`${name}: ${state.steps.length} step(s) done · ${file}`);
}
