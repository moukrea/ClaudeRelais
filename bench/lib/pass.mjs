// How one side is led through a case. What the person types is fixed here, word for word, and is the
// same on both sides. Nothing in this file starts a session: a side is an object with
//
//   select(step)       selects the repository within the conversation
//   say(text)          types one message
//   settle()           waits for the work to stop: { kind: 'done' } | { kind: 'question' }
//   delivered(dir)     writes the delivered project in a fresh directory
//   accept()           accepts the delivery; resolves to the messages that took
//   usage(from, to)    what the side spent in that window
//
// Anything else (a pause, a dialog, a limit) is thrown as an Incident: the pass stops there, its
// sessions stay open, and the same command takes it up at the step that was not finished.

export const ANSWER = 'Follow the document and the message; where they say nothing, take the simplest.';
const ROUNDS = 2;
const QUESTIONS = 5;

export class Incident extends Error {}

// Reports can read incomplete archives. A billed run needs a usable count
// for every completed step, including those from an interrupted pass.
export function checkCounts(steps) {
  const missing = steps.find((s) => {
    const n = s.usage.total.requests;
    return !Number.isSafeInteger(n) || n < 1;
  });
  if (missing)
    throw new Incident(
      `${missing.id} has no recorded request count. Check its transcript before continuing.`,
    );
}

// Types a message, then answers every question with the one fixed sentence.
async function ask(side, text, record, kind) {
  await side.say(text);
  record.messages.push({ kind, at: Date.now() });
  for (let asked = 0; (await side.settle()).kind === 'question'; asked += 1) {
    if (asked === QUESTIONS) throw new Incident(`more than ${QUESTIONS} questions in a row`);
    await side.say(ANSWER);
    record.messages.push({ kind: 'answer', at: Date.now() });
  }
}

// `judge(dir)` resolves to the judge's result once a reader, if one is due, has answered.
export async function step(side, { id, target, request }, { judge, scratch }) {
  const record = { id, target, from: Date.now(), messages: [], rounds: [] };
  await ask(side, request, record, 'request');
  for (;;) {
    const dir = scratch(id, record.rounds.length);
    await side.delivered(dir);
    const result = await judge(dir, id);
    record.rounds.push({
      at: Date.now(),
      verdict: result.verdict,
      failed: result.criteria.filter((c) => c.met === false).map((c) => `${c.step} · ${c.id}`),
      ownTests: result.ownTests.ok,
      dist: result.dist.ok,
      correction: result.correction,
    });
    if (result.verdict === 'pass' || record.rounds.length > ROUNDS) break;
    await ask(side, result.correction, record, 'correction');
  }
  const accepted = Date.now();
  const typed = await side.accept();
  for (let i = 0; i < typed; i += 1) record.messages.push({ kind: 'approval', at: accepted });
  record.accepted = accepted;
  record.to = Date.now();
  record.passed = record.rounds.at(-1).verdict === 'pass';
  record.corrections = record.messages.filter((m) => m.kind === 'correction').length;
  return record;
}

// Runs the steps that are not done yet. `save` is called after each, so that a pass cut short loses
// at most the step it was in.
export async function pass(side, steps, state, { save, budget = Infinity, spending, ...tools }) {
  if (spending) checkCounts(state.steps);
  for (const each of steps) {
    if (state.steps.some((done) => done.id === each.id)) continue;
    const spent = spending
      ? spending(state)
      : state.steps.reduce((sum, done) => sum + done.usage.total.usd, 0);
    if (!(spent < budget))
      throw new Incident(
        `the budget of $${budget} is spent ($${spent.toFixed(2)}): ${each.id} was not started`,
      );
    side.select?.(each);
    const record = await step(side, each, tools);
    record.usage = await side.usage(record.from, record.to);
    if (!state.steps.length) record.usage.paused = 0;
    state.steps.push(record);
    // Keep the outside reader and prior attempts in the checkpoint even if
    // the session never closes or old transcripts disappear before resuming.
    if (spending) state.spentUsd = Math.max(spent + record.usage.total.usd, spending(state));
    save(state);
    if (spending) checkCounts([record]);
  }
  return state;
}
