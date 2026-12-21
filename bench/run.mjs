// Leads one side through one case. See README.md.
//
//   node bench/run.mjs --side plain|relais --case chain|scoped|project|multi --out <folder>
//        [--only <step>]… [--bin claude-relais] [--model claude-opus-5-5] [--effort high]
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
import { parseArgs } from 'node:util';
import { cases, plan, prepare, remaining } from './lib/cases.mjs';
import { judge, readerRule } from './lib/judge.mjs';
import { checkCounts, Incident, pass } from './lib/pass.mjs';
import { priceOf } from './lib/prices.mjs';
import { Plain, Relais, expenses, since } from './lib/sides.mjs';
import { Terminal, cleanEnv } from './lib/terminal.mjs';

const { values } = parseArgs({
  options: {
    side: { type: 'string' },
    case: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string', multiple: true, default: [] },
    bin: { type: 'string', default: 'claude-relais' },
    model: { type: 'string', default: 'claude-opus-5-5' },
    effort: { type: 'string', default: 'high' },
    budget: { type: 'string' },
    real: { type: 'boolean', default: false },
  },
});
const budget = Number(values.budget);
if (
  !['plain', 'relais'].includes(values.side) ||
  !cases.includes(values.case) ||
  !values.out ||
  (values.real && !(Number.isFinite(budget) && budget > 0))
) {
  console.error(
    'Usage: node bench/run.mjs --side plain|relais --case ' +
      cases.join('|') +
      ' --out <folder> [--only <step>]… ' +
      '[--bin …] [--model …] [--effort …] --budget <usd> --real',
  );
  process.exit(2);
}
const groups = plan(values.case, values.only);
const out = path.resolve(values.out);

if (!values.real) {
  console.log(`${values.side} · ${values.case} · ${values.model} at ${values.effort} · in ${out}`);
  for (const [, list] of groups)
    for (const s of list)
      console.log(`  ${s.id} → ${s.target} (${s.request.split(/\s+/).length} words)`);
  console.log('Nothing was started. Add --budget <usd> --real to run billed sessions.');
  process.exit(0);
}

priceOf(values.model);
const version = (bin) => execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim();
const which = (bin) => fs.realpathSync(execFileSync('which', [bin], { encoding: 'utf8' }).trim());
const bin = values.side === 'relais' ? which(values.bin) : undefined;
const setup = {
  side: values.side,
  case: values.case,
  model: values.model,
  effort: values.effort,
  claude: version('claude'),
  // A pass is valid for one binary only.
  ...(bin && { relais: createHash('sha256').update(fs.readFileSync(bin)).digest('hex') }),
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
  const state = fresh
    ? { setup, session: randomUUID(), incidents: [], steps: [] }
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
    model: values.model,
    effort: values.effort,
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
    reader.start(
      'claude',
      '--model',
      values.model,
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
    judge: async (dir, id) => {
      const rule = readerRule(todo.find((s) => s.id === id));
      const reader = rule ? await read(dir, rule, `${path.basename(id)}-${Date.now()}`) : undefined;
      return judge(dir, id, { reader, scenario: values.case });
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
