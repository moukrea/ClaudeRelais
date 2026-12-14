import { ensure, list, obj, pick, slug, str } from '../core/foundation.js';
import { stages, type InterfaceCard, type List, type Project, type Ticket } from '../core/types.js';
import type { conversation } from './chat.js';
import type { Client } from './client.js';
import { recipe } from './config.js';
import { fingerprint, rememberPlan } from './continuation.js';
import { followTopic } from './alerts.js';
import { keyFor } from './hooks.js';
import { strings, textField, tool, type Args } from './mcp.js';
import { hasJointCheck } from './peers.js';
import type { Scope } from './scope.js';

const actions = ['interfaces', 'publish', 'withdraw', 'request', 'plan', 'attest', 'confirm'] as const;
const flag = { type: 'boolean' };
type Proposal = {
  action: 'request' | 'plan' | 'publish' | 'withdraw' | 'attest';
  key: string;
  body: Args;
  start: boolean;
  settings: string[];
};
const hint =
  'Show exactly what each project will receive, the check and maximum spend. Ask once. On the next explicit yes use coordinate confirm. This never approves delivery.';
export function coordination(
  c: Client,
  scope: Scope,
  projects: Project[],
  chat: ReturnType<typeof conversation>,
  folder: string,
  topic: string,
) {
  let proposal: Proposal | undefined;
  const writable = (id: unknown) => {
    const p = projects.find((p) => p.id === id);
    ensure(p && p.role !== 'reader', 403, 'Choose a writable project in this folder.');
    return p;
  };
  const checkSpace = (p: Project, space: string) =>
    ensure(p.spaces.includes(space), 403, 'A common workspace is required');
  const settings = (body: Args) => (body.tasks as Args[]).map((t) => fingerprint(slug(t.project)));
  const overview = (t: Ticket) => ({ id: t.id, project: t.project, title: t.title, blocked: t.blocked });
  const single = scope.kind === 'project';
  const available = single ? (['interfaces', 'request', 'attest', 'confirm'] as const) : actions;
  return tool(
    'coordinate',
    'Read interfaces or request a change from a provider (start resumes the source after delivery). ' +
      (single
        ? ''
        : 'Publish/withdraw a contract or plan ordered tasks per project, joint regression last. ') +
      'Attest only an existing milestone with a human-provided reference. Preview then confirm on the next explicit yes.',
    {
      action: { type: 'string', enum: available },
      space: textField,
      topic: textField,
      provider: textField,
      stage: { type: 'string', enum: stages },
      reference: textField,
      id: textField,
      title: textField,
      criteria: textField,
      scope: strings,
      start: flag,
      ...(!single
        ? {
            consumer: textField,
            contract: textField,
            requests: flag,
            design: textField,
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  project: textField,
                  title: textField,
                  criteria: textField,
                  scope: strings,
                  uses: strings,
                  risk: textField,
                  proof: textField,
                },
                required: ['project', 'title', 'criteria', 'scope'],
                additionalProperties: false,
              },
            },
          }
        : {}),
    },
    ['action'],
    async (b) => {
      const action = pick(b.action, available);
      const turn = chat.latest();
      if (action === 'confirm') {
        const pending = proposal;
        ensure(pending, 409, 'Preview one workspace action first.');
        const { key, body, start } = pending;
        if (pending.action === 'plan' && start)
          ensure(
            JSON.stringify(settings(body)) === JSON.stringify(pending.settings),
            409,
            'Project settings or branches changed. Preview again.',
          );
        chat.agreeShare(turn, key);
        proposal = undefined;
        if (pending.action === 'attest') {
          const current = (await chat.get(body.id)).ticket;
          ensure(current.rev === body.rev, 409, 'Present the current ticket again.');
          const t = await c.change(current, 'attest', body);
          return { ...overview(t), milestones: t.milestones };
        }
        if (pending.action === 'publish' || pending.action === 'withdraw')
          return c.request('/api/interfaces', body);
        if (pending.action === 'request') {
          const result = await c.request<{ source: Ticket; target?: string }>('/api/requests', body);
          return {
            source: overview(result.source),
            target: result.target,
            status: 'Waiting for the receiving manager. No job started.',
          };
        }
        const { tickets } = await c.request<List>('/api/workspace-plans', body);
        const first = tickets[0]!;
        if (first.topic !== topic) followTopic(folder, first.topic, true, turn.session);
        const plan = { workspacePlan: first.workspacePlan!.id, steps: tickets.map(overview) };
        if (!start) return plan;
        if (!rememberPlan(c, tickets, pending.settings))
          return {
            ...plan,
            notice: 'Project settings or branches changed. Drafts saved. No work started.',
          };
        return { ...plan, result: await chat.start(first, turn, false, false, false) };
      }
      if (action === 'attest') {
        const t = (await chat.get(b.id)).ticket;
        ensure(
          t.state === 'delivered' && t.evidence && writable(t.project).role === 'manager',
          403,
          'A project manager must confirm the delivered commit.',
        );
        const body = {
          id: t.id,
          rev: t.rev,
          stage: pick(b.stage, stages),
          reference: str(b.reference, 100),
          sha: t.evidence.sha,
        };
        const key = keyFor(JSON.stringify({ action, body }));
        chat.previewShare(turn, key);
        proposal = { key, body, action, start: false, settings: [] };
        return {
          action,
          preview: { project: t.project, ...body },
          reply:
            'Show the exact commit, milestone and receipt. This records a human attestation and can release dependencies. It runs no deployment. Ask for explicit confirmation before coordinate confirm.',
        };
      }
      const consumer = () => writable(b.consumer ?? scope.project);
      const space = str(scope.space ?? b.space, 60);
      if (action === 'interfaces') {
        const who = consumer();
        checkSpace(who, space);
        const q = new URLSearchParams({ consumer: who.id });
        if (b.provider) q.set('provider', slug(b.provider));
        const rows = (await c.request<InterfaceCard[]>('/api/interfaces?' + q)).filter(
          (card) => card.space === space,
        );
        return b.provider
          ? rows
          : rows.map(({ provider, requests, version }) => ({ provider, requests, version }));
      }
      chat.check(turn);
      let body: Args,
        start = false,
        preview: Args;
      if (action === 'request') {
        const { ticket: t } = await chat.get(b.id);
        checkSpace(writable(t.project), space);
        const project = slug(b.provider);
        ensure(t.project !== project, 400, 'Choose a different project for the request');
        if (!projects.some((p) => p.id === project && p.role !== 'reader' && p.spaces.includes(space))) {
          const q = new URLSearchParams({ consumer: t.project, provider: project });
          const cards = await c.request<InterfaceCard[]>('/api/interfaces?' + q);
          ensure(
            cards.some((c) => c.requests && c.space === space),
            403,
            'No request channel to this project',
          );
        }
        const brief = {
          title: str(b.title, 180),
          criteria: str(b.criteria, 1200),
          scope: list(b.scope ?? [], 32, 300),
          topic: str(b.topic ?? 'Requests', 100),
        };
        const resume =
          b.start === true &&
          t.point?.kind === 'question' &&
          t.claim?.account === (await c.me()).actor.account;
        body = { space, id: t.id, rev: t.rev, project, ...brief, resume };
        preview = {
          from: t.project,
          to: project,
          blocks: t.id,
          shared: brief,
          sharedIdentity: 'Source project and requester account',
          ...(resume
            ? {
                resumeAfterDelivery: t.claim?.label,
                cap: recipe(t.project).budget,
                alreadySpent: t.usage.usd,
              }
            : { cost: 0 }),
        };
      } else if (action === 'plan') {
        ensure(
          scope.kind === 'space' &&
            scope.space === space &&
            Array.isArray(b.tasks) &&
            b.tasks.length >= 2 &&
            b.tasks.length <= 12,
          409,
          'Open the workspace to plan two to twelve projects.',
        );
        start = b.start === true;
        ensure(!start || turn.canStart, 403, 'This message does not authorise a run.');
        const tasks = b.tasks.map((value) => {
          const task = obj(value),
            p = writable(task.project);
          checkSpace(p, space);
          const r = recipe(p.id);
          ensure(
            !start || !!(r.check || r.regression),
            409,
            'Check commands must be configured before starting.',
          );
          return {
            project: p.id,
            title: str(task.title, 180),
            criteria: str(task.criteria, 1000),
            scope: list(task.scope, 32, 300),
            uses: list(task.uses ?? [], 6).map(slug),
            risk: task.risk,
            proof: turn.keepTests && task.proof === 'tests' ? 'command' : task.proof,
            keepTests: turn.keepTests,
          };
        });
        ensure(
          new Set(tasks.map((t) => t.project)).size === tasks.length,
          400,
          'Choose one ticket per project',
        );
        const last = tasks.at(-1)!;
        ensure(
          hasJointCheck(recipe(last.project).regression),
          409,
          'The last project needs a configured regression using RELAIS_PROJECTS. Do not claim that a normal unit check verifies the whole workspace.',
        );
        last.proof = 'regression';
        body = {
          space,
          topic: str(b.topic ?? (topic === 'General' ? tasks[0]!.title.slice(0, 100) : topic), 100),
          design: str(b.design, 1600),
          tasks,
        };
        preview = {
          ...body,
          start,
          steps: tasks.map((t) => ({
            project: t.project,
            cap: recipe(t.project).budget,
            delivery: recipe(t.project).delivery,
          })),
          totalLimit: start ? tasks.reduce((n, t) => n + recipe(t.project).budget, 0) : 0,
          shared:
            'Topic and design visible to every participating project. Each receives only its own task. The last project checks temporary snapshots of the delivered commits on this device.',
        };
      } else {
        ensure(scope.kind === 'space', 403, 'Open the shared workspace to publish an interface.');
        const provider = writable(b.provider);
        ensure(provider.role === 'manager', 403, 'Only a provider manager can publish an interface.');
        checkSpace(provider, space);
        const target = slug(b.consumer);
        ensure(
          provider.id !== target &&
            (action === 'withdraw' || projects.some((p) => p.id === target && p.spaces.includes(space))),
          403,
          'Choose a different consumer in this workspace.',
        );
        const q = new URLSearchParams({ provider: provider.id, consumer: target, manage: '1' });
        const previous = await c.request<{ version: number }>('/api/interfaces?' + q);
        body = {
          space,
          provider: provider.id,
          consumer: target,
          version: previous.version,
          revoke: action === 'withdraw',
          ...(action === 'publish'
            ? { contract: str(b.contract, 1200), requests: b.requests === true }
            : {}),
        };
        preview = body;
      }
      ensure(
        JSON.stringify(preview).length < 5350,
        400,
        'Shorten the proposed brief so it can be shown in full.',
      );
      const key = keyFor(JSON.stringify({ action, body, start, preview }));
      chat.previewShare(turn, key);
      proposal = {
        key,
        body,
        action,
        start,
        settings: action === 'plan' && start ? settings(body) : [],
      };
      return { action, preview, reply: hint };
    },
  );
}
