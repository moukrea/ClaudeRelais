import { ui } from './i18n.js';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensure, list, number, pick, str, ticketId } from '../core/foundation.js';
import { type Project, type Ticket, intermediate } from '../core/types.js';
import type { Client } from './client.js';
import { read, recipe, write } from './config.js';
import { keyFor, promptFile, subjectKey, type Turn } from './hooks.js';
import { reviewMessage, type InlineEdit } from './short.js';
import type { Args, Ask } from './mcp.js';
import { canLaunchHere, running } from './jobs.js';
import { shown } from './alerts.js';
import { advancePlan, continueReplies, replyBudget } from './continuation.js';
import { assertBase, assertClean, assertRecipe, checkedWork, git } from './git.js';
import { browser, reviewSheet } from './views.js';

export const actions = [
  'stop',
  'recover',
  'release',
  'retire',
  'reopen',
  'recheck',
  'review',
  'land',
  'sync',
  'revise',
  'consult',
  'retry',
  'comment',
  'follow',
  'launch',
] as const;
type Action = (typeof actions)[number];
type Revision = { id: string; rev: number };
type Pending = Revision & {
  at: number;
  turn: string;
  kind: string;
  keepTests?: boolean;
  sha?: string;
  delivery?: string;
  manual?: boolean;
  operation?: { name: Action; detail?: string };
  batch?: Revision[];
};
type Launch = (
  t: Ticket,
  cwd?: string,
  budget?: number,
  options?: { retry?: boolean; bundle?: boolean; edit?: InlineEdit },
) => { id: string; file: string; pid?: number; done?: Promise<number> };
const lifetime = 15 * 60 * 1000;
const fresh = (at: number) => Date.now() >= at && Date.now() - at < lifetime;
function verifiedWork(t: Ticket) {
  const w = checkedWork(t);
  ensure(t.evidence, 409, 'Missing evidence.');
  assertRecipe(w, t, recipe(t.project));
  assertClean(w, t.evidence.sha);
  assertBase(w);
  return w;
}
const isTicket = (data: unknown): data is Ticket =>
  !!data && typeof data === 'object' && 'id' in data && 'rev' in data;
const revision = (t: Ticket): Revision => ({ id: t.id, rev: t.rev });
const idle = (t: Ticket) => ['open', 'paused'].includes(t.state);
const info = (t: Ticket) => ({
  id: t.id,
  project: t.project,
  title: t.title,
  state: t.state,
  ...(t.workspacePlan ? { workspacePlan: t.workspacePlan } : {}),
  ...(t.bundle ? { bundle: t.bundle, step: t.step, steps: t.steps } : {}),
});
function compact(t: Ticket) {
  return {
    ...info(t),
    ...(t.evidence
      ? {
          verified: {
            sha: t.evidence.sha,
            passed: t.evidence.gates,
            ...(t.evidence.peers ? { peers: t.evidence.peers } : {}),
            checkedAt: t.evidence.checkedAt,
            ...(t.evidence.commands?.length ? { commands: t.evidence.commands } : {}),
            ...(t.keepTests ? { testsUnchanged: true } : {}),
          },
          ...(t.evidence.inline
            ? { implementation: 'From chat. No separate implementation call.' }
            : {}),
          instruction: 'The runner executed and passed the listed checks. Review comments are separate.',
        }
      : {}),
    point: t.point,
    summary: t.evidence?.summary,
    delivery: t.delivery,
    link: t.link,
  };
}

// This is the only bridge from chat to the maintenance commands. The model
// cannot supply flags, shell commands, credentials, or a replacement project.
async function maintain(c: Client, t: Ticket, action: Action, detail?: string) {
  const { Options } = await import('../app/options.js');
  const { onTicket } = await import('../app/tickets.js');
  const opts = new Options(['--json', '--expected-rev', String(t.rev), '--', t.id]);
  if (action === 'consult') opts.args.push(str(detail, 1000));
  if (detail && ['retire', 'stop', 'revise'].includes(action)) opts.opts.set('reason', [detail]);
  if (action === 'revise') opts.opts.set('retry', ['true']);
  return onTicket(c, action === 'revise' ? 'sync' : action, opts);
}

export function conversation(
  c: Client,
  projects: Project[],
  topic: string,
  folder: string,
  session: string,
  launch: Launch,
) {
  const announced = join(folder, keyFor(session) + '.decision.json');
  const context = join(folder, keyFor(session) + '.focus.json');
  const drafts = new Map<string, { nonce: string; rev: number; edit?: InlineEdit }>();
  const workers = new Map<string, Promise<number>>();
  const grant = (turn: Turn) => join(folder, 'grant-' + keyFor(session + ':' + turn.nonce));
  function latest() {
    const turn = read<Turn | undefined>(promptFile(folder, session), undefined);
    ensure(
      turn?.hash && turn.nonce && turn.session === session,
      409,
      'No message available in this session',
    );
    return turn;
  }
  function check(turn: Turn) {
    ensure(
      fresh(turn.at) && latest().nonce === turn.nonce,
      409,
      'This message expired or changed. Ask again before starting work.',
    );
    ensure(!existsSync(grant(turn)), 409, 'This request already started a job. Inspect its ticket.');
  }
  function writable(t: Ticket) {
    ensure(
      projects.some((p) => p.id === t.project && p.role !== 'reader'),
      403,
      'Read-only or out-of-scope project.',
    );
  }
  function consume(turn: Turn, reason: string) {
    check(turn);
    writeFileSync(grant(turn), reason, { flag: 'wx', mode: 0o600 });
  }
  function spend(turn: Turn, t: Ticket) {
    writable(t);
    consume(turn, t.id);
  }
  async function get(id: unknown) {
    const d = await c.get(ticketId(id));
    ensure(
      projects.some((p) => p.id === d.ticket.project),
      403,
      'Project outside this conversation.',
    );
    return d;
  }
  function focus(t: Ticket | undefined, turn: Turn) {
    if (latest().nonce !== turn.nonce) return;
    const prior = read<(Partial<Revision> & { turn: string }) | undefined>(context, undefined);
    const ambiguous = prior?.turn === turn.nonce && prior.id !== t?.id;
    write(context, { turn: turn.nonce, at: Date.now(), ...(t && !ambiguous ? revision(t) : {}) });
  }
  function focused(t: Ticket, turn: Turn) {
    const current = read<(Revision & { turn: string; at: number }) | undefined>(context, undefined);
    return (
      current?.id === t.id &&
      current.rev === t.rev &&
      fresh(current.at) &&
      [turn.nonce, turn.previous].includes(current.turn)
    );
  }
  function remember(t: Ticket, turn: Turn, edit?: InlineEdit) {
    drafts.set(t.id, { nonce: turn.nonce, rev: t.rev, edit });
    focus(t, turn);
  }
  function decision(t: Ticket, turn: Turn, kind: string, fields: Partial<Pending> = {}): Pending {
    return {
      ...revision(t),
      at: Date.now(),
      turn: turn.nonce,
      kind,
      keepTests: turn.keepTests,
      sha: t.evidence?.sha,
      delivery: recipe(t.project).delivery,
      ...fields,
    };
  }
  // An approval belongs to a single proposal in the immediately previous
  // user turn. Re-reading that ticket on the answer turn does not extend it.
  function announce(p: Pending, turn: Turn) {
    if (latest().nonce !== turn.nonce) return false;
    const prior = read<Pending | undefined>(announced, undefined);
    if (
      prior?.turn === turn.nonce &&
      (prior.id !== p.id ||
        prior.kind !== p.kind ||
        JSON.stringify(prior.operation) !== JSON.stringify(p.operation) ||
        JSON.stringify(prior.batch) !== JSON.stringify(p.batch))
    ) {
      write(announced, { ...p, id: '' });
      return false;
    }
    if (
      prior?.id === p.id &&
      prior.kind === p.kind &&
      prior.turn === turn.previous &&
      prior.rev === p.rev &&
      prior.sha === p.sha &&
      prior.delivery === p.delivery &&
      fresh(prior.at) &&
      (turn.decision || (p.kind === 'question' && turn.canAnswer)) &&
      !existsSync(grant(turn))
    )
      return true;
    write(announced, p);
    return true;
  }
  const conflict = 'Multiple decisions. Present just one separately before approval.';
  function previewShare(turn: Turn, key: string) {
    check(turn);
    ensure(
      announce({ id: key, rev: 0, turn: turn.nonce, kind: 'share', at: Date.now() }, turn),
      409,
      conflict,
    );
  }
  function agreeShare(turn: Turn, key: string) {
    const pending = read<Pending | undefined>(announced, undefined);
    ensure(
      pending?.kind === 'share' &&
        pending.id === key &&
        pending.turn === turn.previous &&
        fresh(pending.at) &&
        turn.decision === 'approve' &&
        !turn.approvalFor &&
        !turn.reviewed,
      409,
      'Present the proposed sharing first. Wait for one explicit yes in the next message.',
    );
    consume(turn, 'share-' + key);
  }
  async function present(
    t: Ticket,
    turn: Turn,
    open = false,
    ask?: Ask,
  ): Promise<Record<string, unknown>> {
    focus(t, turn);
    shown(c, folder, t, session);
    const basic = compact(t);
    const point = t.point;
    const manualReview = t.state === 'review' && point?.kind === 'return';
    if (!point || (!manualReview && !['plan', 'delivery', 'question', 'request'].includes(point.kind)))
      return basic;
    if (point.kind === 'request' && !projects.some((p) => p.id === t.project && p.role === 'manager'))
      return { ...basic, reply: 'A manager of the receiving project decides on this request.' };
    if (
      point.audience === 'manager' &&
      !projects.some((p) => p.id === t.project && p.role === 'manager')
    )
      return {
        ...basic,
        reply: 'Waiting for a product decision from a project manager. Do not start another worker.',
      };
    if (point.audience === 'holder' && t.claim?.account !== (await c.me()).actor.account)
      return { ...basic, reply: 'The person who holds this ticket must answer the technical question.' };
    const mine = t.claim?.device === c.profile.device;
    if (!mine && (manualReview || point.kind === 'delivery'))
      return {
        ...basic,
        workingDevice: t.claim?.label,
        reply: 'The working device must inspect and deliver this commit. No transfer or delivery here.',
      };
    const kind = manualReview ? 'human-review' : point.kind;
    const pending = decision(t, turn, kind);
    let evidence: object | undefined;
    if ((kind === 'delivery' || manualReview) && t.evidence) {
      const e = t.evidence,
        w = verifiedWork(t);
      const diff = git(w.path, [
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--no-color',
        w.combinedBase ?? w.base,
        e.sha,
        '--',
      ]);
      const branch = w.target.replace(/^refs\/heads\//, '');
      const facts = {
        sha: e.sha,
        gates: e.gates,
        assumptions: e.assumptions,
        review: e.review,
        target: pending.delivery,
        branch,
      };
      const binary = /^Binary files .* differ$/m.test(diff);
      const large =
        !diff || binary || JSON.stringify({ ...basic, evidence: { ...facts, diff } }).length > 4900;
      const message =
        ask &&
        !open &&
        !large &&
        kind === 'delivery' &&
        pending.delivery === 'integration' &&
        reviewMessage(t, branch, diff);
      if (ask && message) {
        const sha = e.sha.slice(0, 12);
        if (!announce(pending, turn)) return { ...basic, reply: conflict };
        const answer = await ask(message, ui('Integrate commit ') + sha);
        if (answer === 'approved') {
          const current = read<Pending | undefined>(announced, undefined);
          ensure(
            current?.id === t.id &&
              current.rev === t.rev &&
              current.turn === turn.nonce &&
              current.sha === e.sha &&
              current.kind === 'delivery' &&
              current.delivery === 'integration' &&
              !current.manual &&
              fresh(turn.at) &&
              latest().nonce === turn.nonce &&
              recipe(t.project).delivery === 'integration',
            409,
            'Stale review. Inspect the ticket again.',
          );
          verifiedWork(t);
          const approved = await c.change(t, 'approve', { sha: e.sha });
          const { Runner } = await import('./runner.js');
          const next = await new Runner(c, approved, {}).deliver();
          return {
            ...compact(next),
            reply:
              'The user approved this exact diff and commit in the terminal. Report the resulting state and branch. No second confirmation.',
          };
        }
        if (answer === 'later')
          return {
            ...basic,
            reply:
              'The user left the local review pending. Summarize briefly and wait. Do not retry or integrate.',
          };
      }
      if (large || manualReview || open) {
        const url = reviewSheet(t, diff, branch, pending.delivery!, w.path);
        const opened = open && (await browser(url));
        pending.manual = large || manualReview;
        evidence = {
          sha: e.sha,
          target: pending.delivery,
          branch,
          files: e.files.length,
          checks: e.gates,
          localReview: url.href,
          opened,
          binary,
          ...(!large ? { diff, assumptions: e.assumptions, review: e.review } : {}),
        };
      } else evidence = { ...facts, diff };
    }
    if (!announce(pending, turn)) return { ...basic, reply: conflict };
    const instruction =
      kind === 'request'
        ? 'Present the requested scope. Explicit yes accepts the draft, no declines it. Neither answer starts work.'
        : kind === 'delivery'
          ? pending.delivery === 'integration'
            ? pending.manual
              ? 'After the complete local review, require “I reviewed and approve” or “J’ai relu et je valide” to integrate this commit.'
              : 'Show the diff, checks, SHA and target. “yes” or “oui” integrates this local commit.'
            : 'Explicit “publish” or “publie” opens the remote pull or merge request after review.'
          : manualReview
            ? 'Require a human review of all files. “I reviewed and approve” or “J’ai relu et je valide” records only the manual review. Delivery approval is separate.'
            : kind === 'plan'
              ? 'Show the sensitive plan. “yes” or “oui” approves this plan.'
              : 'Present the options and forward the verbatim reply or option number.';
    const reply =
      'Present only this decision. ' +
      (pending.manual
        ? 'Offer to open the full local review with ticket(openReview=true). Require inspection of binary files in the worktree. '
        : '') +
      instruction +
      ' Wait for a new message before respond.';
    const data = {
      ...basic,
      evidence,
      reply,
      ...(kind === 'request' ? { scope: t.scope, source: t.origin.slice(8) } : {}),
    };
    // Keep the approval instructions and hash available even for long reviews.
    if (JSON.stringify(data).length > 5950 && t.evidence)
      return {
        ...info(t),
        pointKind: kind,
        evidence: {
          sha: t.evidence.sha,
          localReview: (evidence as { localReview?: string })?.localReview,
        },
        reply,
      };
    return data;
  }
  async function observe(id: string, turn: Turn, wait: boolean, ask?: Ask) {
    const child = workers.get(id);
    let code: number | undefined;
    if (wait && (child || running(id))) {
      let timer: NodeJS.Timeout | undefined;
      try {
        if (child)
          code = await Promise.race([
            child,
            new Promise<undefined>((resolve) => {
              timer = setTimeout(() => resolve(undefined), 45000);
            }),
          ]);
        else {
          const until = Date.now() + 44000;
          while (running(id) && Date.now() < until)
            await new Promise<void>((resolve) => setTimeout(resolve, 300));
        }
      } finally {
        clearTimeout(timer);
      }
    }
    let { ticket: t } = await get(id);
    if (t.bundle) {
      const page = await c.list({ bundle: t.bundle, project: t.project });
      t = page.tickets.find((step) => step.state !== 'delivered') ?? page.tickets.at(-1) ?? t;
    }
    const data = await present(t, turn, false, code === 0 ? ask : undefined);
    if (code !== undefined && code !== 0)
      return {
        ...data,
        error:
          'Job interrupted or refused. Check commands, budget and dependencies. No automatic retry.',
      };
    if ((workers.has(id) || running(t.id)) && !t.point && t.state !== 'delivered')
      return {
        ...data,
        pending: true,
        notice:
          'Still running. Return control to the user. Relais will notify them. Do not poll, send messages to other sessions or start another job.',
      };
    return data;
  }
  function runnable(t: Ticket) {
    writable(t);
    ensure(
      idle(t) && t.point?.kind !== 'request' && !t.needsAccess && !t.blocked,
      409,
      'Ticket is not ready. Check its state and prerequisites.',
    );
    ensure(!t.claim || t.claim.device === c.profile.device, 409, 'Another device holds the claim.');
    ensure(!running(t.id), 409, 'Already in progress. Wait for the result.');
  }
  async function protectTests(t: Ticket) {
    const tasks = t.bundle
      ? (await c.list({ bundle: t.bundle, project: t.project })).tickets.filter(
          (step) => step.step! >= t.step!,
        )
      : [t];
    ensure(
      tasks.some((step) => step.id === t.id && step.rev === t.rev),
      409,
      'Ticket changed before dispatch.',
    );
    for (const step of tasks) {
      if (step.keepTests) continue;
      const next = await c.change(step, 'edit', {
        keepTests: true,
        proof: step.proof === 'tests' ? 'command' : step.proof,
      });
      if (step.id === t.id) t = next;
    }
    return t;
  }
  async function start(
    t: Ticket,
    turn: Turn,
    background = false,
    retry = false,
    keepTests = turn.keepTests,
    ask?: Ask,
    budget?: number,
  ) {
    runnable(t);
    if (keepTests && (!t.keepTests || t.bundle)) t = await protectTests(t);
    const draft = drafts.get(t.id);
    const edit = draft?.nonce === turn.nonce && draft.rev === t.rev ? draft.edit : undefined;
    drafts.delete(t.id);
    const task = launch(t, undefined, budget, {
      retry,
      bundle: !!t.bundle,
      ...(edit ? { edit } : {}),
    });
    if (!task.done) return task;
    for (const id of new Set([t.id, t.bundle].filter((id): id is string => !!id))) {
      workers.set(id, task.done);
      void task.done.then(() => workers.delete(id));
    }
    if (background) return { ...info(t), pending: true };
    return observe(t.id, turn, true, edit ? ask : undefined);
  }

  function offer(t: Ticket, turn: Turn, kind: string, fields: Partial<Pending> = {}) {
    const ok = announce(decision(t, turn, kind, fields), turn);
    return {
      ...info(t),
      action: kind,
      ...(turn.keepTests ? { keepTests: true } : {}),
      holder: t.claim?.label,
      ...(kind === 'start' || kind === 'retry'
        ? { limit: recipe(t.project).budget, alreadySpent: t.usage.usd, bundle: t.bundle }
        : {}),
      ...(kind === 'consult' ? { limit: 0.75 } : {}),
      ...(kind === 'land' ? { sha: t.evidence?.sha, target: recipe(t.project).delivery } : {}),
      reply: ok
        ? 'Explain this action and ask for confirmation in the conversation. On the next explicit yes use respond. Do not ask the user to type a command.'
        : conflict,
    };
  }
  async function dispatch(b: Args, ask?: Ask) {
    const turn = latest();
    check(turn);
    const id = ticketId(b.id);
    let { ticket: t } = await get(id);
    const named = turn.refs.includes(id);
    if (t.bundle && t.step === t.steps) {
      const rows = await c.list({ bundle: t.bundle, project: t.project });
      t = rows.tickets.find((step) => step.state !== 'delivered') ?? t;
    }
    const draft = drafts.get(t.id);
    const current = draft?.nonce === turn.nonce;
    const mine =
      current &&
      draft.rev === t.rev &&
      (t.topic === topic || t.origin === 'prompt-' + turn.hash || !!t.bundle) &&
      t.state === 'open' &&
      (t.origin === 'prompt-' + turn.hash || t.origin.startsWith('finding-') || !!t.bundle);
    ensure(
      turn.canStart && (!current || mine),
      403,
      'This message does not authorise this work or its draft changed.',
    );
    runnable(t);
    if (!mine && !named && !(turn.resume && focused(t, turn))) {
      const seen = read<{ turn: string } | undefined>(context, undefined);
      ensure(
        focused(t, turn) || seen?.turn === turn.nonce,
        403,
        'Find the requested ticket with status and present the unambiguous match first.',
      );
      return offer(t, turn, 'start');
    }
    spend(turn, t);
    return start(t, turn, b.background === true, false, turn.keepTests, ask);
  }
  async function group(b: Args) {
    const turn = latest();
    check(turn);
    const ids = list(b.ids, 3).map(ticketId);
    ensure(
      turn.canStart && ids.length >= 2,
      409,
      'Select two or three independent jobs for confirmation.',
    );
    const jobs = await Promise.all(ids.map(async (id) => (await get(id)).ticket));
    ensure(
      new Set(jobs.map((t) => t.project)).size === jobs.length,
      409,
      'Only one active job per project.',
    );
    for (const t of jobs) {
      runnable(t);
      ensure(!t.bundle, 409, 'Run a bundle separately.');
    }
    const first = jobs[0]!;
    return {
      ...offer(first, turn, 'batch', { batch: jobs.map(revision) }),
      jobs: jobs.map((t) => ({
        ...info(t),
        limit: recipe(t.project).budget,
        alreadySpent: t.usage.usd,
      })),
      totalLimit: jobs.reduce((sum, t) => sum + recipe(t.project).budget, 0),
    };
  }
  async function manage(b: Args) {
    const turn = latest();
    const action = pick(b.action, actions);
    const { ticket: t } = await get(b.id);
    writable(t);
    const detail =
      b.text == null
        ? undefined
        : str(
            b.text,
            action === 'consult' ? 1000 : action === 'stop' ? 400 : action === 'retire' ? 600 : 1400,
          );
    if (action === 'sync') {
      ensure(t.claim?.device === c.profile.device, 409, 'Use the working device.');
      return maintain(c, t, 'sync');
    }
    check(turn);
    if (action === 'comment') {
      return info(await c.change(t, 'note', { text: str(detail, 1400) }));
    }
    if (action === 'follow') {
      const followup = await c.change(t, 'follow', {
        index: number(b.index, 1, 12),
        scope: list(b.scope, 32, 300),
        criteria: str(detail, 1400),
        proof: b.proof,
      });
      remember(followup, turn);
      return info(followup);
    }
    if (action === 'stop' && turn.stop && (focused(t, turn) || turn.refs.includes(t.id))) {
      spend(turn, t);
      const stopped = await maintain(c, t, action, detail);
      return isTicket(stopped) ? compact(stopped) : stopped;
    }
    if (action === 'retry') runnable(t);
    if (action === 'consult' || action === 'revise')
      ensure(detail, 400, 'Include the question or requested revision.');
    if (action === 'review' && t.point?.kind === 'return') return present(t, turn, true);
    if (action === 'land')
      ensure(t.state === 'landing' && t.evidence, 409, 'Present the verified delivery first.');
    if (action === 'review') ensure(t.state === 'review', 409, 'No pending review.');
    if (
      action === 'recheck' ||
      action === 'recover' ||
      action === 'review' ||
      action === 'land' ||
      action === 'revise'
    )
      ensure(t.claim?.device === c.profile.device, 409, 'Use the working device.');
    return {
      ...offer(t, turn, action, { operation: { name: action, detail } }),
      detail,
      ...(action === 'land' && recipe(t.project).delivery !== 'integration'
        ? { require: 'An explicit publish or publie is required.' }
        : {}),
    };
  }
  function resumeReply(t: Ticket, turn: Turn) {
    let budget;
    try {
      budget = replyBudget(t);
    } catch {
      /* The answer is already on the ticket. */
    }
    if (!budget)
      return {
        ...info(t),
        requested: false,
        notice:
          'Reply saved. No automatic start. Check the original job, its files, settings and remaining budget before offering to resume.',
      };
    return start(t, turn, false, false, turn.keepTests, undefined, budget);
  }
  async function respond(b: Args) {
    const turn = latest();
    check(turn);
    if (turn.addressed) {
      const { index, subject } = turn.addressed;
      const rows = await c.list({
        project: projects.map((p) => p.id),
        inbox: 1,
        state: 'waiting',
        limit: 100,
      });
      const matches = rows.tickets.filter(
        (t) =>
          t.point?.kind === 'question' &&
          [t.id, t.topic, t.title].some((value) => subjectKey(value) === subject),
      );
      const target = matches[0];
      ensure(
        rows.total === rows.tickets.length &&
          matches.length === 1 &&
          target?.id === ticketId(b.id) &&
          target.point?.choices[index] &&
          target.updated <= turn.at,
        409,
        'Find one current question by exact title, subject or ticket. Ask for clarification if ambiguous.',
      );
      spend(turn, target);
      const answered = await c.change(target, 'answer', {
        text: target.point.choices[index],
        resume: true,
      });
      const row = {
        ...revision(answered),
        topic: answered.topic,
        project: answered.project,
        title: answered.title,
        revision: answered.rev,
        updated: answered.updated,
        kind: 'answered' as const,
        resume: +!!answered.resumeRequested,
      };
      await continueReplies(c, [row], launch);
      return {
        ...info(answered),
        answer: answered.lastAnswer,
        resumeRequested: !!answered.resumeRequested,
        reply:
          'Reply saved. Only the original device can pick up an authorised job. No delivery was approved.',
      };
    }
    const pending = read<Pending | undefined>(announced, undefined);
    ensure(
      pending?.id &&
        pending.turn === turn.previous &&
        pending.id === ticketId(b.id) &&
        fresh(pending.at),
      409,
      'Present one decision with ticket, then wait for the next user message.',
    );
    const { ticket: t } = await get(b.id);
    ensure(
      t.rev === pending.rev &&
        pending.sha === t.evidence?.sha &&
        pending.delivery === recipe(t.project).delivery,
      409,
      'The decision changed. Present the ticket again.',
    );
    const kind = pending.kind;
    const matching = !turn.approvalFor || turn.approvalFor === kind;
    const external =
      (kind === 'delivery' || kind === 'land') && pending.delivery !== 'integration' && !intermediate(t);
    const approve =
      matching &&
      turn.decision === (external ? 'publish' : 'approve') &&
      (!pending.manual || external || turn.reviewed);
    if (kind === 'start' || kind === 'batch' || pending.operation) {
      ensure(approve && !turn.reviewed, 409, 'No explicit confirmation for the proposed action.');
      if (kind === 'batch' && pending.batch) {
        const jobs = await Promise.all(
          pending.batch.map(async (before) => {
            const current = (await get(before.id)).ticket;
            ensure(before.rev === current.rev, 409, 'The batch changed. Present it again.');
            runnable(current);
            return current;
          }),
        );
        spend(turn, t);
        const results = await Promise.allSettled(
          jobs.map((job) => start(job, turn, true, false, pending.keepTests)),
        );
        return results.map((r, i) =>
          r.status === 'fulfilled' ? r.value : { id: jobs[i]?.id, error: String(r.reason) },
        );
      }
      spend(turn, t);
      if (kind === 'start' || kind === 'retry')
        return start(t, turn, false, kind === 'retry', pending.keepTests);
      ensure(pending.operation);
      const changed = await maintain(c, t, pending.operation.name, pending.operation.detail);
      if (!isTicket(changed)) return changed;
      return present(changed, turn);
    }
    const delivery = kind === 'delivery',
      plan = kind === 'plan',
      review = kind === 'human-review';
    ensure(
      t.point && (review ? t.state === 'review' && t.point.kind === 'return' : t.point.kind === kind),
      409,
      'The decision changed. Present the ticket again.',
    );
    const mine = t.claim?.device === c.profile.device;
    if (kind === 'request') {
      const decline =
        typeof b.text === 'string' &&
        keyFor(b.text) === turn.hash &&
        /^(?:no|non|refuse|decline)\s*[!.]?$/i.test(b.text);
      ensure((approve && !turn.reviewed) || decline, 409, 'Confirm acceptance or decline explicitly.');
      spend(turn, t);
      return compact(await c.change(t, decline ? 'decline' : 'accept'));
    }
    if (delivery || review) ensure(mine, 403, 'The verified files belong to another device.');
    if (approve && (delivery || plan || review)) {
      ensure(!turn.reviewed || review || delivery, 409, 'Confirm the plan explicitly.');
      if (delivery || review) verifiedWork(t);
      spend(turn, t);
      if (plan) {
        const queued = !mine || t.busy || !canLaunchHere(t.id);
        const next = await c.change(t, 'answer', {
          approve: true,
          text: ui('Plan approved'),
          resume: queued,
        });
        return queued
          ? { ...info(next), resumeOn: t.claim?.label, requested: !!next.resumeRequested }
          : resumeReply(next, turn);
      }
      const { Runner } = await import('./runner.js');
      const next = review
        ? await new Runner(c, t, {}).deliver({
            ok: true,
            sha: t.evidence!.sha,
            text: 'Human review confirmed in conversation.',
          })
        : await new Runner(c, await c.change(t, 'approve', { sha: t.evidence!.sha }), {}).deliver();
      const advanced = await advancePlan(c, next, launch);
      return { ...(await present(next, turn)), ...(advanced ? { next: advanced } : {}) };
    }
    ensure(
      (kind === 'question' && turn.canAnswer) || (!turn.decision && (turn.canStart || turn.canCorrect)),
      409,
      'Approval not recognised. Do not start. Present the decision again if requested.',
    );
    const text = str(b.text, 1500);
    ensure(keyFor(text) === turn.hash, 403, 'Pass the latest reply verbatim, without paraphrasing it.');
    ensure(
      !/^(?:non|no|stop|annule|annuler|cancel|pause)\s*[!.]?$/i.test(text),
      409,
      'Awaiting a decision. No job started.',
    );
    const answer =
      kind === 'question' && /^[1-4]$/.test(text) ? t.point.choices[Number(text) - 1] : text;
    ensure(answer && !(kind !== 'question' && /^[1-4]$/.test(text)), 400, 'Clarify the reply.');
    spend(turn, t);
    if (review) {
      const { Runner } = await import('./runner.js');
      return compact(
        await new Runner(c, t, {}).deliver({ ok: false, sha: t.evidence!.sha, text: answer }),
      );
    }
    const queued = kind === 'question' && (!mine || t.busy || !canLaunchHere(t.id));
    const next = await c.change(t, delivery ? 'correct' : 'answer', {
      text: answer,
      approve: false,
      resume: queued,
    });
    if (queued)
      return {
        ...info(next),
        resumeOn: t.claim?.label,
        requested: !!next.resumeRequested,
        notice: next.resumeRequested
          ? 'Saved. A matching interactive Relais session on the original device can pick up this reply if the original run still permits it. No delivery was approved.'
          : 'Saved. Ask the holder to resume. No work was started.',
      };
    if (!mine) return { ...info(next), resumeOn: t.claim?.label };
    return delivery ? start(next, turn) : resumeReply(next, turn);
  }
  return {
    previewShare,
    agreeShare,
    start,
    latest,
    check,
    consume,
    remember,
    get,
    present,
    observe,
    dispatch,
    respond,
    manage,
    focus,
    group,
  };
}
