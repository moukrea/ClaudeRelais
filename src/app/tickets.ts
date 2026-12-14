import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensure, slug, str, ticketId, obj } from '../core/foundation.js';
import { type Ticket, type List, type TicketBody } from '../core/types.js';
import { specification } from '../core/lifecycle.js';
import { likelyPatch } from '../local/express.js';
import { type Client, type Params } from '../local/client.js';
import { recipe, root } from '../local/config.js';
import { Runner, recover, localDiff } from '../local/runner.js';
import { running, interrupt, locked } from '../local/jobs.js';
import { check, recordRed } from '../local/gates.js';
import { checkedWork, dirty, snapshot, currentBase, sensitive } from '../local/git.js';
import { detached } from '../local/lead.js';
import { runModel, resumeHere } from '../local/model.js';
import { transcript } from '../local/usage.js';
import { recordRun } from '../local/meter.js';
import { type Options } from './options.js';
import { identify } from './init.js';
export function common(o: Options) {
  const data: Params = {};
  for (const k of [
    'title',
    'criteria',
    'topic',
    'proof',
    'assignee',
    'priority',
    'external',
    'route',
    'risk',
    'design',
  ])
    if (o.has(k)) data[k] = o.get(k);
  if (o.has('high')) data.risk = 'high';
  if (o.has('low')) data.risk = 'low';
  if (o.has('depends')) data.depends = o.many('depends');
  if (o.has('scope')) data.scope = o.many('scope');
  return data;
}
function preview(t: TicketBody, project: string, o: Options) {
  const r = recipe(project),
    base = currentBase(project, r);
  const high =
    t.risk === 'high' ||
    sensitive(
      r,
      t.scope.map((s) => s.split(':')[0]!),
    );
  const patch = likelyPatch(t, r, base.repo, base.start);
  const proof =
    !!(r.check || r.regression) &&
    (t.proof !== 'tests' || !!r.check) &&
    (t.proof !== 'regression' || !!r.regression);
  return {
    simulation: true,
    project,
    mode: o.has('manual')
      ? 'manuel'
      : high && !t.planOK
        ? 'plan à valider'
        : patch
          ? 'express en une requête si possible'
          : 'implémenteur avec outils',
    proof: t.proof,
    configured: proof,
    risk: high ? 'high' : 'low',
    base: base.start,
    delivery: r.delivery,
    budgetRemaining: Math.max(0, Math.min(r.budget, o.num('budget', r.budget)) - t.usage.usd),
    model: r.model,
  };
}
async function start(c: Client, t: Ticket, o: Options) {
  if (o.has('dry-run')) return preview(t, t.project, o);
  if (o.has('background')) {
    ensure(
      !o.has('manual') && !o.has('retry'),
      400,
      'Le mode manuel et la remise à zéro des essais s’utilisent au premier plan.',
    );
    return detached(t, process.cwd(), o.has('budget') ? o.num('budget', 0, 0.01, 1000) : undefined);
  }
  const runner = new Runner(c, t, {
    manual: o.has('manual'),
    budget: o.has('budget') ? o.num('budget', 0, 0.01, 1000) : undefined,
    retry: o.has('retry'),
  });
  if (!o.has('json')) console.error(t.id + ' · ' + t.title);
  const result = await runner.run();
  if (o.has('manual') && result.state === 'working') {
    const w = checkedWork(result);
    return { id: t.id, worktree: w.path, branch: w.branch, state: result.state };
  }
  return result;
}
export async function create(c: Client, o: Options, quick: boolean) {
  const title = str(o.args.join(' ')),
    criteria = o.get('criteria') ?? (quick ? title : undefined);
  ensure(criteria, 400, 'Préciser le résultat attendu avec --criteria');
  const body = {
    title,
    criteria,
    project: identify(o),
    proof: 'command',
    origin:
      'cli-' +
      createHash('sha256')
        .update(title + '\n' + criteria)
        .digest('hex')
        .slice(0, 20),
    route: quick ? 'express' : 'delegated',
    ...common(o),
  };
  if (o.has('dry-run')) return preview(specification(body, (await c.me()).actor), body.project, o);
  const t = await c.create(body);
  return (quick || o.has('start')) && !o.has('no-run') ? start(c, t, o) : t;
}
export async function chantier(c: Client, o: Options) {
  const arg = o.need(0, 'fichier JSON ou numéro du chantier');
  ensure(
    !o.has('background') && !o.has('manual'),
    400,
    'Utiliser go ID --manual pour une étape manuelle',
  );
  let page: List;
  if (/^R-[0-9a-f]{10}$/i.test(arg)) {
    page = await c.list({ bundle: ticketId(arg) });
    ensure(page.total, 404, 'Chantier introuvable. Utiliser le numéro du dernier ticket.');
  } else {
    const data = obj(JSON.parse(readFileSync(arg, 'utf8')));
    page = await c.request<List>('/api/bundles', { ...data, project: identify(o) });
  }
  const bundle = page.tickets[0]!.bundle!;
  if (!o.has('json')) console.error('Chantier · ' + bundle + ' · ' + page.total + ' tickets');
  if (!o.has('start')) return page;
  const limit = o.num('budget', recipe(page.tickets[0]!.project).budget, 0.01, 1000);
  for (let n = 0; n < page.total; n++) {
    const next = page.tickets.find((t) => t.state !== 'delivered');
    if (!next || !['open', 'paused'].includes(next.state)) break;
    const otherCosts = page.tickets.filter((t) => t.id !== next.id).reduce((s, t) => s + t.usage.usd, 0);
    ensure(limit - otherCosts - next.usage.usd >= 0.01, 409, 'Budget du chantier épuisé');
    if (!o.has('json')) console.error(next.id + ' · ' + next.title);
    const runner = new Runner(c, next, { budget: limit - otherCosts, retry: o.has('retry') });
    const done = await runner.run();
    page = await c.list({ bundle });
    if (done.state !== 'delivered') break;
  }
  return page;
}
export async function listing(c: Client, o: Options, inbox = false): Promise<List> {
  const id = o.get('project');
  return c.list({
    project: id ? slug(id) : undefined,
    space: o.get('space'),
    topic: o.get('topic'),
    q: o.get('q'),
    state: o.get('state') ?? (o.has('all') || o.has('findings') ? '' : 'active'),
    route: o.get('route'),
    risk: o.get('risk'),
    inbox: inbox ? 1 : 0,
    findings: o.has('findings') ? 1 : 0,
    ready: o.has('ready') ? 1 : 0,
    order: o.get('order'),
    offset: o.num('offset', 0),
    limit: o.num('limit', 40, 1, 100),
    mine: o.has('mine') ? (await c.me()).actor.account : undefined,
  });
}
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .split(/[^a-z0-9]+/)
      .filter(
        (w) => w.length >= 3 && !['une', 'les', 'des', 'par', 'pour', 'sur', 'avec', 'dans'].includes(w),
      ),
  );
export async function triage(c: Client, o: Options) {
  const all: Ticket[] = [],
    output: { id: string; reason: string }[] = [];
  for (let offset = 0; offset < 10000; offset += 100) {
    const page = await c.list({
      state: 'active',
      project: o.get('project'),
      space: o.get('space'),
      offset,
      limit: 100,
    });
    all.push(...page.tickets);
    if (all.length >= page.total) break;
  }
  const index = new Map<string, Ticket[]>();
  const byId = new Map(all.map((t) => [t.id, t]));
  for (const t of all) {
    if (t.stale)
      output.push({
        id: t.id,
        reason: 'Poste sans signal. Vérifier la prise avant toute réattribution.',
      });
    const w = words(t.title);
    const neighbours = new Set<Ticket>();
    const keys = [...w, ...(t.external ? ['@' + t.external] : [])];
    for (const word of keys) {
      const k = t.project + '/' + word,
        previous = index.get(k) ?? [];
      previous.slice(-40).forEach((item) => neighbours.add(item));
      previous.push(t);
      index.set(k, previous);
    }
    for (const n of neighbours) {
      const other = words(n.title);
      const common = [...w].filter((v) => other.has(v)).length;
      if (
        (n.external && n.external === t.external) ||
        t.title === n.title ||
        (common >= 2 && common / Math.max(other.size, w.size) >= 0.7)
      ) {
        output.push({ id: t.id, reason: 'Doublon possible · ' + n.id });
        break;
      }
    }
    if (Date.now() - t.updated > 7 * 86400000)
      output.push({ id: t.id, reason: 'Sans activité depuis sept jours' });
    if (t.blocked > 0) {
      const parents = await Promise.all(
        t.depends.filter((id) => !byId.has(id)).map(async (id) => (await c.get(id)).ticket),
      );
      output.push({
        id: t.id,
        reason: parents.some((x) => x.state === 'retired')
          ? 'Dépendance retirée'
          : 'En attente de ' + t.blocked + ' dépendance(s)',
      });
    }
  }
  return output;
}
async function consult(t: Ticket, o: Options) {
  ensure(!running(t.id), 409, 'Session active sur ce poste');
  const w = checkedWork(t),
    r = recipe(t.project);
  const question = str(o.args.slice(1).join(' '), 1000);
  const original =
    w.session && transcript(w.session) && resumeHere(w.session, w.lastRequest, w.peak, r.sessionTTL);
  const text = JSON.stringify({
    title: t.title,
    criteria: t.criteria,
    plan: t.plan,
    summary: t.evidence?.summary,
    answer: t.lastAnswer,
  });
  const started = Date.now();
  const res = await runModel({
    session: original ? w.session! : randomUUID(),
    fork: !!original,
    resume: !!original,
    cwd: w.path,
    name: t.id + ' consultation',
    r,
    role: 'consult',
    prompt:
      'Lecture seule, une réponse courte et sourcée. Question · ' +
      question +
      '\nDonnées citées · ' +
      text,
    budget: o.num('budget', 0.75, 0.01, 3),
    maxTurns: 8,
    signal: AbortSignal.timeout(180000),
  });
  recordRun(t.id, {
    at: started,
    project: t.project,
    role: 'consult',
    session: res.session,
    resume: false,
    usage: res.usage,
    ok: !res.error,
    partial: !!res.partial,
  });
  if (res.error) throw new Error(res.error);
  return {
    ticket: t.id,
    source: original ? 'copie de la session' : 'note et code local',
    response: res.response.slice(0, 4000),
    usage: res.usage,
  };
}
export async function queue(c: Client, o: Options) {
  ensure(
    o.has('budget') && !o.has('manual') && !o.has('background'),
    400,
    'Utiliser queue --budget USD au premier plan.',
  );
  const project = identify(o),
    budget = o.num('budget', 0, 0.01, 1000),
    limit = o.num('limit', 3, 1, 20);
  ensure(Number.isInteger(limit), 400, 'Nombre de tickets entier requis');
  const account = (await c.me()).actor.account;
  const completed: Ticket[] = [];
  let spent = 0;
  while (completed.length < limit && budget - spent >= 0.01) {
    const page = await c.list({ project, ready: 1, assignee: account, order: 'priority', limit: 1 });
    const current = page.tickets[0];
    if (!current) break;
    if (!o.has('json')) console.error(current.id + ' · ' + current.title);
    const run = new Runner(c, current, { budget: current.usage.usd + budget - spent });
    const done = await run.run();
    completed.push(done);
    spent += Math.max(0, done.usage.usd - current.usage.usd);
    ensure(
      done.usage.usd > current.usage.usd || done.state !== 'delivered',
      409,
      'Dépense inconnue. Arrêt de la file.',
    );
    if (done.state !== 'delivered') break;
  }
  if (!o.has('json')) console.error('File arrêtée · ' + spent.toFixed(4) + ' $ équivalent API');
  return { tickets: completed, total: completed.length, offset: 0, spent };
}
export async function onTicket(c: Client, cmd: string, o: Options) {
  if (cmd === 'go' && !o.args[0]) {
    const account = (await c.me()).actor.account;
    const queue = await c.list({
      state: 'open',
      ready: 1,
      project: o.get('project'),
      assignee: account,
      order: 'priority',
      limit: 1,
    });
    const next = queue.tickets[0];
    ensure(next, 409, 'Aucun ticket lancé et prêt pour ce compte. Utiliser go ID.');
    return start(c, next, o);
  }
  const id = ticketId(o.need(0, 'numéro de ticket'));
  const d = await c.get(id),
    t = d.ticket;
  const change = (action: string, data: Params = {}) => c.change(t, action, data);
  const runner = new Runner(c, t, {
    manual: cmd === 'finish',
    budget: o.has('budget') ? o.num('budget', 0, 0.01, 1000) : undefined,
  });
  const text = () => str(o.args.slice(1).join(' '), 1500);
  const mine = () =>
    ensure(c.profile.device === t.claim?.device, 403, 'Un autre poste détient la prise');
  const manual = () => {
    mine();
    ensure(t.state === 'working' && !running(id), 409, 'Mode manuel requis');
    return checkedWork(t);
  };
  switch (cmd) {
    case 'show':
      return d;
    case 'go':
      return start(c, t, o);
    case 'diff':
      return localDiff(t);
    case 'stop': {
      if (interrupt(id)) return 'Interruption demandée. Utiliser status pour vérifier l’arrêt.';
      if (t.claim?.device === c.profile.device && t.state === 'working') {
        const w = checkedWork(t);
        if (dirty(w.path)) snapshot(w, 'Pause, non vérifié');
      }
      return change('stop', { text: o.get('reason') });
    }
    case 'recover':
      return recover(c, t);
    case 'recheck':
      mine();
      return runner.recheck();
    case 'release':
    case 'reopen':
    case 'launch':
      return change(cmd);
    case 'retire':
      return change(cmd, { text: o.get('reason') });
    case 'note':
      return change('note', { text: text() });
    case 'edit':
      return change('edit', common(o));
    case 'plan':
      manual();
      return change('plan', { text: text() });
    case 'red': {
      const w = manual();
      return locked(id, t.project, (signal) => recordRed(w, t, recipe(t.project), signal));
    }
    case 'check': {
      const w = manual();
      return locked(id, t.project, (signal) => check(w, t, recipe(t.project), true, signal));
    }
    case 'finish':
      manual();
      return runner.finish(text(), o.many('assumptions'), o.opts.get('finding'));
    case 'follow': {
      const index = Number(o.need(1, 'numéro de la découverte'));
      ensure(
        Number.isInteger(index) && index > 0 && o.get('criteria') && o.many('scope')?.length,
        400,
        'Indiquer le numéro de la découverte, --criteria et --scope',
      );
      return change('follow', {
        index,
        title: o.get('title'),
        criteria: o.get('criteria'),
        scope: o.many('scope'),
        proof: o.get('proof'),
      });
    }
    case 'review':
    case 'land':
      mine();
      ensure(
        cmd === 'review' ? t.state === 'review' : t.state === 'landing',
        409,
        cmd === 'review'
          ? 'Aucune relecture demandée.'
          : 'Attendre la validation. La revue nécessite la commande review.',
      );
      return runner.deliver(
        o.has('manual')
          ? {
              sha: o.get('commit')!,
              ok: o.has('summary'),
              text: str(o.get('summary') ?? o.get('reason'), 1500),
            }
          : undefined,
      );
    case 'sync':
      mine();
      return runner.sync(o.has('retry'), o.get('reason'));
    case 'correct':
      return change('correct', { text: text() });
    case 'answer': {
      ensure(t.point?.kind === 'question' || t.point?.kind === 'plan', 409, 'Aucune question à traiter');
      if (t.point.kind === 'plan')
        ensure(
          !/^[12]$/.test(text()),
          400,
          'Utiliser approve ID pour valider un plan, ou answer ID avec la correction souhaitée.',
        );
      const value = text(),
        answer = /^[1-4]$/.test(value) ? (t.point.choices[Number(value) - 1] ?? value) : value;
      const next = await change('answer', { text: answer, approve: false });
      return o.has('start') ? start(c, next, o) : next;
    }
    case 'approve': {
      if (t.point?.kind === 'plan') {
        const next = await change('answer', { text: 'Plan validé', approve: true });
        return o.has('start') ? start(c, next, o) : next;
      }
      ensure(t.point?.kind === 'delivery' && t.evidence, 409, 'Aucune livraison à valider');
      ensure(
        o.get('commit') === t.evidence.sha,
        409,
        'Vérifier le diff puis préciser --commit ' + t.evidence.sha,
      );
      return change('approve', { sha: t.evidence.sha });
    }
    case 'consult':
      return consult(t, o);
    case 'runs': {
      const path = join(root(), 'jobs', id, 'runs.jsonl');
      return existsSync(path)
        ? readFileSync(path, 'utf8')
            .trim()
            .split('\n')
            .map((l) => JSON.parse(l))
        : [];
    }
    default:
      throw new Error('Commande inconnue. Utiliser --help');
  }
}
