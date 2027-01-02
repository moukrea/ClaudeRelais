import { ensure, Fault, list, number, obj, pathSpec, pick, slug, str, ticketId } from './foundation.js';
import {
  active,
  closed,
  efforts,
  emptyUsage,
  runCounts,
  highRiskPath,
  heldFiles,
  inScope,
  intermediate,
  finale,
  joint,
  stages,
  type Condition,
  type Milestone,
  type Actor,
  type Claim,
  type Evidence,
  type Media,
  type TicketBody,
  reportableCheck,
  forgeDecision,
  reportDecision,
  resumes,
  roles,
  ruled,
  type Approval,
  type Usage,
} from './types.js';
type Data = Record<string, unknown>;
const sha = (v: unknown) => {
  const s = str(v, 64);
  ensure(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s), 400, 'Invalid Git commit');
  return s;
};
const uuid = (v: unknown) => {
  const s = str(v, 36);
  ensure(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s));
  return s;
};
/** A model as the `--model` option of Claude Code takes it: an alias, a full name or a provider's identifier. */
const model = (v: unknown) => {
  const s = str(v, 128);
  ensure(/^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/.test(s), 400, 'Invalid model name');
  return s;
};
const moment = (v: unknown) => {
  ensure(
    typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 8.64e15,
    400,
    'Use a time in milliseconds',
  );
  return v;
};
export function specification(b: Data, a: Actor): TicketBody {
  const scope = list(b.scope ?? [], 64, 300).map(pathSpec);
  const priority = Number(pick(String(b.priority ?? 2), ['1', '2', '3'])) as 1 | 2 | 3;
  // A risk the scope gave is not one the person asked for: the scope may
  // still change, and on the plain path the change itself says who reviews.
  const asked = pick(b.risk ?? 'low', ['high', 'low'] as const) === 'high' && b.byScope !== true;
  const depends = list(b.depends ?? [], 16).map(ticketId);
  const conditions: Condition[] = [];
  if (b.conditions !== undefined) {
    ensure(Array.isArray(b.conditions) && b.conditions.length <= 16);
    for (const v of b.conditions) {
      const { id, stage } = obj(v);
      const parent = ticketId(id);
      ensure(
        depends.includes(parent) && !conditions.some((c) => c.id === parent),
        400,
        'Each condition must name a distinct dependency',
      );
      conditions.push({ id: parent, stage: pick(stage, stages) });
    }
  }
  ensure(
    !(b.keepTests === true && b.proof === 'tests'),
    400,
    'Choose command to run existing tests without changing them.',
  );
  // A report ticket ends with a text the person reads. It changes no file, so
  // it has no checks to pass, no diff to review and nothing to chain.
  const report = b.proof === 'report';
  ensure(!report || (!b.bundle && b.keepTests !== true), 400, 'A report ticket stands alone');
  const byScope = !report && !asked && scope.some((s) => highRiskPath(s.split(':')[0]!));
  return {
    title: str(b.title, 180),
    criteria: str(b.criteria, 24000),
    origin: str(b.origin, 200),
    topic: str(b.topic ?? 'General', 100),
    route: report
      ? 'delegated'
      : pick(b.route ?? 'delegated', ['delegated', 'express', 'here'] as const),
    proof: pick(b.proof, ['tests', 'regression', 'command', 'visual', 'report'] as const),
    ...(b.keepTests === true ? { keepTests: true as const } : {}),
    scope,
    risk: !report && (asked || byScope) ? 'high' : 'low',
    ...(byScope ? { byScope: true as const } : {}),
    depends,
    ...(conditions.length ? { conditions } : {}),
    ...(b.uses !== undefined ? { uses: list(b.uses, 6).map(slug) } : {}),
    priority,
    assignee: b.assignee === '*' ? '*' : slug(b.assignee ?? a.account),
    external: str(b.external ?? '', 240, 0),
    ...(b.notBefore ? { notBefore: moment(b.notBefore) } : {}),
    state: 'open',
    started: false,
    usage: emptyUsage(),
    questions: 0,
    attempts: 0,
    reviews: 0,
    ...(b.design ? { design: str(b.design, 4000) } : {}),
    ...(b.bundle ? { bundle: ticketId(b.bundle) } : {}),
    // Left out, the project's own model and effort apply.
    ...(b.model ? { model: model(b.model) } : {}),
    ...(b.effort ? { effort: pick(b.effort, efforts) } : {}),
  };
}
export function proof(t: TicketBody, b: Data, now: number, previous: string[]): Evidence {
  if (t.proof === 'report') {
    const at = sha(b.sha);
    ensure(
      at === sha(b.base) && !list(b.files ?? [], 500, 500).length,
      409,
      'A report ticket changes no file',
    );
    return {
      sha: at,
      base: at,
      files: [],
      gates: [],
      complete: false,
      assumptions: list(b.assumptions ?? [], 8, 400),
      summary: str(b.summary, 4000),
      report: str(b.report, 12000),
      checkedAt: now,
    };
  }
  const files = list(b.files, 500, 500),
    gates = list(b.gates, 16);
  ensure(files.length && gates.length, 409, 'No changes or missing evidence');
  ensure(
    gates.every((g) => g === 'check' || g === 'regression'),
    400,
    'Unknown check',
  );
  // On the plain path the scope is a hint, and the launcher has decided from
  // the diff whether a review is due. The guided path holds the ticket to it.
  // A folder stands for files that the launcher alone has compared with it.
  const beyond = (file: string) =>
    heldFiles(file) === 1 && !previous.includes(file) && !inScope(file, t.scope);
  if (b.high === true || (b.plain !== true && files.some((file) => highRiskPath(file) || beyond(file))))
    t.risk = 'high';
  else if (b.plain === true && t.byScope) t.risk = 'low';
  // The change has now spoken: what it found stays, as on any ticket.
  delete t.byScope;
  if (finale(t)) ensure(gates.includes('regression'), 409, 'A bundle-wide check is required');
  if (joint(t)) ensure(gates.includes('regression'), 409, 'A joint regression check is required');
  if (t.proof === 'regression') ensure(gates.includes('regression'), 409, 'Regression check required');
  if (t.proof === 'tests') ensure(b.red, 409, 'Missing failing test');
  const commit = sha(b.sha),
    base = sha(b.base);
  ensure(commit !== base, 409, 'No changes to deliver');
  if (b.red)
    ensure(b.red !== commit && b.red !== base, 409, 'A separate failing test commit is required');
  const known = list(b.known ?? [], 20, 300);
  const commands = Array.isArray(b.commands)
    ? [...new Set(b.commands.filter(reportableCheck))].slice(0, gates.length)
    : [];
  return {
    sha: commit,
    base,
    files,
    gates,
    ...(b.later === true && !gates.includes('regression') ? { later: true as const } : {}),
    ...(commands.length ? { commands } : {}),
    ...(known.length ? { known } : {}),
    ...(b.plain === true ? { plain: true as const } : {}),
    ...(b.inline === true && t.route === 'express' && !t.calls?.patch && !t.calls?.worker
      ? { inline: true as const }
      : {}),
    complete: b.complete === true,
    assumptions: list(b.assumptions ?? [], finale(t) ? 96 : 8, 400),
    summary: str(b.summary, 4000),
    checkedAt: now,
    ...(joint(t) && Array.isArray(b.peers)
      ? { peers: b.peers.map((item) => ({ project: slug(obj(item).project), sha: sha(obj(item).sha) })) }
      : {}),
    ...(b.red ? { red: sha(b.red) } : {}),
  };
}
/**
 * What becomes of a result whose checks have passed. Returns where an approval
 * comes from when the project lets its checks and its review give it: never
 * from a person, and never for what only a person can judge.
 */
function verify(t: TicketBody, by: Approval) {
  const e = t.evidence!;
  if (t.risk === 'high' && !e.review) {
    t.state = 'review';
    return '';
  }
  if (
    by === 'checks' &&
    !intermediate(t) &&
    !e.approval &&
    !e.assumptions.length &&
    t.proof !== 'visual'
  ) {
    const rule = e.report ? 'report' : e.review ? 'review' : 'checks';
    e.approval = 'auto:' + rule;
    if (e.report) {
      t.delivery = 'Report';
      t.state = 'delivered';
      delete t.claim;
    } else t.state = 'landing';
    return '\n\n' + ruled[rule];
  }
  if (
    !intermediate(t) &&
    !e.approval &&
    (t.risk === 'high' || e.assumptions.length || !e.complete || t.proof === 'visual')
  ) {
    t.state = 'approval';
    t.point = {
      kind: 'delivery',
      text:
        t.proof === 'report'
          ? reportDecision
          : 'Approve commit ' + e.sha.slice(0, 12) + ' after reading the diff and the evidence.',
      choices: ['Approve', 'Correct'],
    };
    return '';
  }
  t.state = 'landing';
  return '';
}
/**
 * A question as it was asked. The history keeps it whole once the answer has
 * replaced it on the ticket: the options left aside, the recommendation and
 * the names of the files it showed.
 */
function asked(text: string, choices: string[], recommendation: string, b: Data) {
  const media = Array.isArray(b.media) ? (b.media as Media[]) : [];
  return [
    text,
    '',
    ...choices.map((choice, k) => k + 1 + '. ' + choice),
    'Recommended: ' + recommendation,
    ...(b.audience ? ['Audience: ' + b.audience] : []),
    ...(media.length ? ['Attached: ' + media.map((m) => m.name).join(', ')] : []),
  ].join('\n');
}
export function addUsage(total: Usage, record: unknown) {
  const b = obj(record);
  for (const key of Object.keys(total) as (keyof Usage)[]) {
    const value = number(b[key] ?? 0, 0, 1e12);
    if (key === 'peak') total.peak = Math.max(total.peak, value);
    else total[key] += value;
  }
}
/** How long the device that published a request watches it before a person is asked. */
const watched = 2 * 3600_000 + 300_000;
/** How long a ticket asked to go on waits for its device before a person is asked again. */
const awaited = 24 * 3600_000;
/** How long a device says that the rest of a delivery takes, two days at most. */
const lasting = (v: unknown) => {
  const seconds = number(v, 1, 172800);
  ensure(Number.isInteger(seconds), 400, 'Number out of range');
  return seconds * 1000;
};
const release = (v: unknown) => {
  const reference = str(v, 100);
  ensure(
    /^[a-zA-Z0-9][a-zA-Z0-9./_+-]*$/.test(reference) && !reference.includes('..'),
    400,
    'Use a release tag, job ID or deployment ID',
  );
  return reference;
};
export function evolve(
  t: TicketBody,
  action: string,
  b: Data,
  a: Actor,
  author: string,
  manager: boolean,
  now = Date.now(),
  previous: string[] = [],
  /** Questions the project lets a ticket ask. */
  limit = 2,
  /** Who approves the deliveries of the project. */
  by: Approval = 'person',
): string {
  const mine = t.claim?.device === a.device;
  // In a browser the person holds the ticket through their account.
  const holder = a.kind === 'web' && t.claim?.account === a.account;
  const owns = manager || author === a.account || mine || holder;
  const held = t.claim?.account === a.account;
  // Taken from the list everyone shares, a ticket is worked on for its author:
  // they may answer too, and the work goes on where it is.
  const theirs = held || (!!t.offered && (manager || author === a.account));
  const ready = () => ensure(t.state === 'open', 409, 'Ticket already claimed or closed');
  const owner = () => ensure(mine, 403, 'Another device owns this claim');
  const allowed = (...states: TicketBody['state'][]) =>
    ensure(states.includes(t.state), 409, 'Action unavailable in this state');
  const invalidate = () => {
    delete t.evidence;
    delete t.point;
    delete t.link;
  };
  // No longer asked to go on, a ticket that stopped waits for a person again.
  const unasked = () => {
    delete t.resumeRequested;
    if (t.state === 'paused') delete t.point?.until;
  };
  const pause = (reason: 'return' | 'machine' | 'pause', text: string) => {
    t.state = 'paused';
    t.point = { kind: reason, text, choices: ['Resume', 'Retire'] };
    return text;
  };
  // A session stopped before its end. A review without a verdict is remembered:
  // the work it was reading is done.
  const halt = (reason: 'return' | 'machine' | 'pause', text: string) => {
    const step = t.state === 'review' || t.state === 'landing' ? t.state : undefined;
    pause(reason, text);
    if (step && t.point) t.point.step = step;
    return text;
  };
  // Taken from the list everyone shares, a ticket returns to it.
  const giveBack = () => {
    if (!t.offered) return;
    t.assignee = '*';
    delete t.offered;
  };
  const start = () => {
    const session = uuid(b.session);
    delete t.resumeRequested;
    t.state = 'working';
    t.started = true;
    t.attempts++;
    t.claim = {
      account: a.account,
      device: a.device,
      label: a.label,
      session,
      since: t.claim?.since ?? now,
      ...(b.watch === true ? { watched: true } : {}),
      ...(b.managed === true ? { managed: true } : {}),
      ...(b.manual === true ? { manual: true } : {}),
    } satisfies Claim;
    t.session = session;
    if (t.bundle) t.stageDevice = a.device;
    invalidate();
  };
  // The tickets not delivered yet that this one is built on, the nearest first:
  // those it starts from, then those whose work it still has.
  const build = () => {
    const on = list(b.on ?? [], 4, 20).map(ticketId);
    if (on.length) t.on = on;
    else delete t.on;
  };
  if (action === 'attest') {
    ensure(manager, 403, 'Only a project manager can attest a release');
    ensure(
      t.state === 'delivered' && !intermediate(t) && t.evidence?.sha === sha(b.sha),
      409,
      'Confirm the delivered commit',
    );
    const stage = pick(b.stage, stages);
    const reference = release(b.reference);
    ensure(
      !t.milestones?.some((m) => m.stage === stage) && !(stage === 'merged' && t.link),
      409,
      'Milestone already recorded',
    );
    (t.milestones ??= []).push({ stage, reference, by: a.account, at: now });
    return stage + ' · ' + reference + ' · ' + t.evidence.sha;
  }
  if (t.point?.kind === 'request') {
    ensure(manager, 403, 'A receiving manager must triage the request');
    ensure(action === 'accept' || action === 'decline', 409, 'Triage the request before starting');
    delete t.point;
    if (action === 'decline') {
      t.state = 'retired';
      t.declined = true;
    }
    return action === 'accept' ? 'Accepted' : 'Declined';
  }
  if (action === 'reopen') {
    ensure(!t.declined, 409, 'Submit a new request');
    ensure(owns, 403);
    allowed('retired');
    t.state = 'open';
    t.started = false;
    giveBack();
    invalidate();
    delete t.planOK;
    return 'Returned to the backlog';
  }
  // A note changes nothing on the ticket: it is kept even once the ticket is closed.
  if (action === 'note') {
    ensure(owns, 403);
    const text = str(b.text, 12000);
    const merging = mine && t.state === 'approval' && t.point?.kind === 'forge';
    const asked =
      mine && t.state === 'paused' && (t.point ? t.point.until !== undefined : !!t.resumeRequested);
    // Its device gives up on the merge, or cannot go on as it was asked to: the
    // ticket waits for a person, with the reason. Or it is at work after the
    // merge, for that long at most.
    if ((merging || asked) && b.stuck === true) {
      const why = text.slice(0, 1600);
      // One that had its answer waited for nothing else.
      const point = (t.point ??= { kind: 'machine', text: '', choices: ['Resume', 'Retire'] });
      // They may have been told of this ticket before, for another reason.
      if (point.text !== why) point.news = Number(b.rev) + 1;
      point.text = why;
      delete point.until;
      delete t.resumeRequested;
    } else if (merging && t.point && b.lasts !== undefined) {
      const until = now + lasting(b.lasts);
      Object.assign(t.point, { text: text.slice(0, 1600), until });
    }
    return text;
  }
  ensure(!closed(t), 409, 'Closed ticket');
  switch (action) {
    case 'edit': {
      ensure(owns, 403);
      allowed('open', 'paused');
      const spec = specification(
        {
          ...t,
          ...b,
          ...(b.risk === 'high' ? { byScope: false } : {}),
          keepTests: t.keepTests || b.keepTests,
          origin: t.origin,
          bundle: t.bundle,
        },
        a,
      );
      if (t.bundle || t.workspacePlan)
        ensure(
          spec.assignee === t.assignee &&
            JSON.stringify(spec.depends) === JSON.stringify(t.depends) &&
            JSON.stringify(spec.conditions) === JSON.stringify(t.conditions) &&
            spec.route === t.route &&
            spec.design === t.design &&
            (!joint(t) || spec.proof === 'regression') &&
            spec.topic === t.topic,
          409,
          'The order, design and assignee of a bundle are fixed',
        );
      if (spec.assignee !== t.assignee)
        ensure(manager && !t.claim, 403, 'Only a manager may reassign an unclaimed ticket');
      // Its place in the list and its assignee may change under a ticket asked
      // to start. What its agent is told may not: that takes a new request.
      const same = (
        [
          'title',
          'criteria',
          'scope',
          'proof',
          'keepTests',
          'risk',
          'byScope',
          'uses',
          'route',
          'design',
          'model',
          'effort',
        ] as const
      ).every((k) => JSON.stringify(spec[k]) === JSON.stringify(t[k]));
      for (const k of [
        'title',
        'criteria',
        'topic',
        'scope',
        'proof',
        'keepTests',
        'risk',
        'byScope',
        'depends',
        'conditions',
        'uses',
        'priority',
        'assignee',
        'external',
        'route',
        'design',
        'model',
        'effort',
        'notBefore',
      ] as const)
        Object.assign(t, { [k]: spec[k] });
      if (!t.depends.length) delete t.waitingOnRequest;
      if (same) return 'Updated without changing the request';
      t.started = false;
      unasked();
      delete t.measureReply;
      delete t.plan;
      delete t.planOK;
      delete t.evidence;
      delete t.link;
      return 'Specification updated';
    }
    case 'launch':
      // A start uses the machine and the quota of whoever takes the ticket:
      // only that person or a manager asks for it. One that was offered to
      // everyone also goes on for its author.
      ensure(
        manager || t.assignee === a.account || (t.state === 'paused' && theirs),
        403,
        'Only its assignee or a manager starts this ticket',
      );
      if (t.state === 'paused') {
        ensure(
          t.assignee === a.account || !t.claim?.manual,
          403,
          'Done by hand, this ticket goes on when its holder says so',
        );
        t.started = true;
        t.resumeRequested = true;
        // Only its device has the work. Once that time has passed, the ticket
        // waits for a person again.
        if (t.point) t.point.until = now + awaited;
        return resumes;
      }
      ensure(a.kind !== 'web', 403, 'The dashboard only has a stopped ticket go on');
      ready();
      t.started = true;
      return 'Start requested';
    case 'hold':
      ensure(owns || t.assignee === a.account, 403);
      // Cut short, answered or asked for again, a ticket goes on by itself
      // until that is withdrawn.
      if (t.state !== 'paused') ready();
      t.started = false;
      unasked();
      return 'Start withdrawn';
    case 'claim':
      ready();
      ensure(t.assignee === '*' || t.assignee === a.account, 403, 'Ticket assigned to another account');
      // Offered to everyone, it now belongs to whoever takes it, until that
      // person gives it back.
      if (t.assignee === '*') {
        t.assignee = a.account;
        t.offered = true;
      }
      start();
      build();
      return 'Claimed on ' + a.label;
    case 'resume': {
      owner();
      allowed('paused');
      // Its device still holds the verified commit whose review or delivery was
      // cut short: only that step is left to do.
      const step = t.point?.step;
      const verified =
        (b.review === true && step === 'review') || (b.landing === true && step === 'landing')
          ? t.evidence
          : undefined;
      delete t.waitingOnRequest;
      start();
      if (verified && step) {
        t.evidence = verified;
        t.state = step;
      }
      return 'Resumed on ' + a.label;
    }
    case 'stop':
      ensure(mine || manager, 403);
      ensure(active(t), 409, 'Ticket inactive');
      return halt('pause', str(b.text ?? 'Pause requested', 400));
    case 'release':
      ensure(mine || manager, 403);
      allowed('paused', 'waiting', 'approval');
      t.state = 'open';
      delete t.claim;
      delete t.resumeRequested;
      delete t.waitingOnRequest;
      delete t.measureReply;
      invalidate();
      delete t.planOK;
      delete t.on;
      t.started = false;
      giveBack();
      return 'Claim released. Save and transfer local changes separately.';
    case 'retire':
      ensure(owns, 403);
      ensure(!active(t), 409, 'Stop the job before retiring it');
      t.state = 'retired';
      delete t.point;
      delete t.claim;
      delete t.resumeRequested;
      delete t.waitingOnRequest;
      delete t.measureReply;
      t.started = false;
      return str(b.text ?? 'Retired', 600);
    case 'answer': {
      ensure(
        t.point?.audience === 'manager'
          ? manager
          : t.point?.audience === 'holder'
            ? theirs
            : owns || held,
        403,
      );
      allowed('waiting');
      const text = str(b.text, 12000);
      if (t.point?.kind === 'plan') {
        t.planOK = b.approve === true;
        if (!t.planOK) delete t.plan;
      }
      t.lastAnswer = text;
      if (t.point?.kind === 'question') t.measureReply = true;
      if (
        b.resume === true &&
        (t.point?.kind === 'question' || (t.point?.kind === 'plan' && b.approve === true)) &&
        theirs
      )
        t.resumeRequested = true;
      t.state = 'paused';
      delete t.point;
      return text;
    }
    case 'approve':
      ensure(owns, 403);
      allowed('approval');
      ensure(t.point?.kind === 'delivery', 409, 'Changes already published');
      ensure(t.evidence && t.evidence.sha === sha(b.sha), 409, 'Review the commit again');
      t.evidence.approval = a.account;
      delete t.point;
      if (t.proof === 'report') {
        // Nothing to integrate: the approved text is the delivery.
        t.delivery = 'Report';
        t.state = 'delivered';
        delete t.claim;
        return 'Approval of the report';
      }
      t.state = 'landing';
      return 'Approval of ' + t.evidence.sha;
    case 'correct': {
      ensure(owns, 403);
      allowed('approval');
      ensure(t.point?.kind === 'delivery', 409, 'Changes already published');
      t.lastAnswer = str(b.text, 12000);
      if (b.resume === true && theirs) t.resumeRequested = true;
      invalidate();
      return pause('pause', t.lastAnswer);
    }
  }
  owner();
  switch (action) {
    case 'session':
      allowed('working');
      t.session = uuid(b.session);
      t.claim!.session = t.session;
      return 'New work session';
    case 'usage':
      addUsage(t.usage, b.usage);
      if (b.role !== undefined) {
        const role = pick(b.role, roles);
        const counts = (t.calls ??= runCounts());
        counts[role]++;
        const spent = emptyUsage();
        addUsage(spent, b.usage);
        const cost = ((t.costs ??= {})[role] ??= { requests: 0, usd: 0 });
        cost.requests += spent.requests;
        cost.usd += spent.usd;
        const waits = number(b.waits ?? 0, 0, spent.requests);
        ensure(Number.isInteger(waits));
        if (waits) cost.waits = (cost.waits ?? 0) + waits;
        if (b.partial === true) counts.partial++;
        // This is a subset of recorded usage. A run can include multiple
        // model requests and implementation work beyond the answer itself.
        if (t.measureReply && role !== 'review' && t.state === 'working') {
          const sample = (t.afterReply ??= { runs: 0, partial: 0, usage: emptyUsage() });
          sample.runs++;
          if (b.partial === true) sample.partial++;
          addUsage(sample.usage, b.usage);
          delete t.measureReply;
        }
      }
      return 'Session usage';
    case 'refresh': {
      // The branch moved under a finished commit. Its device brings the commit
      // up to date and checks it again, in the same step: nobody takes its
      // place meanwhile, and no approval covers the new commit.
      const atOnce = b.work === true;
      if (atOnce) allowed('approval', 'review', 'landing');
      else allowed('approval', 'review');
      ensure(
        !t.link && t.evidence?.sha === sha(b.sha) && (atOnce || !t.evidence.approval),
        409,
        'Commit changed',
      );
      const text = str(b.text, 1600);
      if (!atOnce) return pause('machine', text);
      const { attempts } = t;
      start();
      t.attempts = attempts;
      return text;
    }
    case 'incident':
      ensure(active(t), 409);
      return halt(b.reason === 'return' ? 'return' : 'machine', str(b.text, 1600));
    case 'plan': {
      allowed('working');
      ensure(!t.planOK, 409, 'Plan already approved');
      t.plan = str(b.text, 1600);
      if (t.risk === 'high' || b.high === true) {
        t.risk = 'high';
        if (by === 'checks') {
          t.planOK = true;
          return t.plan + '\n\n' + ruled.plan;
        }
        t.state = 'waiting';
        t.point = { kind: 'plan', text: t.plan, choices: ['Confirm', 'Correct'] };
      }
      return t.plan;
    }
    case 'ask': {
      allowed('working');
      delete t.measureReply;
      const text = str(b.text, 4000),
        choices = list(b.choices, 6, 400),
        recommendation = str(b.recommendation, 600);
      ensure(choices.length >= 2, 400, 'Provide at least two options');
      if (b.audience) pick(b.audience, ['manager', 'holder'] as const);
      const whole = asked(text, choices, recommendation, b);
      if (++t.questions > limit) {
        const stop = 'One question too many. Clarify the ticket. ';
        pause('return', stop + text);
        return stop + whole;
      }
      t.state = 'waiting';
      t.point = {
        kind: 'question',
        text,
        choices,
        recommendation,
        ...(b.audience ? { audience: b.audience as 'manager' | 'holder' } : {}),
        // Checked against the stored attachments before this transition runs.
        ...(Array.isArray(b.media) && b.media.length ? { media: b.media as Media[] } : {}),
      };
      return whole;
    }
    case 'submit':
      allowed('working');
      // The plain path has no plan: the session plans as it works.
      if (b.plain !== true) {
        ensure(t.plan || t.route === 'express', 409, 'Plan required');
        ensure(t.risk !== 'high' || t.planOK, 409, 'Approve the plan before starting');
      }
      t.evidence = proof(t, b, now, previous);
      build();
      if (b.findings) {
        const items = list(b.findings, 5, 400);
        if (items.length) t.findings = [...new Set([...(t.findings ?? []), ...items])].slice(0, 12);
      }
      return t.evidence.summary + verify(t, by);
    case 'pending-review': {
      allowed('review');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit changed');
      t.point = { kind: 'return', text: str(b.text, 700), choices: ['Manual review', 'Stop'] };
      if (t.claim) delete t.claim.watched;
      return t.point.text;
    }
    case 'review': {
      allowed('review');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit changed');
      const text = str(b.text, 1600);
      if (b.ok !== true) {
        t.lastAnswer = text;
        if (++t.reviews > 1) return pause('return', 'Second review rejection. ' + text);
        return pause('pause', 'Review changes requested. ' + text);
      }
      t.evidence.review = text;
      delete t.point;
      return text + verify(t, by);
    }
    case 'published': {
      allowed('landing');
      ensure(!intermediate(t) && t.evidence?.approval, 409, 'Publication approval required');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit changed');
      const link = str(b.link, 500);
      ensure(/^https:\/\/[^ ]+$/.test(link));
      t.link = link;
      t.state = 'approval';
      t.point = {
        kind: 'forge',
        text: forgeDecision,
        choices: ['Check'],
        // Its device merges it. Past this time, the request waits for a person.
        ...(b.auto === true ? { until: now + watched } : {}),
      };
      return link;
    }
    case 'rest': {
      // What is left of this delivery takes nobody's time, and no longer than
      // that: its place goes to the next ticket, and so do its files, unless it
      // waits for that one to land with it.
      allowed('landing');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit changed');
      const text = str(b.text, 1600);
      t.point = {
        kind: 'forge',
        text,
        choices: ['Check'],
        until: now + lasting(b.lasts),
        ...(b.holds === true ? { holds: true as const } : {}),
        ...(b.with === undefined ? {} : { with: ticketId(b.with) }),
      };
      return text;
    }
    case 'revision': {
      allowed('approval');
      ensure(
        t.point?.kind === 'forge' && t.link === b.link && t.evidence?.sha === sha(b.sha),
        409,
        'Merge request changed',
      );
      const note = str(b.text, 1400);
      t.revisions = (t.revisions ?? 0) + 1;
      t.lastAnswer = note;
      invalidate();
      return pause(t.revisions > 2 ? 'return' : 'pause', note);
    }
    case 'merged':
      allowed('approval');
      ensure(t.point?.kind === 'forge' && b.link === t.link, 409);
      break;
    case 'land':
      allowed('landing');
      break;
    default:
      throw new Fault(404, 'Unknown action');
  }
  ensure(t.evidence && t.evidence.sha === sha(b.sha), 409, 'No evidence for this commit');
  ensure(
    t.risk !== 'high' || (t.evidence.review && (intermediate(t) || t.evidence.approval)),
    409,
    'Missing review or approval',
  );
  if (b.stages !== undefined) {
    ensure(manager || by === 'checks', 403, 'Only a project manager can attest a release');
    ensure(Array.isArray(b.stages) && b.stages.length <= 3 && !intermediate(t));
    const marks: Milestone[] = [];
    for (const row of b.stages) {
      const m = obj(row);
      const stage = pick(m.stage, stages);
      ensure(
        !marks.some((x) => x.stage === stage) && !(stage === 'merged' && t.link),
        409,
        'Milestone already recorded',
      );
      marks.push({ stage, reference: release(m.reference), by: a.account, at: now, auto: true });
    }
    if (marks.length) t.milestones = marks;
  }
  t.delivery = str(b.delivery, 500);
  t.state = 'delivered';
  delete t.claim;
  delete t.point;
  return t.delivery + ' · ' + t.evidence.sha;
}
