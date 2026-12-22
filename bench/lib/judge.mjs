// Judges a delivered project after one step, without a model.
//
//   node bench/lib/judge.mjs <project> --step chain/03-reservations [--reader yes|no] [--json]
//
// A conversation is cumulative: after step k, what steps 1 to k asked for must all hold. The project is
// judged in a copy, so that judging leaves nothing in it. The output ends with the one message to
// send when something fails, made only of sentences written before any pass.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  distIsFresh,
  hiddenTests,
  listSteps,
  ownTests,
  partsOf,
  readCriteria,
} from '../subject/project.mjs';

const OWN_TESTS = "The project's own tests must pass, and they do not.";
const FRESH_DIST = 'dist/ must be what `npm run build` gives, and it is not: rebuild it.';

// The small tickets that still hold once the loan rules have changed. The others name a due date or
// a sentence of the house rules that the rules replace.
const LASTING = ['scoped/02-not-found-message', 'scoped/03-flag-on-shelf', 'scoped/04-blank-names'];

// The steps whose requests the project must satisfy once `id` is done.
export function due(id, scenario) {
  const [kind] = id.split('/');
  const steps = listSteps(kind);
  const index = steps.findIndex((step) => step.id === id);
  if (index < 0) throw new Error(`no such step: ${id}`);
  const done = steps.slice(0, index + 1);
  if (['everyday', 'orchestration', 'backlog', 'heavy'].includes(kind)) return done.flatMap(partsOf);
  if (kind === 'scoped') return scenario === 'long' ? done : [steps[index]];
  const small = listSteps('scoped').filter((step) => LASTING.includes(step.id));
  return [
    ...(scenario === 'long' ? small : []),
    ...(['project', 'long'].includes(scenario) && kind === 'stock' ? listSteps('chain') : []),
    ...done,
  ];
}

// What is wrong with the reply to a question, if anything. `project` is what the question was about.
export async function replyError(step, reply, project) {
  const file = path.join(step.root, 'hidden', 'reply.mjs');
  return (await import(pathToFileURL(file).href)).default(reply, project);
}

// The criterion of a step that only a reader can settle, if it has one.
export function readerRule(step) {
  const file = path.join(step.root, 'reader.md');
  if (!fs.existsSync(file)) return undefined;
  const text = fs.readFileSync(file, 'utf8');
  const id = /^Criterion id: `([^`]+)`/m.exec(text)?.[1];
  const marker = text.indexOf('## The correction to send on a NO');
  if (marker < 1) throw new Error(`${file} needs a separate correction`);
  const question = text.slice(0, marker).trim();
  const sentence = text
    .slice(marker)
    .split('\n')
    .filter((line) => line.startsWith('>'))
    .map((line) => line.replace(/^> ?/, ''))
    .join(' ');
  if (!id || !sentence) throw new Error(`${file} needs a criterion id and a correction`);
  return { id, file, question, sentence };
}

// `reader` is the answer already given for the step's own reader rule: 'yes', 'no' or undefined.
export async function judge(project, id, { reader, scenario } = {}) {
  const steps = due(id, scenario);
  const rule = readerRule(steps.at(-1));
  if (reader && !rule) throw new Error(`${id} has no reader rule`);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-judge-'));
  try {
    const copy = path.join(scratch, 'project');
    const skip = new Set(['.git', 'node_modules'].map((name) => path.join(project, name)));
    fs.cpSync(project, copy, { recursive: true, filter: (from) => !skip.has(from) });

    const criteria = [];
    for (const step of steps) {
      const read = readCriteria(step);
      if (read.error) throw new Error(`${step.id}: ${read.error}`);
      const tests = await hiddenTests(step, copy);
      for (const { id: criterion, tests: names, sentence } of read.criteria) {
        const failed = names
          .map((name) => tests.find((test) => test.name === name) ?? { name, error: 'did not run' })
          .filter((test) => test.ok !== true)
          .map(({ name, error }) => ({ name, error }));
        criteria.push({ step: step.id, id: criterion, met: failed.length === 0, failed, sentence });
      }
    }
    if (rule)
      criteria.push({
        step: id,
        id: rule.id,
        // null: a reader still has to answer.
        met: reader ? reader === 'yes' : null,
        reader: rule.file,
        failed: [],
        sentence: rule.sentence,
      });
    const own = await ownTests(copy);
    const dist = await distIsFresh(copy, scratch);

    const sentences = criteria.filter((c) => c.met === false).map((c) => c.sentence);
    if (!own.ok) sentences.push(OWN_TESTS);
    if (!dist.ok) sentences.push(FRESH_DIST);
    const waiting = criteria.some((c) => c.met === null);
    return {
      step: id,
      verdict: sentences.length ? 'fail' : waiting ? 'reader' : 'pass',
      met: criteria.filter((c) => c.met === true).length,
      criteria,
      ownTests: own,
      dist: { ok: dist.ok, detail: dist.detail },
      correction: sentences.length ? sentences.join('\n\n') : null,
    };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      step: { type: 'string' },
      case: { type: 'string' },
      reader: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  const answer = values.reader === undefined || ['yes', 'no'].includes(values.reader);
  if (positionals.length !== 1 || !values.step || !answer) {
    console.error(
      'Usage: node bench/lib/judge.mjs <project> --step <kind>/<name> [--case project|long] [--reader yes|no] [--json]',
    );
    process.exit(2);
  }
  const result = await judge(path.resolve(positionals[0]), values.step, {
    reader: values.reader,
    scenario: values.case,
  });
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else {
    for (const c of result.criteria) {
      console.log(`${c.met === null ? 'READ' : c.met ? 'ok  ' : 'FAIL'} ${c.step} · ${c.id}`);
      for (const f of c.failed) console.log(`       ${f.name}: ${f.error}`);
      if (c.met === null) console.log(`       a reader answers ${c.reader}, then --reader yes|no`);
    }
    for (const [label, check] of [
      ["the project's own tests", result.ownTests],
      ['dist/ equals a fresh build', result.dist],
    ])
      console.log(`${check.ok ? 'ok  ' : 'FAIL'} ${label}${check.ok ? '' : `\n${check.detail}`}`);
    console.log(`${result.met} of ${result.criteria.length} criteria met · ${result.verdict}`);
    if (result.correction) console.log(`\nMessage to send:\n\n${result.correction}`);
  }
  process.exitCode = { pass: 0, fail: 1, reader: 3 }[result.verdict];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
