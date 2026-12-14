export type Role = 'reader' | 'member' | 'manager';
export type Actor = {
  account: string;
  admin: boolean;
  label: string;
  device: string;
  kind: 'device' | 'web';
  expires: number;
};
export type Project = { id: string; name: string; summary: string; spaces: string[]; role: Role };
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
  actor: Actor;
  projects: ProjectSummary[];
  source: 'local' | 'demo' | 'shared';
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
export type Reason = 'plan' | 'question' | 'machine' | 'return' | 'delivery' | 'pause' | 'forge';
export type Proof = 'command' | 'tests' | 'regression' | 'visual';
export type Claim = {
  account: string;
  label: string;
  device: string;
  session: string;
  since: number;
  watched?: boolean;
};
export type Point = { kind: Reason; text: string; choices: string[]; recommendation?: string };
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
export const runCounts = () => ({ patch: 0, worker: 0, plan: 0, review: 0, partial: 0 });
export type Evidence = {
  sha: string;
  base: string;
  summary: string;
  checkedAt: number;
  gates: string[];
  files: string[];
  complete: boolean;
  assumptions: string[];
  red?: string;
  review?: string;
  approval?: string;
};
export type TicketBody = {
  title: string;
  criteria: string;
  origin: string;
  topic: string;
  scope: string[];
  route: 'express' | 'delegated';
  proof: Proof;
  risk: 'low' | 'high';
  depends: string[];
  assignee: string;
  external: string;
  priority: 1 | 2 | 3;
  state: State;
  started: boolean;
  calls?: ReturnType<typeof runCounts>;
  plan?: string;
  planOK?: boolean;
  findings?: string[];
  claim?: Claim;
  point?: Point;
  evidence?: Evidence;
  usage: Usage;
  questions: number;
  attempts: number;
  reviews: number;
  revisions?: number;
  lastAnswer?: string;
  delivery?: string;
  link?: string;
  session?: string;
  bundle?: string;
  step?: number;
  steps?: number;
  stageDevice?: string;
  design?: string;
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
  busy: boolean;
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
export type Detail = { ticket: Ticket; events: EventRow[]; followups?: Record<number, string> };
export type CostRow = {
  project: string;
  route: TicketBody['route'];
  total: number;
  measured: number;
  delivered: number;
  tried: number;
  fallback: number;
  single: number;
  partial: number;
  usage: Usage;
};
export type List = { tickets: Ticket[]; total: number; offset: number; counts: Record<string, number> };
export const closed = (t: Pick<Ticket, 'state'>) => ['delivered', 'retired'].includes(t.state);
export const intermediate = (t: Pick<TicketBody, 'step' | 'steps'>) => !!t.step && t.step !== t.steps;
export const finale = (t: Pick<TicketBody, 'step' | 'steps'>) => !!t.step && t.step === t.steps;
export const active = (t: Pick<Ticket, 'state'>) => ['working', 'review', 'landing'].includes(t.state);
export const highRiskPath = (file: string) =>
  /(^|\/)(\.github|\.gitlab|\.circleci|\.claude|\.husky|\.vscode|\.devcontainer|ci|deploy(?:ments?)?|infra|terraform|k8s|migrations?|auth|secrets?|security)(\/|$)|(^|\/)(Dockerfile[^/]*|Jenkinsfile|Makefile|Procfile|\.gitlab-ci\.ya?ml|\.npmrc|\.gitattributes|package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.(toml|lock)|go\.(mod|sum)|pyproject\.toml|requirements[^/]*\.txt|wrangler\..+|.*\.(tf|pem|key))$/i.test(
    file,
  );
export function inScope(file: string, scope: string[]) {
  return scope.some((p) => {
    const base = p.replace(/:\d+(-\d+)?$/, '').replace(/\/$/, '');
    return file === base || file.startsWith(base + '/');
  });
}
export const stateLabels: Record<State, string> = {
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
export const roleLabels: Record<Role, string> = {
  reader: 'Lecture',
  member: 'Membre',
  manager: 'Responsable',
};
export const proofLabels: Record<Proof, string> = {
  command: 'Commande',
  tests: 'Test rouge puis vert',
  regression: 'Non-régression',
  visual: 'Constat visuel',
};
export const reasonLabels: Record<Reason, string> = {
  plan: 'Plan',
  question: 'Question',
  machine: 'Incident',
  return: 'Retour',
  delivery: 'Livraison',
  pause: 'Pause',
  forge: 'Fusion',
};
