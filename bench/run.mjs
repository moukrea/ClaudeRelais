// Leads one side through one case. See README.md.
//
//   node bench/run.mjs --side plain|relais --case chain|scoped --out <folder>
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
import { judge, readerRule } from './lib/judge.mjs';
import { Incident, pass } from './lib/pass.mjs';
import { Plain, Relais } from './lib/sides.mjs';
import { Terminal, cleanEnv } from './lib/terminal.mjs';
import { SEED, copyProject, listSteps } from './subject/project.mjs';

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
  !['chain', 'scoped'].includes(values.case) ||
  !values.out ||
  (values.real && !(budget > 0))
) {
  console.error(
    'Usage: node bench/run.mjs --side plain|relais --case chain|scoped --out <folder> [--only <step>]… ' +
      '[--bin …] [--model …] [--effort …] --budget <usd> --real',
  );
  process.exit(2);
}
const steps = listSteps(values.case)
  .filter((s) => !values.only.length || values.only.includes(s.id))
  .map((s) => ({ id: s.id, request: fs.readFileSync(path.join(s.root, 'request.md'), 'utf8').trim() }));
const missing = values.only.find((id) => !steps.some((s) => s.id === id));
if (missing) throw new Error(`no such step: ${missing}`);
const out = path.resolve(values.out);

if (!values.real) {
  console.log(`${values.side} · ${values.case} · ${values.model} at ${values.effort} · in ${out}`);
  for (const s of steps) console.log(`  ${s.id} (${s.request.split(/\s+/).length} words)`);
  console.log('Nothing was started. Add --budget <usd> --real to run billed sessions.');
  process.exit(0);
}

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

// The chain shares one project and one conversation; each scoped ticket has its own.
const groups =
  values.case === 'chain' ? [['chain', steps]] : steps.map((s) => [path.basename(s.id), [s]]);
let left = budget;
for (const [name, list] of groups) {
  const root = path.join(out, name);
  const file = path.join(root, 'pass.json');
  const project = path.join(root, 'project');
  if (!fs.existsSync(file)) {
    copyProject(SEED, project);
    const git = (...args) => execFileSync('git', args, { cwd: project });
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Toolshed');
    git('config', 'user.email', 'toolshed@example.invalid');
    git('add', '-A');
    git('-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Toolshed');
    fs.writeFileSync(
      file,
      JSON.stringify({ setup, session: randomUUID(), begun: Date.now(), incidents: [], steps: [] }),
    );
  }
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  const save = () => fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n');
  if (JSON.stringify(state.setup) !== JSON.stringify(setup))
    throw new Error(
      `${root} was started with another setup: use a new folder\n${JSON.stringify(state.setup)}`,
    );

  // tmux refuses a long socket path: it lives in the temporary folder, not in the pass.
  const tag = createHash('sha256').update(root).digest('hex').slice(0, 10);
  const sockets = path.join(os.tmpdir(), `bench-${tag}`);
  fs.mkdirSync(sockets, { recursive: true, mode: 0o700 });
  const options = {
    root,
    sockets,
    bin,
    model: values.model,
    effort: values.effort,
    session: state.session,
    since: state.begun ?? state.steps[0]?.from ?? state.incidents[0]?.since ?? Date.now(),
  };
  const side = values.side === 'plain' ? new Plain(options) : new Relais(options);

  // A fresh session that is given the delivered project and the rule, and nothing else.
  const read = async (dir, rule, label) => {
    const cwd = path.join(root, `reader-${label}`);
    fs.mkdirSync(cwd, { recursive: true });
    fs.cpSync(dir, path.join(cwd, 'project'), { recursive: true });
    fs.copyFileSync(rule.file, path.join(cwd, 'question.md'));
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
      'Read question.md and answer it about the project in the folder project. Change nothing there. ' +
        'Write your answer to answer.md: YES or NO alone on the first line, then one line per point.',
    );
    await reader.idle();
    await reader.close();
    const answer = fs.readFileSync(path.join(cwd, 'answer.md'), 'utf8').trim().split('\n')[0];
    if (!/^\W*(YES|NO)\W*$/.test(answer))
      throw new Incident(`${cwd}/answer.md does not start with YES or NO`);
    return /YES/.test(answer) ? 'yes' : 'no';
  };
  const tools = {
    budget: left,
    save,
    scratch: (id, round) => fs.mkdtempSync(path.join(sockets, `${path.basename(id)}-${round}-`)),
    judge: async (dir, id) => {
      const first = await judge(dir, id);
      const rule = readerRule(listSteps(values.case).find((s) => s.id === id));
      if (!rule) return first;
      return judge(dir, id, { reader: await read(dir, rule, `${path.basename(id)}-${Date.now()}`) });
    },
  };
  const begun = Date.now();
  side.start();
  side.mark();
  try {
    await pass(side, list, state, tools);
  } catch (error) {
    if (!(error instanceof Incident)) throw error;
    state.incidents.push({ at: Date.now(), since: begun, what: error.message });
    save();
    console.error(`Stopped: ${error.message}\n\nOnce it is settled, run the same command again.`);
    process.exit(1);
  }
  state.account = await side.close(options.since);
  save();
  left -= state.steps.reduce((sum, s) => sum + s.usage.total.usd, 0);
  console.log(`${name}: ${state.steps.length} step(s) done · ${file}`);
}
