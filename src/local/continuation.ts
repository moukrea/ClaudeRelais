import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest, ticketId } from '../core/foundation.js';
import type { Ticket, Signal } from '../core/types.js';
import { read, recipe, root, write, type Recipe } from './config.js';
import { createHash } from 'node:crypto';
import { type Client } from './client.js';
import { launchWhenFree, running } from './jobs.js';
import { at, assertClean, assertRecipe, checkedWork, currentBase, git, type Work } from './git.js';
import type { conversation } from './chat.js';
type Launch = Parameters<typeof conversation>[5];
const signature = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const path = (id: string) => join(root(), 'jobs', ticketId(id), 'question.json');
type Permission = {
  rev: number;
  device: string;
  session: string;
  sha: string;
  budget: number;
  recipe: string;
  parents: string[];
};

// Only a chat-launched job writes this capability, on the checkout owner.
// Answering a manually stopped job never gives a server permission to start it.
export function rememberWait(t: Ticket, w: Work, r: Recipe, limit?: number) {
  if (!t.point || !['plan', 'question'].includes(t.point.kind) || !t.claim) return;
  write(path(t.id), {
    rev: t.rev,
    device: t.claim.device,
    session: t.claim.session,
    sha: at(w.path),
    budget: Math.min(r.budget, limit ?? r.budget),
    recipe: signature(r),
    parents: t.depends,
  } satisfies Permission);
}
// A reply cannot raise an earlier per-run cap, even in the originating
// chat. The author of a manual session can explicitly start it separately.
export function replyBudget(t: Ticket, permit = read<Permission | undefined>(path(t.id), undefined)) {
  if (
    !permit ||
    t.state !== 'paused' ||
    t.point ||
    t.claim?.device !== permit.device ||
    t.claim.session !== permit.session ||
    t.busy ||
    t.blocked ||
    t.usage.usd + 0.01 > permit.budget
  )
    return;
  const r = recipe(t.project);
  if (signature(r) !== permit.recipe) return;
  const w = checkedWork(t);
  assertRecipe(w, t.waitingOnRequest ? { ...t, depends: permit.parents } : t, r);
  assertClean(w, permit.sha);
  return permit.budget;
}
export async function continueReplies(c: Client, rows: Signal[], launch: Launch) {
  for (const s of rows) {
    if (s.kind === 'ready' && !s.resume) {
      await startApprovedStep(c, s.id, launch);
      continue;
    }
    if (!s.resume || !['answered', 'ready'].includes(s.kind) || running(s.id)) continue;
    const permit = read<Permission | undefined>(path(s.id), undefined);
    if (!permit || s.rev !== permit.rev + 1 || c.profile.device !== permit.device) continue;
    const used = path(s.id) + '.' + (await digest(permit.device + '/' + permit.rev));
    if (existsSync(used)) continue;
    const { ticket: t } = await c.get(s.id);
    if (t.rev !== s.rev || !t.resumeRequested || !(t.lastAnswer || t.waitingOnRequest)) continue;
    // The branch, worktree and original ceiling must match. Never retry
    // an incident, confer approval or transfer the claim between devices.
    try {
      const budget = replyBudget(t, permit);
      if (!budget) continue;
      launchWhenFree(t.id, () => {
        writeFileSync(used, '', { flag: 'wx', mode: 0o600 });
        return launch(t, undefined, budget, { bundle: !!t.bundle });
      });
    } catch {
      // The reply is still in the inbox for inspection or manual resumption.
    }
  }
}

const stepPath = (id: string) => join(root(), 'jobs', ticketId(id), 'next.json');
type PermissionToStart = {
  id: string;
  project: string;
  plan: string;
  device: string;
  rev: number;
  fingerprint: string;
  budget: number;
};
// Capture the authorized inputs, including a moved integration branch or
// changed push target. Never persist the remote URL (it may contain a token).
export function fingerprint(project: string, settings = recipe(project)) {
  const base = currentBase(project, settings);
  const origin = git(base.repo, ['remote', 'get-url', '--push', 'origin'], true);
  return signature([settings, base, origin]);
}

export function rememberPlan(c: Client, tickets: Ticket[], expected: string[]) {
  // The request may have been in flight while a checkout changed. Finish
  // validating every step before writing any local permission.
  const permits = tickets.map((t) => {
    const r = recipe(t.project);
    return {
      id: t.id,
      project: t.project,
      plan: t.workspacePlan!.id,
      device: c.profile.device,
      rev: t.rev,
      fingerprint: fingerprint(t.project, r),
      budget: r.budget,
    } satisfies PermissionToStart;
  });
  if (permits.length !== expected.length || permits.some((p, i) => p.fingerprint !== expected[i]))
    return false;
  for (const p of permits.slice(1)) write(stepPath(p.id), p);
  return true;
}
async function startApprovedStep(c: Client, id: string, launch: Launch) {
  const file = stepPath(id),
    lock = file + '.spent';
  if (!existsSync(file) || existsSync(lock) || running(id)) return;
  const permit = read<PermissionToStart | undefined>(file, undefined);
  if (!permit || permit.device !== c.profile.device || permit.id !== id) return;
  const { ticket: t } = await c.get(id);
  if (
    t.state !== 'open' ||
    t.rev !== permit.rev ||
    t.project !== permit.project ||
    t.workspacePlan?.id !== permit.plan ||
    t.busy ||
    t.blocked ||
    t.started ||
    t.point ||
    t.needsAccess ||
    t.attempts
  )
    return;
  const me = await c.me();
  if (
    t.assignee !== me.actor.account ||
    !me.projects.some(
      (p) => p.id === t.project && p.role !== 'reader' && p.spaces.includes(t.workspacePlan!.space),
    )
  )
    return;
  try {
    if ((await c.list({ inbox: 1, mine: me.actor.account, limit: 1 })).total >= 5) return;
    if (fingerprint(t.project) !== permit.fingerprint) return;
    const started = launchWhenFree(t.id, () => {
      writeFileSync(lock, '', { flag: 'wx', mode: 0o600 });
      return launch(t, undefined, permit.budget);
    });
    if (!started) return;
    return { id: t.id, project: t.project, pending: true };
  } catch {
    return;
  }
}
export async function advancePlan(c: Client, t: Ticket, launch: Launch) {
  if (t.state !== 'delivered' || !t.workspacePlan || t.workspacePlan.position === t.workspacePlan.size)
    return;
  try {
    const page = await c.list({ workspacePlan: t.workspacePlan.id });
    const next = page.tickets.find((p) => p.workspacePlan?.position === t.workspacePlan!.position + 1);
    if (next) return await startApprovedStep(c, next.id, launch);
  } catch {
    // Delivery is already committed. The next step is still a visible draft.
  }
}
