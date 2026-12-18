// Proves that the subject is sound. See README.md, "Verifying the subject".
//
//   node bench/subject/verify.mjs                      every check
//   node bench/subject/verify.mjs --step chain/03-reservations
//                                                      the checks of one step or ticket
//   node bench/subject/verify.mjs --json               a machine-readable result on stdout
//   node bench/subject/verify.mjs --jobs 2             how many checks run at the same time
//   node bench/subject/verify.mjs --keep               leave the temporary projects on disk
//   node bench/subject/verify.mjs --refresh-dist       first rewrite every committed card (seed and
//                                                      solutions) from a fresh build, then verify
//
// Everything is built in a fresh temporary directory. Nothing is run but `node` and `npm run` inside
// those temporary projects; no model, no network.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEED = path.join(HERE, 'seed');
const REPORTER = pathToFileURL(path.join(HERE, 'reporter.mjs')).href;
const FORBIDDEN = ['hidden', 'benchmark', 'solution', 'claude'];
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// ---------------------------------------------------------------------------------------------
// Arguments

function readOptions(argv) {
  const options = { steps: [], json: false, keep: false, refreshDist: false, jobs: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') options.json = true;
    else if (arg === '--keep') options.keep = true;
    else if (arg === '--refresh-dist') options.refreshDist = true;
    else if (arg === '--step') options.steps.push(String(argv[(index += 1)]).replace(/\/+$/, ''));
    else if (arg === '--jobs') options.jobs = Number(argv[(index += 1)]);
    else throw new Error(`unknown argument ${arg}`);
  }
  if (options.jobs === undefined) options.jobs = Math.max(1, Math.min(8, os.availableParallelism()));
  if (!Number.isInteger(options.jobs) || options.jobs < 1)
    throw new Error('--jobs needs a positive number');
  return options;
}

// ---------------------------------------------------------------------------------------------
// The subject on disk

function listSteps(kind) {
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

function walk(root, dir = '') {
  const files = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(root, relative));
    else files.push(relative);
  }
  return files.sort();
}

function copyProject(from, to) {
  fs.cpSync(from, to, { recursive: true });
}

// A solution is an overlay of full files, plus delete.txt naming the files that go away.
function applySolution(solution, project) {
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
// Running things

function exec(command, args, cwd) {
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

function createPool(size) {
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

function tail(text, lines = 12) {
  return text.trim().split('\n').slice(-lines).join('\n');
}

// The project's own tests.
async function ownTests(project) {
  const result = await exec(NPM, ['test', '--silent'], project);
  return result.code === 0
    ? { ok: true }
    : { ok: false, detail: tail(`${result.stdout}\n${result.stderr}`) };
}

// Builds in a copy of the project and compares dist/ byte for byte with what the project carries.
async function distIsFresh(project, scratch) {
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
async function hiddenTests(step, project) {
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
// Checks that need no run

function readCriteria(step) {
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

function stepFiles(step) {
  const missing = [];
  if (!fs.existsSync(path.join(step.root, 'request.md'))) missing.push('request.md');
  if (step.hidden.length === 0) missing.push('hidden/*.test.mjs');
  if (!fs.existsSync(step.solution)) missing.push('solution/');
  return missing.length === 0 ? { ok: true } : { ok: false, detail: `missing: ${missing.join(', ')}` };
}

// Every hidden test name belongs to exactly one criterion, and every criterion names existing tests.
function criteriaCoverTests(criteria, tests) {
  const problems = [];
  const names = tests.map((entry) => entry.name);
  for (const name of new Set(names)) {
    if (names.filter((other) => other === name).length > 1)
      problems.push(`two tests are named "${name}"`);
    const owners = criteria.filter((criterion) => criterion.tests.includes(name));
    if (owners.length === 0) problems.push(`no criterion names the test "${name}"`);
    if (owners.length > 1)
      problems.push(`the test "${name}" is in ${owners.map((owner) => owner.id).join(' and ')}`);
  }
  for (const criterion of criteria) {
    for (const name of criterion.tests) {
      if (!names.includes(name))
        problems.push(`${criterion.id} names a test that does not exist: "${name}"`);
    }
  }
  return problems.length === 0 ? { ok: true } : { ok: false, detail: problems.join('\n') };
}

function forbiddenWords(steps) {
  const files = walk(SEED).map((relative) => path.join(SEED, relative));
  for (const step of steps) files.push(path.join(step.root, 'request.md'));
  const problems = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      const word = FORBIDDEN.find((candidate) => line.toLowerCase().includes(candidate));
      if (word !== undefined)
        problems.push(`${path.relative(HERE, file)}:${index + 1} mentions "${word}"`);
    });
    const name = FORBIDDEN.find((candidate) =>
      path.relative(HERE, file).toLowerCase().includes(candidate),
    );
    if (name !== undefined && file.startsWith(SEED))
      problems.push(`${path.relative(HERE, file)} is named after "${name}"`);
  }
  return problems.length === 0 ? { ok: true } : { ok: false, detail: problems.join('\n') };
}

// ---------------------------------------------------------------------------------------------
// --refresh-dist: rewrite the committed cards from fresh builds, in order.

async function buildDist(project, scratch) {
  const copy = fs.mkdtempSync(path.join(scratch, 'refresh-'));
  copyProject(project, copy);
  const result = await exec(NPM, ['run', 'build', '--silent'], copy);
  if (result.code !== 0) throw new Error(`the build failed in ${project}:\n${tail(result.stderr)}`);
  return path.join(copy, 'dist');
}

function sameFile(a, b) {
  return fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
}

// Puts the fresh dist/ of `project` into `target` (the seed, or a solution overlay), keeping in an
// overlay only the files that differ from the state before it.
async function refreshOne(project, previous, target, scratch) {
  const dist = await buildDist(project, scratch);
  const written = [];
  for (const relative of walk(dist)) {
    const fresh = path.join(dist, relative);
    const destination = path.join(target, 'dist', relative);
    if (previous !== undefined && sameFile(fresh, path.join(previous, 'dist', relative))) {
      fs.rmSync(destination, { force: true });
      continue;
    }
    if (sameFile(fresh, destination)) continue;
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(fresh, destination);
    written.push(path.relative(HERE, destination));
  }
  // The project itself moves on with the fresh build, whatever the overlay now holds.
  if (project !== target) fs.cpSync(dist, path.join(project, 'dist'), { recursive: true });
  return written;
}

async function refreshDist(chain, scoped, scratch) {
  const written = await refreshOne(SEED, undefined, SEED, scratch);
  let previous = path.join(scratch, 'refresh-chain-0');
  copyProject(SEED, previous);
  for (const [index, step] of chain.entries()) {
    const project = path.join(scratch, `refresh-chain-${index + 1}`);
    copyProject(previous, project);
    applySolution(step.solution, project);
    written.push(...(await refreshOne(project, previous, step.solution, scratch)));
    previous = project;
  }
  for (const [index, step] of scoped.entries()) {
    const project = path.join(scratch, `refresh-scoped-${index + 1}`);
    copyProject(SEED, project);
    applySolution(step.solution, project);
    written.push(...(await refreshOne(project, SEED, step.solution, scratch)));
  }
  return written;
}

// ---------------------------------------------------------------------------------------------
// The whole verification

async function main() {
  const options = readOptions(process.argv.slice(2));
  const started = Date.now();
  const chain = listSteps('chain');
  const scoped = listSteps('scoped');
  const all = [...chain, ...scoped];
  for (const wanted of options.steps) {
    if (!all.some((step) => step.id === wanted)) throw new Error(`no such step: ${wanted}`);
  }
  const selected = (step) => options.steps.length === 0 || options.steps.includes(step.id);
  const everything = options.steps.length === 0;

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'toolshed-verify-'));
  const pool = createPool(options.jobs);
  const checks = [];
  const pending = [];
  // Registers a check; `task` resolves to { ok, detail? }. Checks are printed in this order.
  const check = (id, label, task) => {
    const entry = { id, label, ok: false, detail: undefined };
    checks.push(entry);
    pending.push(
      Promise.resolve()
        .then(task)
        .catch((error) => ({ ok: false, detail: String(error.stack ?? error) }))
        .then((outcome) => Object.assign(entry, { ok: outcome.ok === true, detail: outcome.detail })),
    );
  };

  if (options.refreshDist) {
    const written = await refreshDist(chain, scoped, scratch);
    if (!options.json)
      console.log(
        written.length === 0
          ? 'cards: all fresh already'
          : `cards rewritten:\n  ${written.join('\n  ')}`,
      );
  }

  // The projects: the seed, the seed plus solutions 1..k, the seed plus one ticket's solution.
  const seedProject = path.join(scratch, 'seed');
  copyProject(SEED, seedProject);
  const chainStates = [seedProject];
  const lastNeeded = everything
    ? chain.length
    : Math.max(0, ...chain.map((step, index) => (selected(step) ? index + 1 : 0)));
  for (let index = 0; index < lastNeeded; index += 1) {
    const project = path.join(scratch, `chain-${String(index + 1).padStart(2, '0')}`);
    copyProject(chainStates[index], project);
    if (fs.existsSync(chain[index].solution)) applySolution(chain[index].solution, project);
    chainStates.push(project);
  }

  if (everything) {
    check('seed/own-tests', "seed: the project's own tests pass", () =>
      pool(() => ownTests(seedProject)),
    );
    check('seed/dist', 'seed: dist/ equals a fresh build', () =>
      pool(() => distIsFresh(seedProject, scratch)),
    );
  }

  const stepChecks = (step, before, after, earlier) => {
    const files = stepFiles(step);
    const read = readCriteria(step);
    if (!files.ok || read.error !== undefined) {
      check(
        `${step.id}/files`,
        `${step.id}: request, hidden tests, criteria and solution are there`,
        () => (files.ok ? { ok: false, detail: read.error } : files),
      );
      return;
    }
    const { criteria } = read;
    const beforeRun = pool(() => hiddenTests(step, before));
    const afterRuns = [...earlier, step].map((each) => pool(() => hiddenTests(each, after)));

    check(
      `${step.id}/before`,
      `${step.id}: before the solution, every criterion has a failing test`,
      async () => {
        const tests = await beforeRun;
        const passing = criteria.filter((criterion) =>
          criterion.tests.every((name) => tests.find((entry) => entry.name === name)?.ok === true),
        );
        if (passing.length === 0) return { ok: true };
        return {
          ok: false,
          detail: `already satisfied without the solution: ${passing.map((each) => each.id).join(', ')}`,
        };
      },
    );
    const span =
      earlier.length === 0
        ? 'its hidden tests pass'
        : `the hidden tests of steps 1..${earlier.length + 1} pass`;
    check(`${step.id}/after`, `${step.id}: after the solution, ${span}`, async () => {
      const failures = [];
      let total = 0;
      for (const [index, run] of afterRuns.entries()) {
        const owner = [...earlier, step][index];
        for (const entry of await run) {
          total += 1;
          if (!entry.ok) failures.push(`${owner.id}: "${entry.name}": ${entry.error ?? 'failed'}`);
        }
      }
      return failures.length === 0 && total > 0
        ? { ok: true }
        : { ok: false, detail: failures.join('\n') || 'no test ran' };
    });
    check(`${step.id}/own-tests`, `${step.id}: after the solution, the project's own tests pass`, () =>
      pool(() => ownTests(after)),
    );
    check(`${step.id}/dist`, `${step.id}: after the solution, dist/ equals a fresh build`, () =>
      pool(() => distIsFresh(after, scratch)),
    );
    check(
      `${step.id}/criteria`,
      `${step.id}: every hidden test belongs to exactly one criterion`,
      async () => {
        const [beforeTests, afterTests] = [await beforeRun, await afterRuns[afterRuns.length - 1]];
        return criteriaCoverTests(
          criteria,
          afterTests.length >= beforeTests.length ? afterTests : beforeTests,
        );
      },
    );
  };

  chain.forEach((step, index) => {
    if (selected(step))
      stepChecks(step, chainStates[index], chainStates[index + 1], chain.slice(0, index));
  });
  scoped.forEach((step, index) => {
    if (!selected(step)) return;
    const project = path.join(scratch, `scoped-${String(index + 1).padStart(2, '0')}`);
    copyProject(SEED, project);
    if (fs.existsSync(step.solution)) applySolution(step.solution, project);
    stepChecks(step, seedProject, project, []);
  });

  if (everything) {
    check(
      'wording',
      'wording: no seed file and no request mentions hidden, benchmark, solution or claude',
      () => forbiddenWords(all),
    );
  }

  await Promise.all(pending);
  if (!options.keep) fs.rmSync(scratch, { recursive: true, force: true });

  const failed = checks.filter((entry) => !entry.ok);
  const durationMs = Date.now() - started;
  if (options.json) {
    console.log(
      JSON.stringify({ ok: failed.length === 0, checks, failed: failed.length, durationMs }, null, 2),
    );
  } else {
    for (const entry of checks) {
      console.log(`${entry.ok ? 'ok  ' : 'FAIL'} ${entry.label}`);
      if (!entry.ok && entry.detail) console.log(entry.detail.replace(/^/gm, '       '));
    }
    const seconds = (durationMs / 1000).toFixed(1);
    console.log(
      `${checks.length} checks, ${failed.length} failed, ${seconds}s${options.keep ? `, kept ${scratch}` : ''}`,
    );
  }
  process.exitCode = failed.length === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error(error.stack ?? error);
  process.exitCode = 2;
});
