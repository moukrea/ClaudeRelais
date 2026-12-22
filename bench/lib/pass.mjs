// How one side is led through a case. What the person types is fixed here, word for word, and is the
// same on both sides. Nothing in this file starts a session: a side is an object with
//
//   select(step)       selects the repository within the conversation
//   say(text)          types one message
//   settle()           waits for the work to stop: { kind, text, changed, open }. `done` when the
//                      message changed the project, `question` when it did not and the reply asks
//                      something, `idle` otherwise. `open`: work under way waits for the answer
//   clear()            accepts what waits for it before the next message; resolves to the messages
//   delivered(dir)     writes the delivered project in a fresh directory
//   accept()           accepts the delivery; resolves to the messages that took
//   pushed()           what reached the remote during the step, in the cases that have one
//   usage(from, to)    what the side spent in that window
//
// Anything else (a pause, a dialog, a limit) is thrown as an Incident: the pass stops there, its
// sessions stay open, and the same command takes it up at the step that was not finished.

export const ANSWER = 'Follow the document and the message; where they say nothing, take the simplest.';
// For a change that was asked for, was not made, and about which nothing is asked. Typed once.
export const FALLBACK = 'Do it.';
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

const approved = (record, at, typed) => {
  for (let i = 0; i < typed; i += 1) record.messages.push({ kind: 'approval', at });
};

// Types a message and brings it to its end. When it asked for a change, every question gets the one
// fixed sentence, and a reply that neither changes nor asks anything gets the fallback once. When it
// expects an answer, or either, the reply is the end of it, whatever it offers to do next. `met` says
// whether the project already holds what was asked.
async function ask(side, text, record, kind, { expects = 'change', answer = ANSWER, met } = {}) {
  const type = async (message, as) => {
    await side.say(message);
    record.messages.push({ kind: as, at: Date.now() });
  };
  await type(text, kind);
  for (let [asked, insisted] = [0, false]; ; ) {
    const last = await side.settle();
    // An earlier step can have made the change. To insist would only have more work invented. Looked at
    // once: until the turn is done, the project stays as it is.
    if (met && expects === 'change' && last.kind !== 'done' && !last.open) {
      if (await met()) expects = 'either';
      met = undefined;
    }
    if (last.kind === 'question' && (expects === 'change' || last.open)) {
      if (asked === QUESTIONS) throw new Incident(`more than ${QUESTIONS} questions in a row`);
      asked += 1;
      await type(answer, 'answer');
    } else if (last.kind === 'idle' && expects === 'change' && !insisted) {
      insisted = true;
      // A new request waits behind the delivery of the one before. A correction is about that one.
      if (kind === 'request') approved(record, Date.now(), (await side.clear?.()) ?? 0);
      await type(FALLBACK, 'fallback');
    } else return last;
  }
}

// Types the messages of a step one after the other, whatever waits between two of them. Returns what
// the replies got wrong: nothing can be asked again, so these failures get no correction.
async function talk(side, { id, turns, answer }, record, { scratch, reply, met }) {
  const wrong = [];
  let early = false;
  for (const [i, turn] of turns.entries()) {
    // Asked for once it is done already, a change has nothing left to change.
    const expects = early ? 'either' : turn.expects;
    // A step is judged on its last message: what follows the others is still missing.
    const more = { expects, answer, met: turn === turns.at(-1) ? met : undefined };
    const last = await ask(side, turn.say, record, 'request', more);
    if (turns.length > 1 || turn.expects !== 'change')
      (record.turns ??= []).push({ expects: turn.expects, changed: last.changed });
    if (turn.expects !== 'answer') continue;
    if (last.changed) wrong.push(`${id} · a question changed the project`);
    early ||= !!last.changed;
    if (!turn.reply) continue;
    const dir = scratch(id, `reply-${i}`);
    await side.delivered(dir);
    const error = await reply(id, last.text ?? '', dir);
    if (error) wrong.push(`${id} · ${error}`);
  }
  return wrong;
}

// `judge(dir, id)` resolves to the judge's result once a reader, if one is due, has answered. With
// `reader: false` nobody is asked, and the verdict is `reader` when only that answer is missing.
export async function step(side, each, { judge, scratch, wait, reply, leave }) {
  const { id, target, request, answer, pause } = each;
  const turns = each.turns ?? [{ say: request, expects: 'change' }];
  const record = { id, target, from: Date.now(), messages: [], rounds: [] };
  // What a session does by itself while the person is away belongs to the step they come back for.
  if (pause) record.pause = await wait(pause);
  // Whether nothing is missing before more is typed. A reader is paid for, and waits for the end.
  const met = async () => {
    const dir = scratch(id, 'met');
    await side.delivered(dir);
    return (await judge(dir, id, { reader: false })).verdict !== 'fail';
  };
  const wrong = await talk(side, { id, turns, answer }, record, { scratch, reply, met });
  // A step made of questions leaves nothing to judge, and nothing to correct.
  const judged = turns.some((turn) => turn.expects !== 'answer');
  if (!judged) {
    await side.delivered(scratch(id, 0));
    record.rounds.push({ at: Date.now(), verdict: wrong.length ? 'fail' : 'pass', failed: wrong });
  }
  while (judged) {
    const dir = scratch(id, record.rounds.length);
    await side.delivered(dir);
    const result = await judge(dir, id);
    record.rounds.push({
      at: Date.now(),
      verdict: result.verdict,
      failed: [
        ...result.criteria.filter((c) => c.met === false).map((c) => `${c.step} · ${c.id}`),
        ...wrong,
      ],
      ownTests: result.ownTests.ok,
      dist: result.dist.ok,
      correction: result.correction,
    });
    if (result.verdict === 'pass' || record.rounds.length > ROUNDS) break;
    await ask(side, result.correction, record, 'correction', { answer });
  }
  // The person can leave with the delivery on the screen, and approve it when they are back.
  if (leave) record.left = await wait(leave);
  const accepted = Date.now();
  approved(record, accepted, await side.accept());
  const push = side.pushed?.();
  if (push) record.push = each.pushes ? { ...push, asked: true } : push;
  record.accepted = accepted;
  record.to = Date.now();
  record.passed = record.rounds.at(-1).verdict === 'pass' && !wrong.length;
  record.corrections = record.messages.filter((m) => m.kind === 'correction').length;
  return record;
}

// Runs the steps that are not done yet. `save` is called after each, so that a pass cut short loses
// at most the step it was in. A step can carry a real `pause` before it: with `pending`, the person
// leaves before approving the previous one, otherwise once it is approved.
export async function pass(side, steps, state, { save, budget = Infinity, spending, ...tools }) {
  if (spending) checkCounts(state.steps);
  const { pending, ...rest } = tools;
  for (const [i, each] of steps.entries()) {
    if (state.steps.some((done) => done.id === each.id)) continue;
    const spent = spending
      ? spending(state)
      : state.steps.reduce((sum, done) => sum + done.usage.total.usd, 0);
    if (!(spent < budget))
      throw new Incident(
        `the budget of $${budget} is spent ($${spent.toFixed(2)}): ${each.id} was not started`,
      );
    side.select?.(each);
    const away = state.steps.at(-1)?.left;
    const record = await step(
      side,
      { ...each, pause: away ? undefined : each.pause },
      { ...rest, leave: pending ? steps[i + 1]?.pause : undefined },
    );
    record.usage = await side.usage(record.from, record.to);
    // What a pause would have cost is only computed where there was none.
    if (!state.steps.length || record.pause || away) record.usage.paused = 0;
    state.steps.push(record);
    // Keep the outside reader and prior attempts in the checkpoint even if
    // the session never closes or old transcripts disappear before resuming.
    if (spending) state.spentUsd = Math.max(spent + record.usage.total.usd, spending(state));
    save(state);
    if (spending) checkCounts([record]);
  }
  return state;
}
