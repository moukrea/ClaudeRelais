import { ensure, Fault, list, number, obj, pathSpec, pick, slug, str, ticketId } from './foundation.js';
import {
  active,
  closed,
  emptyUsage,
  runCounts,
  highRiskPath,
  inScope,
  intermediate,
  finale,
  type Actor,
  type Claim,
  type Evidence,
  type TicketBody,
  type Usage,
} from './types.js';
type Data = Record<string, unknown>;
const sha = (v: unknown) => {
  const s = str(v, 64);
  ensure(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s), 400, 'Commit Git invalide');
  return s;
};
const uuid = (v: unknown) => {
  const s = str(v, 36);
  ensure(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s));
  return s;
};
export function specification(b: Data, a: Actor): TicketBody {
  const scope = list(b.scope ?? [], 32, 300).map(pathSpec);
  const priority = Number(pick(String(b.priority ?? 2), ['1', '2', '3'])) as 1 | 2 | 3;
  const risk = pick(b.risk ?? 'low', ['high', 'low'] as const);
  return {
    title: str(b.title, 180),
    criteria: str(b.criteria, 3000),
    origin: str(b.origin, 200),
    topic: str(b.topic ?? 'Général', 100),
    route: pick(b.route ?? 'delegated', ['delegated', 'express'] as const),
    proof: pick(b.proof, ['tests', 'regression', 'command', 'visual'] as const),
    scope,
    risk: !scope.length || scope.some((s) => highRiskPath(s.split(':')[0]!)) ? 'high' : risk,
    depends: list(b.depends ?? [], 16).map(ticketId),
    priority,
    assignee: b.assignee === '*' ? '*' : slug(b.assignee ?? a.account),
    external: str(b.external ?? '', 240, 0),
    state: 'open',
    started: false,
    usage: emptyUsage(),
    questions: 0,
    attempts: 0,
    reviews: 0,
    ...(b.design ? { design: str(b.design, 4000) } : {}),
    ...(b.bundle ? { bundle: ticketId(b.bundle) } : {}),
  };
}
export function proof(t: TicketBody, b: Data, now: number, previous: string[]): Evidence {
  const files = list(b.files, 500, 500),
    gates = list(b.gates, 16);
  ensure(files.length && gates.length, 409, 'Aucun changement ou preuve manquante');
  ensure(
    gates.every((g) => g === 'check' || g === 'regression'),
    400,
    'Preuve inconnue',
  );
  if (
    b.high === true ||
    files.some((file) => highRiskPath(file) || (!previous.includes(file) && !inScope(file, t.scope)))
  )
    t.risk = 'high';
  if (finale(t)) ensure(gates.includes('regression'), 409, 'Preuve d’ensemble requise');
  if (t.proof === 'regression') ensure(gates.includes('regression'), 409, 'Non-régression requise');
  if (t.proof === 'tests') ensure(b.red, 409, 'Test rouge manquant');
  const commit = sha(b.sha),
    base = sha(b.base);
  ensure(commit !== base, 409, 'Aucun changement à livrer');
  if (b.red) ensure(b.red !== commit && b.red !== base, 409, 'Commit du test rouge distinct requis');
  return {
    sha: commit,
    base,
    files,
    gates,
    complete: b.complete === true,
    assumptions: list(b.assumptions ?? [], finale(t) ? 96 : 8, 400),
    summary: str(b.summary, 2000),
    checkedAt: now,
    ...(b.red ? { red: sha(b.red) } : {}),
  };
}
function verify(t: TicketBody) {
  const e = t.evidence!;
  if (t.risk === 'high' && !e.review) {
    t.state = 'review';
    return;
  }
  if (
    !intermediate(t) &&
    !e.approval &&
    (t.risk === 'high' || e.assumptions.length || !e.complete || t.proof === 'visual')
  ) {
    t.state = 'approval';
    t.point = {
      kind: 'delivery',
      text: 'Valider le commit ' + e.sha.slice(0, 12) + ' après lecture du diff et des preuves.',
      choices: ['Approuver', 'Corriger'],
    };
    return;
  }
  t.state = 'landing';
}
export function addUsage(total: Usage, record: unknown) {
  const b = obj(record);
  for (const key of Object.keys(total) as (keyof Usage)[]) {
    const value = number(b[key] ?? 0, 0, 1e12);
    if (key === 'peak') total.peak = Math.max(total.peak, value);
    else total[key] += value;
  }
}
export function evolve(
  t: TicketBody,
  action: string,
  b: Data,
  a: Actor,
  author: string,
  manager: boolean,
  now = Date.now(),
  previous: string[] = [],
): string {
  const mine = t.claim?.device === a.device;
  const owns = manager || author === a.account || mine;
  const ready = () => ensure(t.state === 'open', 409, 'Ticket déjà pris ou fermé');
  const owner = () => ensure(mine, 403, 'Prise détenue par un autre poste');
  const allowed = (...states: TicketBody['state'][]) =>
    ensure(states.includes(t.state), 409, 'Action impossible dans cet état');
  const invalidate = () => {
    delete t.evidence;
    delete t.point;
    delete t.link;
  };
  const pause = (reason: 'return' | 'machine' | 'pause', text: string) => {
    t.state = 'paused';
    t.point = { kind: reason, text, choices: ['Reprendre', 'Retirer'] };
    return text;
  };
  const start = () => {
    const session = uuid(b.session);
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
    } satisfies Claim;
    t.session = session;
    if (t.bundle) t.stageDevice = a.device;
    invalidate();
  };
  if (action === 'reopen') {
    ensure(owns, 403);
    allowed('retired');
    t.state = 'open';
    t.started = false;
    invalidate();
    delete t.planOK;
    return 'Remis au backlog';
  }
  ensure(!closed(t), 409, 'Ticket fermé');
  switch (action) {
    case 'edit': {
      ensure(owns, 403);
      allowed('open', 'paused');
      const spec = specification({ ...t, ...b, origin: t.origin, bundle: t.bundle }, a);
      if (t.bundle)
        ensure(
          spec.assignee === t.assignee &&
            JSON.stringify(spec.depends) === JSON.stringify(t.depends) &&
            spec.route === t.route &&
            spec.design === t.design &&
            spec.topic === t.topic,
          409,
          'L’ordre, la conception et le destinataire du chantier sont fixes',
        );
      if (spec.assignee !== t.assignee)
        ensure(manager && !t.claim, 403, 'Réaffectation réservée au responsable avant prise');
      for (const k of [
        'title',
        'criteria',
        'topic',
        'scope',
        'proof',
        'risk',
        'depends',
        'priority',
        'assignee',
        'external',
        'route',
        'design',
      ] as const)
        Object.assign(t, { [k]: spec[k] });
      t.started = false;
      delete t.plan;
      delete t.planOK;
      delete t.evidence;
      delete t.link;
      return 'Spécification mise à jour';
    }
    case 'launch':
      ensure(owns, 403);
      ready();
      t.started = true;
      return 'Lancement demandé';
    case 'claim':
      ready();
      ensure(t.assignee === '*' || t.assignee === a.account, 403, 'Ticket réservé à un autre compte');
      start();
      return 'Prise sur ' + a.label;
    case 'resume':
      owner();
      allowed('paused');
      start();
      return 'Reprise sur ' + a.label;
    case 'stop':
      ensure(mine || manager, 403);
      ensure(active(t), 409, 'Ticket inactif');
      return pause('pause', str(b.text ?? 'Pause demandée', 400));
    case 'release':
      ensure(mine || manager, 403);
      allowed('paused', 'waiting', 'approval');
      t.state = 'open';
      delete t.claim;
      invalidate();
      delete t.planOK;
      t.started = false;
      return 'Prise rendue. Conserver et transférer séparément les changements locaux.';
    case 'retire':
      ensure(owns, 403);
      ensure(!active(t), 409, 'Arrêter le travail avant retrait');
      t.state = 'retired';
      delete t.point;
      delete t.claim;
      t.started = false;
      return str(b.text ?? 'Retiré', 600);
    case 'answer': {
      ensure(owns, 403);
      allowed('waiting');
      const text = str(b.text, 1500);
      if (t.point?.kind === 'plan') {
        t.planOK = b.approve === true;
        if (!t.planOK) delete t.plan;
      }
      t.lastAnswer = text;
      t.state = 'paused';
      delete t.point;
      return text;
    }
    case 'approve':
      ensure(owns, 403);
      allowed('approval');
      ensure(t.point?.kind === 'delivery', 409, 'Livraison déjà publiée');
      ensure(t.evidence && t.evidence.sha === sha(b.sha), 409, 'Commit à relire');
      t.evidence.approval = a.account;
      delete t.point;
      t.state = 'landing';
      return 'Validation de ' + t.evidence.sha;
    case 'correct': {
      ensure(owns, 403);
      allowed('approval');
      ensure(t.point?.kind === 'delivery', 409, 'Livraison déjà publiée');
      t.lastAnswer = str(b.text, 1500);
      invalidate();
      return pause('pause', t.lastAnswer);
    }
    case 'note':
      ensure(owns, 403);
      return str(b.text, 2000);
  }
  owner();
  switch (action) {
    case 'session':
      allowed('working');
      t.session = uuid(b.session);
      t.claim!.session = t.session;
      return 'Nouvelle session de travail';
    case 'usage':
      addUsage(t.usage, b.usage);
      if (b.role !== undefined) {
        const role = pick(b.role, ['patch', 'worker', 'plan', 'review'] as const);
        const counts = (t.calls ??= runCounts());
        counts[role]++;
        if (b.partial === true) counts.partial++;
      }
      return 'Mesure de session';
    case 'incident':
      ensure(active(t), 409);
      return pause(b.reason === 'return' ? 'return' : 'machine', str(b.text, 1600));
    case 'plan': {
      allowed('working');
      ensure(!t.planOK, 409, 'Plan déjà accepté');
      t.plan = str(b.text, 1600);
      if (t.risk === 'high' || b.high === true) {
        t.risk = 'high';
        t.state = 'waiting';
        t.point = { kind: 'plan', text: t.plan, choices: ['Valider', 'Corriger'] };
      }
      return t.plan;
    }
    case 'ask': {
      allowed('working');
      const text = str(b.text, 700),
        choices = list(b.choices, 4, 125),
        recommendation = str(b.recommendation, 250);
      ensure(choices.length >= 2, 400, 'Au moins deux options requises');
      if (++t.questions > 2) return pause('return', 'Troisième question. Préciser le ticket. ' + text);
      t.state = 'waiting';
      t.point = { kind: 'question', text, choices, recommendation };
      return text;
    }
    case 'submit':
      allowed('working');
      ensure(t.plan || t.route === 'express', 409, 'Plan requis');
      ensure(t.risk !== 'high' || t.planOK, 409, 'Plan à valider avant le travail');
      t.evidence = proof(t, b, now, previous);
      if (b.findings) {
        const items = list(b.findings, 5, 400);
        if (items.length) t.findings = [...new Set([...(t.findings ?? []), ...items])].slice(0, 12);
      }
      verify(t);
      return t.evidence.summary;
    case 'pending-review': {
      allowed('review');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit modifié');
      t.point = { kind: 'return', text: str(b.text, 700), choices: ['Relecture humaine', 'Arrêter'] };
      if (t.claim) delete t.claim.watched;
      return t.point.text;
    }
    case 'review': {
      allowed('review');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit modifié');
      const text = str(b.text, 1600);
      if (b.ok !== true) {
        t.lastAnswer = text;
        if (++t.reviews > 1) return pause('return', 'Deuxième refus de la revue. ' + text);
        return pause('pause', 'Correction de revue demandée. ' + text);
      }
      t.evidence.review = text;
      delete t.point;
      verify(t);
      return text;
    }
    case 'published': {
      allowed('landing');
      ensure(!intermediate(t) && t.evidence?.approval, 409, 'Accord de publication requis');
      ensure(t.evidence && sha(b.sha) === t.evidence.sha, 409, 'Commit modifié');
      const link = str(b.link, 500);
      ensure(/^https:\/\/[^ ]+$/.test(link));
      t.link = link;
      t.state = 'approval';
      t.point = { kind: 'forge', text: 'Vérifier la fusion sur la forge', choices: ['Vérifier'] };
      return link;
    }
    case 'revision': {
      allowed('approval');
      ensure(
        t.point?.kind === 'forge' && t.link === b.link && t.evidence?.sha === sha(b.sha),
        409,
        'Demande de fusion modifiée',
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
      throw new Fault(404, 'Action inconnue');
  }
  ensure(t.evidence && t.evidence.sha === sha(b.sha), 409, 'Livraison sans preuve sur ce commit');
  ensure(
    t.risk !== 'high' || (t.evidence.review && (intermediate(t) || t.evidence.approval)),
    409,
    'Revue ou accord manquant',
  );
  t.delivery = str(b.delivery, 500);
  t.state = 'delivered';
  delete t.claim;
  delete t.point;
  return t.delivery + ' · ' + t.evidence.sha;
}
