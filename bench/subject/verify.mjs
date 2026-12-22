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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { due, replyError } from '../lib/judge.mjs';
import {
  HERE,
  NPM,
  SEED,
  DEPOT,
  applySolution,
  applyTurn,
  copyProject,
  createPool,
  distIsFresh,
  exec,
  hiddenTests,
  includeStock,
  listSteps,
  ownTests,
  partsOf,
  readCriteria,
  script,
  tail,
  walk,
} from './project.mjs';

const FORBIDDEN = ['hidden', 'benchmark', 'solution', 'claude'];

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
// Checks that need no run

function stepFiles(step) {
  const missing = [];
  if (!fs.existsSync(path.join(step.root, 'request.md'))) missing.push('request.md');
  if (step.hidden.length === 0) missing.push('hidden/*.test.mjs');
  if (!fs.existsSync(step.solution)) missing.push('solution/');
  return missing.length === 0 ? { ok: true } : { ok: false, detail: `missing: ${missing.join(', ')}` };
}

function allMissing(criteria, tests) {
  const passing = criteria.filter((criterion) =>
    criterion.tests.every((name) => tests.find((entry) => entry.name === name)?.ok === true),
  );
  if (passing.length === 0) return { ok: true };
  const detail = `already satisfied without the solution: ${passing.map((each) => each.id).join(', ')}`;
  return { ok: false, detail };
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
  const files = [SEED, DEPOT].flatMap((root) => walk(root).map((relative) => path.join(root, relative)));
  const problems = [];
  for (const step of steps)
    for (const { say } of script(step).turns)
      for (const word of FORBIDDEN)
        if (say.toLowerCase().includes(word)) problems.push(`${step.id} mentions "${word}"`);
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
    if (name !== undefined && (file.startsWith(SEED) || file.startsWith(DEPOT)))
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
  const stock = listSteps('stock');
  const composed = ['everyday', 'orchestration', 'backlog', 'heavy'];
  const all = [...chain, ...stock, ...scoped, ...composed.flatMap(listSteps)];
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
  const depot = path.join(scratch, 'depot');
  copyProject(DEPOT, depot);

  if (everything) {
    check('depot/own-tests', "depot: the project's own tests pass", () => pool(() => ownTests(depot)));
    check('depot/dist', 'depot: dist/ equals a fresh build', () =>
      pool(() => distIsFresh(depot, scratch)),
    );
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
      async () => allMissing(criteria, await beforeRun),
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

  function series(seed, steps) {
    let before = seed;
    for (const [index, step] of steps.entries()) {
      if (!steps.slice(index).some(selected)) break;
      const after = path.join(scratch, step.kind + '-' + index);
      copyProject(before, after);
      if (fs.existsSync(step.solution)) applySolution(step.solution, after);
      if (selected(step)) stepChecks(step, before, after, steps.slice(0, index));
      before = after;
    }
    return before;
  }
  const finished = series(seedProject, chain);
  series(depot, stock);
  if (everything) {
    const combined = path.join(scratch, 'combined');
    copyProject(finished, combined);
    includeStock(combined);
    for (const step of stock) applySolution(step.solution, combined);
    check('project/own-tests', 'both subjects keep their own tests in one repository', () =>
      pool(() => ownTests(combined)),
    );
    check('project/dist', 'combined project has an up-to-date build', () =>
      pool(() => distIsFresh(combined, scratch)),
    );
    for (const step of [...chain, ...stock])
      check('project/' + step.id, 'combined project preserves ' + step.id, () =>
        pool(async () => {
          const results = await hiddenTests(step, combined);
          return {
            ok: results.length > 0 && results.every((test) => test.ok),
            detail: results
              .filter((t) => !t.ok)
              .map((t) => t.name)
              .join(', '),
          };
        }),
      );
  }
  scoped.forEach((step, index) => {
    if (!selected(step)) return;
    const project = path.join(scratch, `scoped-${String(index + 1).padStart(2, '0')}`);
    copyProject(SEED, project);
    if (fs.existsSync(step.solution)) applySolution(step.solution, project);
    stepChecks(step, seedProject, project, []);
  });

  // The cases that put the work of other steps together, one message after the other in one project.
  const references = path.join(scratch, 'references');
  fs.mkdirSync(references);
  const together = (scenario, steps, stocked) => {
    if (!steps.some(selected)) return;
    let before = path.join(scratch, scenario);
    copyProject(SEED, before);
    if (stocked) includeStock(before);
    for (const step of steps) {
      const name = `${scenario === step.kind ? '' : `${scenario}: `}${step.id}`;
      const after = path.join(scratch, `${scenario}-${step.id.replace('/', '-')}`);
      copyProject(before, after);
      const { turns } = script(step);
      for (const turn of turns) applyTurn(step, turn, after, references, scenario);
      const [was, parts] = [before, partsOf(step)];
      before = after;
      if (!selected(step)) continue;
      if (turns.some((turn) => turn.reply))
        check(`${name}/reply`, `${name}: a right reply is accepted, a wrong one is not`, async () => {
          const { good, bad } = await import(path.join(step.root, 'hidden', 'reply.mjs'));
          const errors = (list) => Promise.all(list.map((reply) => replyError(step, reply, after)));
          const [wrong, caught] = [await errors(good), await errors(bad)];
          const refused = good.filter((_, i) => wrong[i]);
          const missed = bad.filter((_, i) => !caught[i]);
          return {
            ok: good.length > 0 && bad.length > 0 && refused.length + missed.length === 0,
            detail: [
              ...refused.map((r) => `refused: ${r}`),
              ...missed.map((r) => `accepted: ${r}`),
            ].join('\n'),
          };
        });
      if (!parts.length) continue;
      check(`${name}/before`, `${name}: every criterion is still missing before`, async () => {
        for (const part of parts) {
          const { criteria, error } = readCriteria(part);
          if (error) return { ok: false, detail: `${part.id}: ${error}` };
          const tests = await pool(() => hiddenTests(part, was));
          const missing = allMissing(criteria, tests);
          if (!missing.ok) return missing;
          const covered = criteriaCoverTests(criteria, tests);
          if (!covered.ok) return covered;
        }
        return { ok: true };
      });
      // The long conversation would run them all seventeen times. The driver does, with the judge.
      const last = scenario !== 'long' || step === steps.at(-1);
      const asked = last ? due(step.id, scenario) : parts;
      check(`${name}/after`, `${name}: ${asked.length} request(s) hold after`, async () => {
        const runs = asked.map((part) => pool(() => hiddenTests(part, after)));
        const failures = [];
        for (const [index, run] of runs.entries())
          for (const entry of await run)
            if (!entry.ok) failures.push(`${asked[index].id}: "${entry.name}": ${entry.error}`);
        return { ok: failures.length === 0, detail: failures.join('\n') };
      });
      check(`${name}/own-tests`, `${name}: the project's own tests pass after`, () =>
        pool(() => ownTests(after)),
      );
    }
  };
  const stocked = ['orchestration', 'backlog'];
  for (const scenario of composed) together(scenario, listSteps(scenario), stocked.includes(scenario));
  if (everything) together('long', [...scoped, ...chain, ...stock], true);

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
