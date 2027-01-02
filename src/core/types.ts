export type Role = 'reader' | 'member' | 'manager';
export type Actor = {
  account: string;
  admin: boolean;
  label: string;
  device: string;
  kind: 'device' | 'web';
  expires: number;
};
export type Project = {
  id: string;
  name: string;
  summary: string;
  spaces: string[];
  role: Role;
  /** Tickets this project may run at once. */
  parallel: number;
  /** Questions a ticket may ask before it is paused for a rewrite. */
  questions: number;
  /** Who approves its deliveries. */
  approval: Approval;
};
/** A person, or the checks and the review of the project. */
export type Approval = 'person' | 'checks';
export type Me = { actor: Actor; projects: Project[] };
export type Totals = {
  total: number;
  inbox: number;
  delivered: number;
  retired: number;
  active: number;
};
export type ProjectSummary = Project & { counts: Totals };
export type Dashboard = {
  cursor?: string;
  actor: Actor;
  projects: ProjectSummary[];
  source: 'local' | 'demo' | 'shared';
  deviceUsage?: boolean;
  /** Decisions are closed to browser sessions on this service. */
  readOnly?: true;
  /** The administrator paused every launch and resumption. */
  paused?: true;
};
export type DeviceUsage = {
  tokens: number;
  requests: number;
  chat: number;
  implementation: number;
  review: number;
  consultation: number;
  live: boolean;
  partial: boolean;
};
export type State =
  | 'open'
  | 'working'
  | 'paused'
  | 'waiting'
  | 'review'
  | 'approval'
  | 'landing'
  | 'delivered'
  | 'retired';
export type Reason =
  | 'plan'
  | 'question'
  | 'machine'
  | 'return'
  | 'delivery'
  | 'pause'
  | 'forge'
  | 'request';
export type WorkspacePlan = { id: string; space: string; position: number; size: number };
export type InterfaceCard = {
  provider: string;
  consumer: string;
  space: string;
  contract: string;
  requests: boolean;
  version: number;
};
export type Peer = { project: string; sha: string };
export const stages = ['merged', 'published', 'deployed'] as const;
export type Stage = (typeof stages)[number];
export type Condition = { id: string; stage: Stage };
export type Milestone = {
  stage: Stage;
  reference: string;
  by: string;
  at: number;
  /** Recorded by Relais, which took the step itself. */
  auto?: true;
};
export const stageName = (stage: Stage, fr: boolean) =>
  ({
    merged: fr ? 'Fusion' : 'Merge',
    published: fr ? 'Publication' : 'Release',
    deployed: fr ? 'Déploiement' : 'Deployment',
  })[stage];
export const joint = (t: Pick<TicketBody, 'workspacePlan'>) =>
  !!t.workspacePlan && t.workspacePlan.position === t.workspacePlan.size;
export type Proof = 'command' | 'tests' | 'regression' | 'visual' | 'report';
export type Claim = {
  account: string;
  label: string;
  device: string;
  session: string;
  since: number;
  watched?: boolean;
  managed?: boolean;
  /** Done by a person or their conversation: it takes no place of an agent. */
  manual?: boolean;
};
/** An image or a sound shown with a question. Its bytes are read apart. */
export type Media = { n: number; type: string; name: string; size: number };
export type Point = {
  kind: Reason;
  /** The step a pause interrupted, when only that step is left to do. */
  step?: 'review' | 'landing';
  text: string;
  choices: string[];
  recommendation?: string;
  audience?: 'manager' | 'holder';
  media?: Media[];
  /** Until this time a device looks after it and no person is asked. */
  until?: number;
  /** The revision of the note that gave another reason: unlike others, it is news. */
  news?: number;
  /** It waits for the next ticket, to land with it, and keeps its files until then. */
  holds?: true;
  /** The ticket whose delivery brings this one along. */
  with?: string;
};
export type Signal = {
  id: string;
  project: string;
  topic: string;
  title: string;
  rev: number;
  revision: number;
  updated: number;
  kind: Reason | 'ready' | 'blocked' | 'answered' | 'delivered';
  resume: number;
  question?: Question;
};
/** Only returned to a device allowed to answer. No session or device secret. */
export type Question = Pick<Point, 'text' | 'choices' | 'recommendation' | 'audience' | 'media'> & {
  owner: string;
  machine: string;
  own: boolean;
  managed: boolean;
};
export type Attention = {
  cursor: string;
  rows?: Signal[];
  projects?: string[];
  more?: boolean;
  observedAt?: number;
  /** When to ask again without the cursor: something then waits for a person. */
  next?: number;
};
export type Usage = {
  requests: number;
  input: number;
  output: number;
  read: number;
  write5: number;
  write60: number;
  peak: number;
  usd: number;
  seconds: number;
};
export const emptyUsage = (): Usage => ({
  requests: 0,
  input: 0,
  output: 0,
  read: 0,
  write5: 0,
  write60: 0,
  peak: 0,
  usd: 0,
  seconds: 0,
});
/** What a session of a ticket was opened for. */
export const roles = ['patch', 'worker', 'plan', 'review'] as const;
/** `waits`: the requests among them that only kept the cache during a command. */
export type Costs = Partial<
  Record<(typeof roles)[number], { requests: number; usd: number; waits?: number }>
>;
export const runCounts = () => ({ patch: 0, worker: 0, plan: 0, review: 0, partial: 0 });
// Only exact, public command names may appear in shared evidence. Recipe
// arguments, paths, environment variables and shell scripts stay on the runner.
export const reportableCheck = (v: unknown): v is string =>
  typeof v === 'string' &&
  [
    'node --test',
    'npm test',
    'npm run test',
    'pnpm test',
    'yarn test',
    'bun test',
    'pytest',
    'python -m pytest',
    'python3 -m pytest',
    'cargo test',
    'go test ./...',
    'make test',
    'swift test',
    'dotnet test',
  ].includes(v);
export type Evidence = {
  sha: string;
  base: string;
  summary: string;
  checkedAt: number;
  gates: string[];
  /** The full check is still to come, once for this ticket and those built on it. */
  later?: true;
  commands?: string[];
  /** Failures the base already had, so not of this ticket. */
  known?: string[];
  /** Worked without a plan, its scope taken as a hint. */
  plain?: true;
  inline?: true;
  files: string[];
  complete: boolean;
  assumptions: string[];
  red?: string;
  review?: string;
  approval?: string;
  peers?: Peer[];
  /** The written result of a ticket that changes no file. */
  report?: string;
};
/** How hard a session thinks, as Claude Code names it. */
export const efforts = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof efforts)[number];
export type TicketBody = {
  title: string;
  criteria: string;
  origin: string;
  topic: string;
  scope: string[];
  route: 'express' | 'delegated' | 'here';
  proof: Proof;
  keepTests?: true;
  /** The tickets not delivered yet that this one was built on, the nearest first. */
  on?: string[];
  risk: 'low' | 'high';
  // The risk comes from a path the scope names, not from a request.
  byScope?: true;
  depends: string[];
  conditions?: Condition[];
  milestones?: Milestone[];
  uses?: string[];
  workspacePlan?: WorkspacePlan;
  waitingOnRequest?: true;
  declined?: true;
  assignee: string;
  /** Taken from the list everyone shares. It returns there when it is given back. */
  offered?: true;
  external: string;
  /** Ready from this time on, in milliseconds. */
  notBefore?: number;
  priority: 1 | 2 | 3;
  state: State;
  started: boolean;
  calls?: ReturnType<typeof runCounts>;
  /** What each role has cost, for the runs counted since this is recorded. */
  costs?: Costs;
  plan?: string;
  planOK?: boolean;
  findings?: string[];
  claim?: Claim;
  point?: Point;
  evidence?: Evidence;
  usage: Usage;
  questions: number;
  measureReply?: true;
  afterReply?: { runs: number; partial: number; usage: Usage };
  attempts: number;
  reviews: number;
  revisions?: number;
  lastAnswer?: string;
  resumeRequested?: true;
  delivery?: string;
  link?: string;
  session?: string;
  bundle?: string;
  step?: number;
  steps?: number;
  stageDevice?: string;
  design?: string;
  /** The model and effort of this ticket's sessions, when they differ from the project's. */
  model?: string;
  effort?: Effort;
};
export type Ticket = TicketBody & {
  id: string;
  project: string;
  author: string;
  created: number;
  updated: number;
  rev: number;
  ready: boolean;
  blocked: number;
  hidden: number;
  outside?: ('pending' | 'accepted' | 'delivered' | 'withdrawn')[];
  needsAccess?: true;
  withdrawn?: true;
  busy: boolean;
  /** On an open ticket, one that an agent works on now and that names the same files. */
  overlap?: string | null;
  lastSeen?: number;
  stale?: boolean;
};
export type EventRow = {
  rev: number;
  at: number;
  actor: string;
  device: string;
  action: string;
  detail: string;
};
/** A file a person joined to the history entry `rev`. */
export type Joined = Media & { rev: number };
export type Detail = {
  ticket: Ticket;
  events: EventRow[];
  files?: Joined[];
  followups?: Record<number, string>;
};
export type CoordinationCost = {
  questions: number;
  waiting: number;
  returned: number;
  deliveredWithQuestion: number;
  projectRequests: number;
  workspaceSteps: number;
  replyRuns: number;
  replyPartial: number;
  replyRequests: number;
  replyTokens: number;
  replyCacheReads: number;
  replyUsd: number;
};
export type CostRow = {
  project: string;
  route: TicketBody['route'];
  total: number;
  measured: number;
  delivered: number;
  inline: number;
  tried: number;
  fallback: number;
  single: number;
  partial: number;
  coordination?: CoordinationCost;
  usage: Usage;
};
export type List = {
  tickets: Ticket[];
  total: number;
  offset: number;
  counts: Record<string, number>;
  /** Where the next page starts, when there is one. */
  next?: string;
};
export const closed = (t: Pick<Ticket, 'state'>) => ['delivered', 'retired'].includes(t.state);
export const intermediate = (t: Pick<TicketBody, 'step' | 'steps'>) => !!t.step && t.step !== t.steps;
export const finale = (t: Pick<TicketBody, 'step' | 'steps'>) => !!t.step && t.step === t.steps;
export const active = (t: Pick<Ticket, 'state'>) => ['working', 'review', 'landing'].includes(t.state);
export const highRiskPath = (file: string) =>
  /(^|\/)(\.github|\.gitlab|\.circleci|\.claude|\.husky|\.vscode|\.devcontainer|ci|deploy(?:ments?)?|infra|terraform|k8s|migrations?|auth|secrets?|security)(\/|$)|(^|\/)(Dockerfile[^/]*|Jenkinsfile|Makefile|Procfile|\.gitlab-ci\.ya?ml|\.npmrc|\.gitattributes|package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.(toml|lock)|go\.(mod|sum)|pyproject\.toml|requirements[^/]*\.txt|wrangler\..+|.*\.(tf|pem|key))$/i.test(
    file,
  );
// Past what a store keeps, a folder stands for the files it holds: "pages/ (812)".
export const heldFiles = (name: string) => Number(/\/ \((\d+)\)$/.exec(name)?.[1] ?? 1);
export function inScope(file: string, scope: string[]) {
  return scope.some((p) => {
    const base = p.replace(/:\d+(-\d+)?$/, '').replace(/\/$/, '');
    return file === base || file.startsWith(base + '/');
  });
}
export const stateLabels: Record<State, string> = {
  open: 'Open',
  working: 'In progress',
  paused: 'Paused',
  waiting: 'Needs a reply',
  review: 'In review',
  approval: 'Needs approval',
  landing: 'Landing',
  delivered: 'Delivered',
  retired: 'Retired',
};
export const roleLabels: Record<Role, string> = {
  reader: 'Reader',
  member: 'Member',
  manager: 'Manager',
};
export const proofLabels: Record<Proof, string> = {
  command: 'Command',
  tests: 'Red then green',
  regression: 'Regression test',
  visual: 'Visual check',
  report: 'Written report',
};
export const reasonLabels: Record<Reason, string> = {
  request: 'Project request',
  plan: 'Plan',
  question: 'Question',
  machine: 'Incident',
  return: 'Feedback',
  delivery: 'Delivery',
  pause: 'Paused',
  forge: 'Merge',
};

export const stateLabelsFr: Record<State, string> = {
  open: 'Ouvert',
  working: 'En cours',
  paused: 'En pause',
  waiting: 'À répondre',
  review: 'En revue',
  approval: 'À valider',
  landing: 'En livraison',
  delivered: 'Livré',
  retired: 'Retiré',
};
export const roleLabelsFr: Record<Role, string> = {
  reader: 'Lecture',
  member: 'Membre',
  manager: 'Responsable',
};
export const proofLabelsFr: Record<Proof, string> = {
  command: 'Commande',
  tests: 'Test rouge puis vert',
  regression: 'Non-régression',
  visual: 'Constat visuel',
  report: 'Rapport écrit',
};
export const reasonLabelsFr: Record<Reason, string> = {
  request: 'Demande de projet',
  plan: 'Plan',
  question: 'Question',
  machine: 'Incident',
  return: 'Retour',
  delivery: 'Livraison',
  pause: 'Pause',
  forge: 'Fusion',
};

/** Written in the history, and kept as `auto:…` on the evidence, when the
 * project lets its checks and its review approve. */
export const ruled = {
  checks: 'Approved by the rule of the project: the checks have passed.',
  review: 'Approved by the rule of the project: the review found nothing to fix.',
  report: 'Approved by the rule of the project: a report waits for no one.',
  plan: 'Plan accepted by the rule of the project.',
} as const;
const ruledFr: Record<string, string> = {
  [ruled.checks]: 'Validé par la règle du projet : les contrôles sont passés.',
  [ruled.review]: 'Validé par la règle du projet : la relecture n’a rien trouvé à corriger.',
  [ruled.report]: 'Validé par la règle du projet : un rapport n’attend personne.',
  [ruled.plan]: 'Plan accepté par la règle du projet.',
};
/** Who approved a delivery: an account, or the rule of the project. */
export const approver = (approval: string, fr: boolean) => {
  const text = approval.startsWith('auto:') && ruled[approval.slice(5) as keyof typeof ruled];
  return text ? (fr ? ruledFr[text]! : text) : approval;
};
export const reportDecision = 'Approve the report after reading it.';
export const forgeDecision = 'Check the merge on the Git host';
/** What a launch leaves in the history of a ticket that had stopped. */
export const resumes = 'Resumption requested';
/** Said by the device that deploys a delivery once it is merged. */
export const deploys = 'Merged. Deployment under way.';
/** Said by the device that leaves a delivery to another ticket, then once that
 * one takes it along. */
const chained: Record<string, string> = {
  'Ready. It lands together with another ticket that changes the same files.':
    'Prêt. Il sera livré avec un autre ticket qui touche les mêmes fichiers.',
  'On its way with another ticket, which holds its work.':
    'En cours de livraison avec un autre ticket, qui contient son travail.',
};
/** Localise system decisions only. Free-form choices and notes belong to the author. */
export function decisionText(p: Point, lang: 'fr' | 'en'): Point {
  if (p.kind === 'question') return p;
  const fr = lang === 'fr';
  const choices: Record<Exclude<Reason, 'question'>, [string[], string[]]> = {
    request: [
      ['Accept', 'Decline'],
      ['Accepter', 'Refuser'],
    ],
    delivery: [
      ['Approve', 'Correct'],
      ['Approuver', 'Corriger'],
    ],
    plan: [
      ['Confirm', 'Correct'],
      ['Valider', 'Corriger'],
    ],
    machine: [
      ['Resume', 'Retire'],
      ['Reprendre', 'Retirer'],
    ],
    pause: [
      ['Resume', 'Retire'],
      ['Reprendre', 'Retirer'],
    ],
    return: [
      ['Resume', 'Retire'],
      ['Reprendre', 'Retirer'],
    ],
    forge: [['Check'], ['Vérifier']],
  };
  if (p.kind === 'return' && ['Manual review', 'Relecture humaine'].includes(p.choices[0] ?? ''))
    choices.return = [
      ['Manual review', 'Stop'],
      ['Relecture humaine', 'Arrêter'],
    ];
  let text = p.text;
  const sha = text.match(
    /^(?:Approve commit |Valider le commit )([0-9a-f]{12}) (?:after reading the diff and the evidence|après lecture du diff et des preuves)\.$/,
  )?.[1];
  if (sha && p.kind === 'delivery')
    text = fr
      ? 'Valider le commit ' + sha + ' après lecture du diff et des preuves.'
      : 'Approve commit ' + sha + ' after reading the diff and the evidence.';
  if (p.kind === 'delivery' && (text === reportDecision || text === 'Valider le rapport après lecture.'))
    text = fr ? 'Valider le rapport après lecture.' : reportDecision;
  // Any other text is what stopped the merge, as the device met it.
  if (p.kind === 'forge') {
    const busy = (p.until ?? 0) > Date.now();
    if (text === forgeDecision)
      text = busy
        ? fr
          ? 'Relais fusionne dès que les contrôles de la forge sont passés'
          : 'Relais merges once the checks of the Git host have passed'
        : fr
          ? 'Vérifier la fusion sur la forge'
          : forgeDecision;
    else if (text === deploys)
      text = busy
        ? fr
          ? 'Fusionné. Déploiement en cours.'
          : deploys
        : fr
          ? 'Fusionné. Vérifier le déploiement.'
          : 'Merged. Check its deployment.';
    else if (fr) text = chained[text] ?? text;
  }
  return { ...p, text, choices: choices[p.kind][fr ? 1 : 0] };
}

const events: Record<string, [string, string]> = {
  accept: ['Demande acceptée', 'Request accepted'],
  decline: ['Demande refusée', 'Request declined'],
  request: ['Demande envoyée', 'Request sent'],
  attest: ['Étape attestée', 'Milestone attested'],
  migrate: ['Historique importé', 'History imported'],
  create: ['Création', 'Created'],
  launch: ['Lancement', 'Launched'],
  hold: ['Lancement retiré', 'Start withdrawn'],
  claim: ['Prise', 'Claimed'],
  edit: ['Modification', 'Edited'],
  resume: ['Reprise', 'Resumed'],
  retire: ['Retrait', 'Retired'],
  stop: ['Arrêt', 'Stopped'],
  plan: ['Plan', 'Plan'],
  ask: ['Question', 'Question'],
  answer: ['Réponse', 'Answer'],
  review: ['Relecture', 'Review'],
  submit: ['Preuve', 'Evidence'],
  approve: ['Accord', 'Approved'],
  correct: ['Correction', 'Correction'],
  incident: ['Incident', 'Incident'],
  refresh: ['Nouvelle vérification', 'Recheck'],
  session: ['Session', 'Session'],
  'pending-review': ['Relecture humaine', 'Manual review'],
  revision: ['Modification demandée', 'Revision requested'],
  usage: ['Consommation', 'Usage'],
  published: ['Publication', 'Published'],
  merged: ['Fusion', 'Merged'],
  rest: ['Place libérée', 'Place freed'],
  land: ['Livraison', 'Delivered'],
  release: ['Prise rendue', 'Released'],
  reopen: ['Réouverture', 'Reopened'],
  note: ['Note', 'Note'],
};

// Localise known service-generated event descriptions. Keep application data,
// notes, questions and other free-form responses exactly as written.
export function eventText(action: string, raw: string, lang: 'en' | 'fr') {
  const fr = lang === 'fr';
  const name = Object.hasOwn(events, action) ? events[action]![fr ? 0 : 1] : action;
  let detail = raw;
  const rule = fr && Object.keys(ruledFr).find((text) => raw.endsWith('\n\n' + text));
  if (rule) detail = raw.slice(0, -rule.length) + ruledFr[rule];
  if (action === 'migrate') detail = fr ? 'Copie du magasin local' : 'Copied from local storage';
  if (fr)
    switch (action) {
      case 'edit':
        detail =
          raw === 'Updated without changing the request'
            ? 'Mis à jour sans changer la demande'
            : 'Description mise à jour';
        break;
      case 'launch':
        detail = raw === resumes ? 'Reprise demandée' : 'Lancement demandé';
        break;
      case 'hold':
        detail = 'Lancement retiré';
        break;
      case 'claim':
        detail = raw.replace(/^Claimed on /, 'Pris sur ');
        break;
      case 'resume':
        detail = raw.replace(/^Resumed on /, 'Repris sur ');
        break;
      case 'approve':
        detail = raw.replace(/^Approval of /, 'Validation de ');
        break;
      case 'release':
        detail = 'Prise libérée. Sauvegarder et transférer les changements locaux séparément.';
        break;
      case 'reopen':
        detail = 'Retour dans la liste des tickets ouverts';
        break;
      case 'session':
        detail = 'Nouvelle session de travail';
        break;
      case 'refresh':
        detail =
          {
            'Refreshing the branch and checks before approval.':
              'Mise à jour de la branche et des contrôles avant validation.',
            'The base advanced: it is merged here and the checks run again.':
              'La base a avancé : elle est fusionnée ici et les contrôles sont rejoués.',
            'A note was added: the session reads it before the delivery.':
              'Une note a été ajoutée : la session la lit avant la livraison.',
            'No other ticket lands with this one: the full check runs now.':
              'Aucun autre ticket n’est livré avec celui-ci : le contrôle complet a lieu maintenant.',
            'What this work is built on has changed: it goes on from there.':
              'Ce sur quoi ce travail s’appuie a changé : il repart de là.',
          }[raw] ?? raw;
        break;
      case 'review':
        detail = detail.replace(/^Manual review · /, 'Relecture humaine · ');
        break;
      case 'note':
      case 'rest':
        if (raw === deploys) detail = 'Fusionné. Déploiement en cours.';
        else detail = chained[raw] ?? detail;
        break;
      case 'ask':
        detail = raw
          .replace(
            /^One question too many\. Clarify the ticket\. /,
            'Une question de trop. Préciser le ticket. ',
          )
          .replace(/^Recommended: /m, 'Recommandé : ')
          .replace(/^Audience: manager$/m, 'Pour : un responsable')
          .replace(/^Audience: holder$/m, 'Pour : le titulaire')
          .replace(/^Attached: /m, 'Joint : ');
        break;
    }
  return { name, detail };
}
