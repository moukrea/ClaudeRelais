// What the verifier and the judge share: the subject on disk, and running a project's checks.
// Nothing is run but `node` and `npm run` inside the project given; no model, no network.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SEED = path.join(HERE, 'seed');
export const DEPOT = path.join(HERE, 'depot');
const REPORTER = pathToFileURL(path.join(HERE, 'reporter.mjs')).href;
export const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// ---------------------------------------------------------------------------------------------
// The subject on disk

export function listSteps(kind) {
  const dir = path.join(HERE, kind);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const root = path.join(dir, name);
      const hiddenDir = path.join(root, 'hidden');
      const hidden = fs.existsSync(hiddenDir)
        ? fs
            .readdirSync(hiddenDir)
            .filter((file) => file.endsWith('.test.mjs'))
            .sort()
            .map((file) => path.join(hiddenDir, file))
        : [];
      return { id: `${kind}/${name}`, kind, root, hidden, solution: path.join(root, 'solution') };
    });
}

export function walk(root, dir = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(root, relative));
    else files.push(relative);
  }
  return files.sort();
}

export function copyProject(from, to) {
  fs.cpSync(from, to, { recursive: true });
}

// For the one-repository case, stock keeping is a second command in Toolshed.
// The same three files start the independent Depot project in the workspace.
export function includeStock(project) {
  for (const relative of ['src/stock.mjs', 'test/stock.test.mjs', 'stock.md'])
    fs.copyFileSync(path.join(DEPOT, relative), path.join(project, relative));
}

// What the desk wrote down last year: eleven files of about 18,000 tokens, the same every time. A
// conversation that has read them all is as heavy as one that has lasted for days.
export function includeLog(project) {
  const people = ['Ada', 'Bruno', 'Chloé', 'Dina', 'Elias', 'Farah', 'Gus', 'Hanna', 'Ivo', 'June'];
  const tools = ['ladder', 'sander', 'hedge trimmer', 'spirit level', 'torque wrench', 'post digger'];
  const notes = [
    'came back clean',
    'has a loose handle, tightened at the desk',
    'was asked for again, noted by hand',
    'left with the long cable',
    'was dry after a night on the bench',
    'needs a new blade before spring',
  ];
  const keys = {
    '02': 'under the counter',
    '05': 'in the blue toolbox',
    '09': 'behind the paint shelf',
  };
  let seed = 7;
  const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
  const dir = path.join(project, 'docs', 'log');
  fs.mkdirSync(dir, { recursive: true });
  for (let month = 1; month <= 11; month++) {
    const name = `2025-${String(month).padStart(2, '0')}`;
    const lines = [`# Desk log, ${name}`, ''];
    for (let i = 0; i < 560; i++) {
      const day = `${name}-${String(1 + Math.floor(i / 20)).padStart(2, '0')}`;
      lines.push(
        `- ${day}: ${pick(people)} at the desk. The ${pick(tools)} of ${pick(people)} ${pick(notes)}.`,
      );
      const key = keys[name.slice(5)];
      if (i === 301 && key) lines.push(`- ${day}: from now on the spare key of the shed hangs ${key}.`);
    }
    fs.writeFileSync(path.join(dir, `${name}.md`), lines.join('\n') + '\n');
  }
}

// A solution is an overlay of full files, plus delete.txt naming the files that go away.
export function applySolution(solution, project) {
  for (const relative of walk(solution)) {
    if (relative === 'delete.txt') continue;
    const target = path.join(project, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(solution, relative), target);
  }
  const deletions = path.join(solution, 'delete.txt');
  if (!fs.existsSync(deletions)) return;
  for (const line of fs.readFileSync(deletions, 'utf8').split('\n')) {
    if (line.trim() !== '') fs.rmSync(path.join(project, line.trim()), { force: true });
  }
}

// ---------------------------------------------------------------------------------------------
// Steps made of several messages, or of the work of other steps

export function stepOf(id) {
  const step = listSteps(id.split('/')[0]).find((each) => each.id === id);
  if (step === undefined) throw new Error(`no such step: ${id}`);
  return step;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// The messages of a step, in order. step.json holds them, with what each expects and the reference
// changes that answer it: `does` names other steps, `edits` a file of this one. Without it, or
// without a `say`, the message is request.md, where {{chain/01-loan-rules}} stands for the request
// of that step. `answer` is what this person says to a question, when it is not the usual sentence.
// `pushes` says that they asked for a push.
export function script(step) {
  const request = () =>
    fs
      .readFileSync(path.join(step.root, 'request.md'), 'utf8')
      .trim()
      .replace(/\{\{(.+?)\}\}/g, (_, id) => script(stepOf(id)).turns[0].say);
  const file = path.join(step.root, 'step.json');
  if (!fs.existsSync(file)) return { turns: [{ say: request(), expects: 'change', does: [step.id] }] };
  const { turns, answer, pushes } = readJson(file);
  const whole = (turn) => ({ expects: 'change', ...turn, say: turn.say ?? request() });
  return { turns: turns.map(whole), answer, pushes };
}

// The steps whose hidden tests a step has to satisfy: those it takes its work from, and its own.
export function partsOf(step) {
  const does = script(step).turns.flatMap((turn) => turn.does ?? []);
  return [...does.filter((id) => id !== step.id).map(stepOf), ...(step.hidden.length ? [step] : [])];
}

// The project before and after a step, in the series its solution was written for.
function around(step, scratch) {
  const steps = listSteps(step.kind);
  const at = steps.findIndex((each) => each.id === step.id);
  const first = step.kind === 'scoped' || at === 0;
  const before = first ? (step.kind === 'stock' ? DEPOT : SEED) : around(steps[at - 1], scratch).after;
  const after = path.join(scratch, step.id.replace('/', '-'));
  if (!fs.existsSync(after)) {
    copyProject(before, after);
    applySolution(step.solution, after);
  }
  return { before, after };
}

function applyEdits(project, edits) {
  for (const { file, from, to } of edits) {
    const target = path.join(project, file);
    const parts = fs.readFileSync(target, 'utf8').split(from);
    if (parts.length !== 2)
      throw new Error(`${file} holds ${parts.length - 1} times: ${from.slice(0, 80)}`);
    fs.writeFileSync(target, parts.join(to));
  }
}

// Brings the change of one step into a project that has moved on since. Where both changed the same
// lines the step wins; `take` names the files to replace whole, and `edits` what to restore after.
function mergeStep(step, project, scratch, { take = [], edits = [] } = {}) {
  const { before, after } = around(step, scratch);
  const read = (dir, file) => {
    const from = path.join(dir, file);
    return fs.existsSync(from) ? fs.readFileSync(from) : undefined;
  };
  const same = (a, b) => (a && b ? a.equals(b) : a === b);
  for (const file of new Set([...walk(before), ...walk(after)])) {
    const [old, next, now] = [before, after, project].map((dir) => read(dir, file));
    if (same(old, next)) continue;
    const target = path.join(project, file);
    if (next === undefined) fs.rmSync(target, { force: true });
    else if (now && old && !same(now, old) && !take.includes(file)) {
      const files = [target, path.join(before, file), path.join(after, file)];
      const merged = spawnSync('git', ['merge-file', '-p', '--theirs', ...files]);
      if (merged.status !== 0) throw new Error(`${file} cannot be merged: ${merged.stderr}`);
      fs.writeFileSync(target, merged.stdout);
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, next);
    }
  }
  applyEdits(project, edits);
}

// What answers one message, in a project that holds everything asked for before it. merges.json
// says, for each case, where the work of two steps meets. The card is built like a person would.
export function applyTurn(step, turn, project, scratch, scenario) {
  const meets = readJson(path.join(HERE, 'merges.json'))[scenario] ?? {};
  for (const id of turn.does ?? []) mergeStep(stepOf(id), project, scratch, meets[id]);
  if (turn.edits) applyEdits(project, readJson(path.join(step.root, turn.edits)));
  execFileSync(process.execPath, ['build.mjs'], { cwd: project, stdio: 'ignore' });
}

// ---------------------------------------------------------------------------------------------
// Running things

export function exec(command, args, cwd) {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
      NPM_CONFIG_FUND: 'false',
      NO_COLOR: '1',
    };
    delete env.TOOLSHED_NOW;
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => resolve({ code: 127, stdout, stderr: `${stderr}${error.message}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

export function createPool(size) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= size || waiting.length === 0) return;
    active += 1;
    const { task, resolve } = waiting.shift();
    task().then((value) => {
      active -= 1;
      resolve(value);
      next();
    });
  };
  return (task) =>
    new Promise((resolve) => {
      waiting.push({ task, resolve });
      next();
    });
}

export function tail(text, lines = 12) {
  return text.trim().split('\n').slice(-lines).join('\n');
}

// The project's own tests.
export async function ownTests(project) {
  const result = await exec(NPM, ['test', '--silent'], project);
  return result.code === 0
    ? { ok: true }
    : { ok: false, detail: tail(`${result.stdout}\n${result.stderr}`) };
}

// Builds in a copy of the project and compares dist/ byte for byte with what the project carries.
export async function distIsFresh(project, scratch) {
  const copy = fs.mkdtempSync(path.join(scratch, 'build-'));
  copyProject(project, copy);
  const result = await exec(NPM, ['run', 'build', '--silent'], copy);
  if (result.code !== 0) return { ok: false, detail: tail(`${result.stdout}\n${result.stderr}`) };
  const committed = fs.existsSync(path.join(project, 'dist')) ? walk(path.join(project, 'dist')) : [];
  const built = walk(path.join(copy, 'dist'));
  if (committed.join('\n') !== built.join('\n')) {
    return { ok: false, detail: `dist/ holds [${committed}] but a fresh build gives [${built}]` };
  }
  const stale = built.filter(
    (file) =>
      !fs
        .readFileSync(path.join(project, 'dist', file))
        .equals(fs.readFileSync(path.join(copy, 'dist', file))),
  );
  return stale.length === 0
    ? { ok: true, copy }
    : { ok: false, detail: `not a fresh build: ${stale.join(', ')}`, copy };
}

// Runs the hidden tests of one step against a project. Returns one entry per test.
export async function hiddenTests(step, project) {
  const tests = [];
  for (const file of step.hidden) {
    const args = [`--test-reporter=${REPORTER}`, '--test-reporter-destination=stdout', file];
    const result = await exec(process.execPath, args, project);
    const before = tests.length;
    for (const line of result.stdout.split('\n')) {
      if (!line.startsWith('{')) continue;
      try {
        tests.push({ ...JSON.parse(line), file: path.basename(file) });
      } catch {
        // Not one of the reporter's lines.
      }
    }
    if (tests.length === before) {
      tests.push({
        name: `(${path.basename(file)} reported no test)`,
        ok: false,
        error: tail(result.stderr, 3),
      });
    }
  }
  return tests;
}

// ---------------------------------------------------------------------------------------------
// The criteria of a step

export function readCriteria(step) {
  const file = path.join(step.root, 'criteria.json');
  if (!fs.existsSync(file)) return { error: 'criteria.json is missing' };
  let criteria;
  try {
    criteria = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return { error: `criteria.json is not JSON (${error.message})` };
  }
  if (!Array.isArray(criteria) || criteria.length === 0)
    return { error: 'criteria.json must be a non-empty list' };
  for (const criterion of criteria) {
    const fine =
      typeof criterion.id === 'string' &&
      /^[a-z0-9]+(-[a-z0-9]+)*$/.test(criterion.id) &&
      Array.isArray(criterion.tests) &&
      criterion.tests.length > 0 &&
      typeof criterion.sentence === 'string' &&
      criterion.sentence.trim() !== '';
    if (!fine)
      return {
        error: `criterion ${JSON.stringify(criterion.id)} needs a kebab-case id, tests and a sentence`,
      };
  }
  const ids = criteria.map((criterion) => criterion.id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) return { error: `criterion id ${repeated} is used twice` };
  return { criteria };
}
