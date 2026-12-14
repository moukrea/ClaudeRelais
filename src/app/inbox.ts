import { ensure } from '../core/foundation.js';
import type { Client } from '../local/client.js';
import type { List } from '../core/types.js';
import { ui } from '../local/i18n.js';
import { continueReplies } from '../local/continuation.js';
import { input } from './admin.js';
import { line, print } from './output.js';
import type { Options } from './options.js';

// Optional, model-free input. An index can only address one displayed
// question. It can never approve a delivery, a plan or an external action.
export async function inbox(c: Client, o: Options, page: List, ask: typeof input = input) {
  print(o, page);
  if (o.has('json') || (ask === input && (!process.stdin.isTTY || !process.stdout.isTTY))) return;
  const { actor, projects } = await c.me();
  const questions = page.tickets.filter((t) => {
    if (t.point?.kind !== 'question') return false;
    const role = projects.find((p) => p.id === t.project)?.role;
    if (!role || role === 'reader') return false;
    if (t.point.audience === 'manager') return role === 'manager';
    if (t.point.audience === 'holder') return actor.account === t.claim?.account;
    return actor.account === t.claim?.account || actor.account === t.author || role === 'manager';
  });
  if (!questions.length) return;
  if (questions.length > 1) {
    for (const [i, t] of questions.entries()) print(o, String(i + 1) + ' · ' + line(t));
  }
  const which = questions.length > 1 ? await ask(ui('Question number or Enter to exit · ')) : '1';
  if (!which) return;
  const t = questions[Number(which) - 1];
  ensure(t && t.point?.kind === 'question', 400, ui('No pending question'));
  print(o, t);
  const own = t.claim?.account === actor.account;
  const value = await ask(
    own
      ? ui('Answer to resume within the current budget, or Enter to exit · ')
      : ui('Answer for the holder, or Enter to exit · '),
  );
  if (!value) return;
  const answer = /^\d+$/.test(value) ? t.point.choices[Number(value) - 1] : value;
  ensure(answer, 400, ui('Choose one of the displayed answers.'));
  const answered = await c.change(t, 'answer', { text: answer, resume: own });
  let started = false;
  if (answered.resumeRequested && t.claim?.device === actor.device) {
    const { detached } = await import('../local/lead.js');
    await continueReplies(
      c,
      [
        {
          id: t.id,
          project: t.project,
          title: t.title,
          topic: t.topic,
          kind: 'answered',
          rev: answered.rev,
          revision: answered.rev,
          resume: 1,
          updated: answered.updated,
        },
      ],
      (...args) => {
        const job = detached(...args);
        started = true;
        return job;
      },
    );
  }
  print(
    o,
    started
      ? ui('Reply saved. Work resumed on this device.')
      : ui('Reply saved. Check the original device for resumption.'),
  );
}
