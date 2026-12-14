import { ensure, list, number, obj, pick, str } from '../core/foundation.js';
import {
  stateLabels,
  stages,
  type List,
  type Project,
  type Ticket,
  type CostRow,
} from '../core/types.js';
import type { Client } from './client.js';
import { recipe, bindings, topicRoot, pinPlan, applyPin, profileName } from './config.js';
import { actions, conversation } from './chat.js';
import { inlineEdit } from './short.js';
import { keyFor } from './hooks.js';
import { tool, strings, textField, type Tool, type Args } from './mcp.js';
import { saveNote, topics } from './topics.js';
import { type Scope } from './scope.js';
import { conversationViews } from './views.js';
import { memberTool } from './members.js';
import { canLink, linkTool } from './link.js';
import { coordination } from './coordinate.js';
import { followTopic } from './alerts.js';

const summary = (t: Ticket) =>
  [
    t.id,
    t.project,
    t.topic !== 'General' && t.topic,
    t.workspacePlan && t.workspacePlan.id + ' ' + t.workspacePlan.position + '/' + t.workspacePlan.size,
    stateLabels[t.state],
    t.title,
    t.point?.kind,
    t.claim && t.claim.account + ' @ ' + t.claim.label,
    !t.claim && t.assignee && '→ ' + t.assignee,
    t.blocked && 'blocked',
    t.priority && 'P' + t.priority,
  ]
    .filter(Boolean)
    .join(' · ');
const flag = { type: 'boolean' };
const integer = { type: 'integer' };
const fields = {
  title: textField,
  criteria: textField,
  scope: strings,
  proof: {
    type: 'string',
    enum: ['command', 'tests', 'regression', 'visual'],
    description:
      'command runs existing checks. tests writes a new failing test first, include its path in scope.',
  },
  route: { type: 'string', enum: ['express', 'delegated'] },
  depends: strings,
  conditions: {
    type: 'array',
    items: {
      type: 'object',
      properties: { id: textField, stage: { type: 'string', enum: stages } },
      required: ['id', 'stage'],
      additionalProperties: false,
    },
  },
  uses: strings,
  topic: textField,
  risk: { type: 'string', enum: ['low', 'high'] },
  priority: { type: 'integer', minimum: 1, maximum: 3 },
  assignee: textField,
  external: textField,
};
const required = ['title', 'criteria', 'scope', 'proof'];
const fieldsOf = (b: Args) =>
  Object.fromEntries(Object.entries(b).filter(([k]) => Object.hasOwn(fields, k)));
const sections = [
  'projects',
  'pin',
  'unpin',
  'confirm-profile',
  'topics',
  'follow',
  'unfollow',
  'dashboard',
  'guide',
  'usage',
  'stats',
  'triage',
  'verify',
  'members',
] as const;

export function orchestrator(
  c: Client,
  projects: Project[],
  topic: string,
  folder: string,
  delegate: boolean,
  session: string,
  launch: Parameters<typeof conversation>[5],
  scope?: Scope,
  views = conversationViews(c),
): Tool[] {
  const chat = conversation(c, projects, topic, folder, session, launch);
  const defaultSubject = (title: unknown) =>
    topic === 'General' ? str(title, 180).slice(0, 100) : topic;
  function has(id: string, write = false) {
    const p = projects.find((x) => x.id === id);
    ensure(p, 403, "Project outside this lead's scope");
    ensure(!write || p.role !== 'reader', 403, 'Read-only project.');
    return p;
  }
  const projectId = (arg: unknown, write = false) => {
    if (!arg)
      ensure(projects.length === 1, 409, 'Choose the project that owns this work. Ask if ambiguous.');
    return has(arg ? str(arg) : projects[0]!.id, write).id;
  };
  const ids = (b: Args) => (b.project ? [projectId(b.project)] : projects.map((p) => p.id));
  const checkDependencies = async (b: Args) => {
    if (b.depends) for (const id of list(b.depends, 16)) await chat.get(id);
  };
  const status = async (b: Args) => {
    const selected = ids(b);
    const lines: string[] = [];
    const tickets: Ticket[] = [];
    const offset = number(b.offset ?? 0, 0, 1e7);
    let skipped = offset,
      total = 0;
    const mine = b.mine ? (await c.me()).actor.account : undefined;
    for (let i = 0; i < selected.length; i += 60) {
      const batch = selected.slice(i, i + 60);
      const page = await c.list({
        q: b.q,
        topic: b.topic,
        workspacePlan: b.workspacePlan,
        project: batch.length === 1 ? batch[0] : batch,
        inbox: b.inbox ? 1 : 0,
        ready: b.ready ? 1 : 0,
        mine,
        findings: b.findings ? 1 : 0,
        offset: skipped,
        limit: 20,
        state: b.state === 'all' ? '' : (b.state ?? 'active'),
        order: b.ready ? 'priority' : undefined,
      });
      total += page.total;
      tickets.push(...page.tickets.filter((t) => batch.includes(t.project)));
      skipped = Math.max(0, skipped - page.total);
      if (tickets.length >= 20 && i + 60 < selected.length) {
        total++;
        break;
      }
    }
    for (const t of tickets.slice(0, 20)) {
      const row = summary(t);
      if (lines.join('\n').length + row.length > 5400) break;
      lines.push(row);
    }
    if (delegate) {
      // Status is read-only and remains available before the first prompt hook.
      let turn;
      try {
        turn = chat.latest();
      } catch {}
      if (turn) chat.focus(total === 1 && tickets.length === 1 ? tickets[0] : undefined, turn);
    }
    if (offset + lines.length < total) lines.push('More · offset ' + (offset + lines.length));
    return lines.join('\n') || 'No matching tickets';
  };
  let pendingProfile: { plan: ReturnType<typeof pinPlan>; turn: string; at: number } | undefined;
  function rememberProfile(action: 'pin' | 'unpin' | 'confirm-profile', b: Args) {
    ensure(
      delegate && scope && (scope.kind === 'space' || scope.kind === 'project') && !scope.inferred,
      409,
      'Use a registered workspace or project root.',
    );
    ensure(Object.keys(b).length === 1, 400, 'Only the current folder and profile are eligible.');
    const turn = chat.latest();
    chat.check(turn);
    if (action === 'confirm-profile') {
      const saved = pendingProfile;
      ensure(
        saved &&
          saved.turn === turn.previous &&
          turn.confirmProfile &&
          saved.plan.path === scope.root &&
          Date.now() >= saved.at &&
          Date.now() - saved.at < 300000,
        409,
        'Preview this profile and ask for confirmation in the next message.',
      );
      chat.consume(turn, 'profile');
      pendingProfile = undefined;
      return { ...applyPin(saved.plan), reply: 'This applies to future sessions on this device only.' };
    }
    ensure(
      !turn.confirmProfile && pendingProfile?.turn !== turn.nonce,
      409,
      'One profile preview per message.',
    );
    const plan = pinPlan(scope.root, action === 'pin' ? profileName() : undefined);
    ensure(
      action !== 'unpin' || plan.current?.profile === profileName(),
      409,
      'Only remove the pin for the active profile.',
    );
    pendingProfile = { plan, turn: turn.nonce, at: Date.now() };
    return {
      preview: action,
      path: plan.path,
      profile: profileName(),
      server: c.profile.url ?? 'SQLite',
      previousPin: plan.current?.profile,
      effective: plan.effective,
      reply:
        'Show the exact folder and profile for future launches in this folder and its descendants. A closer pin or an explicit override takes precedence. Ask for “Confirm this profile” or “Je confirme ce profil”. Wait, then call workspace with action=confirm-profile alone.',
    };
  }
  async function workspace(b: Args) {
    const section = pick(b.action, sections);
    if (section === 'pin' || section === 'unpin' || section === 'confirm-profile')
      return rememberProfile(section, b);
    const selected = ids(b),
      specific = b.project ? projectId(b.project) : scope?.project;
    const days = number(b.days ?? 7, 1, 3650);
    const offset = number(b.offset ?? 0, 0, 1e7);
    ensure(Number.isInteger(days) && Number.isInteger(offset));
    if (section === 'guide') return views.guide();
    if (section === 'follow' || section === 'unfollow') {
      const current = chat.latest();
      chat.check(current);
      return { topic, following: followTopic(folder, str(b.topic, 100), section === 'follow', session) };
    }
    if (section === 'topics') {
      if (!b.topic) return (topics() as { topic: string }[]).slice(offset, offset + 18);
      const result = topics(str(b.topic, 100));
      ensure(!Array.isArray(result));
      return { topic: result.topic, note: result.note, noteAt: result.noteAt, latest: result.latest };
    }
    ensure(selected.length, 409, 'No linked projects in this folder.');
    const current = await c.me();
    const allowed = current.projects.filter((p) => selected.includes(p.id));
    ensure(
      allowed.length === selected.length,
      403,
      'Your project access changed. Reopen this conversation.',
    );
    switch (section) {
      case 'projects': {
        const paths = bindings();
        return {
          workspace: scope?.space,
          project: scope?.project,
          account: current.actor.account,
          total: allowed.length,
          projects: allowed.slice(offset, offset + 12).map((p) => {
            const r = recipe(p.id);
            return {
              id: p.id,
              name: p.name,
              role: p.role,
              path: paths[p.id],
              summary: p.summary.slice(0, 100),
              budget: r.budget,
              checks: { check: !!r.check, regression: !!r.regression },
              delivery: r.delivery,
              automatic: r.autoLand,
            };
          }),
        };
      }
      case 'dashboard':
        return views.dashboard({ project: specific, space: scope?.space });
      case 'members':
        return c.admin('members', { project: projectId(b.project) });
      case 'verify': {
        const id = projectId(b.project, true);
        ensure(delegate, 403, 'Execution disabled.');
        return (await import('./gates.js')).verifyRecipe(id, recipe(id));
      }
      case 'usage': {
        const { breakdown } = await import('./meter.js');
        return breakdown(
          Date.now() - days * 86400000,
          undefined,
          {
            ids: selected,
            workspace: specific ? undefined : keyFor(scope?.root ?? topicRoot()),
          },
          views.live?.(),
        );
      }
      case 'stats': {
        const query = new URLSearchParams({ days: String(days) });
        if (specific) query.set('project', specific);
        else if (scope?.space) query.set('space', scope.space);
        const rows = await c.request<CostRow[]>('/api/usage?' + query);
        const { tokens } = await import('./usage.js');
        const data = rows.filter((t) => selected.includes(t.project));
        return {
          days,
          total: data.length,
          rows: data.slice(offset, offset + 20).map((row) => ({
            project: row.project,
            route: row.route,
            tickets: row.total,
            inline: row.inline ?? 0,
            tried: row.tried,
            fallback: row.fallback,
            single: row.single,
            partial: row.partial,
            tokens: tokens(row.usage),
            usd: row.usage.usd,
            ...(row.coordination ? { delivered: row.delivered, coordination: row.coordination } : {}),
          })),
        };
      }
      case 'triage': {
        const { triage } = await import('../app/tickets.js');
        const { Options } = await import('../app/options.js');
        const opts = new Options([]);
        return (await triage(c, opts, selected)).slice(offset, offset + 30);
      }
    }
  }
  const tools = [
    tool(
      'status',
      'Find tickets by text, project, inbox, assignments or state (active by default, all includes history). Use offset for more results.',
      {
        project: textField,
        q: textField,
        topic: textField,
        workspacePlan: textField,
        inbox: flag,
        ready: flag,
        mine: flag,
        findings: flag,
        state: textField,
        offset: integer,
      },
      [],
      status,
    ),
    tool(
      'ticket',
      'Read one ticket. wait=true waits without restarting. openReview=true opens its full private local diff. Present a single decision, then wait for the user.',
      { id: textField, wait: flag, openReview: flag },
      ['id'],
      async (b) => {
        const id = str(b.id).toUpperCase();
        if (delegate && b.wait === true) return chat.observe(id, chat.latest(), true);
        const { ticket: t, events, followups } = await chat.get(id);
        if (delegate) {
          const turn = chat.latest();
          if (
            t.point &&
            (['question', 'delivery', 'plan', 'request'].includes(t.point.kind) ||
              (t.state === 'review' && t.point.kind === 'return'))
          )
            return chat.present(t, turn, b.openReview === true);
          chat.focus(t, turn);
        }
        return {
          id: t.id,
          project: t.project,
          title: t.title,
          criteria: t.criteria,
          scope: t.scope,
          proof: t.proof,
          risk: t.risk,
          assignee: t.assignee,
          priority: t.priority,
          holder: t.claim?.label,
          started: t.started,
          state: t.state,
          bundle: t.bundle,
          step: t.step,
          depends: t.depends,
          conditions: t.conditions,
          milestones: t.milestones,
          uses: t.uses,
          topic: t.topic,
          workspacePlan: t.workspacePlan,
          design: t.design,
          outside: t.outside,
          needsAccess: t.needsAccess,
          peers: t.evidence?.peers,
          blocked: t.blocked,
          plan: t.plan,
          findings: t.findings,
          followups,
          point: t.point,
          summary: t.evidence?.summary,
          sha: t.evidence?.sha,
          checks: t.evidence?.gates,
          commands: t.evidence?.commands,
          fromChat: t.evidence?.inline,
          delivery: t.delivery,
          link: t.link,
          usage: t.usage,
          notes: events.filter((e) => e.action === 'note').slice(0, 3),
        };
      },
    ),
    tool(
      'workspace',
      'List projects or notes, open dashboard or guide, verify baseline, find duplicates (triage), read usage or stats. On request pin or unpin this profile for this folder.',
      {
        action: { type: 'string', enum: sections },
        project: textField,
        topic: textField,
        days: integer,
        offset: integer,
      },
      ['action'],
      workspace,
    ),
    tool(
      'note',
      'Save a short local handoff for this topic or a named subject.',
      { text: textField, topic: textField },
      ['text'],
      async (b) => {
        if (b.topic) topics(str(b.topic, 100), str(b.text, 3800));
        else saveNote(folder, topic, b.text);
        return 'Note saved';
      },
    ),
  ];
  const setup = delegate && canLink(scope);
  if (setup && scope)
    tools.push(
      linkTool(c, scope, chat, topic, folder, scope.kind === 'unbound' ? scope.root : process.cwd()),
    );
  if (!projects.some((p) => p.role !== 'reader') && !setup) return tools;
  if (delegate && scope && (scope.space || setup || projects.some((p) => p.spaces.length)))
    tools.push(coordination(c, scope, projects, chat, folder, topic));
  if (delegate && (setup || c.profile.url || projects.some((p) => p.role === 'manager')))
    tools.push(memberTool(c, projects, chat, views));

  const runFields = delegate ? { start: flag, background: flag } : {};
  tools.push(
    tool(
      'draft',
      delegate
        ? 'Create a ticket. Set start=true to implement. For clean source supplied by Relais include exact before and after if the fix is clear. background=true returns immediately. Omit start for a draft.'
        : 'Save a draft without starting it.',
      {
        ...fields,
        project: textField,
        ...runFields,
        ...(delegate ? { before: textField, after: textField } : {}),
      },
      required,
      async (b, ask) => {
        const last = chat.latest();
        const hint =
          b.start === true &&
          b.before &&
          b.after &&
          Array.isArray(b.scope) &&
          b.scope.length === 1 &&
          last.snapshot &&
          (b.scope[0] === last.snapshot.file || b.scope[0] === last.snapshot.requested)
            ? last.snapshot
            : undefined;
        const project = projectId(b.project ?? hint?.project, true);
        if (b.start === true) {
          ensure(delegate && last.canStart, 403, 'This message does not authorise a run.');
          chat.check(last);
        }
        await checkDependencies(b);
        const t = await c.create({
          ...fieldsOf(b),
          ...(hint?.project === project ? { scope: [hint.file] } : {}),
          ...(last.snapshot && b.before && !b.route ? { route: 'express' } : {}),
          project,
          origin: 'prompt-' + last.hash,
          topic: b.topic ?? defaultSubject(b.title),
          proof: last.keepTests && b.proof === 'tests' ? 'command' : b.proof,
          keepTests: last.keepTests,
        });
        if (t.topic !== topic) followTopic(folder, t.topic, true, session);
        chat.remember(t, last, b.start === true ? inlineEdit(t, last, b.before, b.after) : undefined);
        if (b.start === true) return chat.dispatch({ id: t.id, background: b.background }, ask);
        return summary(t) + ' · Saved. Wait for the user to request a start in chat.';
      },
    ),
    tool(
      'edit',
      'Refine an open or paused ticket including priority, assignment and dependencies.',
      { id: textField, ...fields },
      ['id'],
      async (b) => {
        const { ticket } = await chat.get(b.id);
        has(ticket.project, true);
        await checkDependencies(b);
        const last = chat.latest();
        const changes = fieldsOf(b);
        if (last.keepTests || ticket.keepTests) {
          changes.keepTests = true;
          if ((changes.proof ?? ticket.proof) === 'tests') changes.proof = 'command';
        }
        const next = await c.change(ticket, 'edit', changes);
        chat.focus(next, last);
        return summary(next);
      },
    ),
    tool(
      'bundle',
      'Create 2–12 ordered steps in one project for a single delivery, under one combined budget.',
      {
        project: textField,
        design: textField,
        topic: textField,
        depends: strings,
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: textField,
              criteria: textField,
              scope: strings,
              proof: fields.proof,
              risk: fields.risk,
            },
            required,
            additionalProperties: false,
          },
        },
        ...runFields,
      },
      ['tasks', 'design'],
      async (b) => {
        const project = projectId(b.project, true);
        const turn = chat.latest();
        if (b.start === true) {
          ensure(delegate && turn.canStart, 403, 'This message does not authorise a run.');
          chat.check(turn);
        }
        ensure(
          Array.isArray(b.tasks) && recipe(project).regression,
          409,
          'A bundle requires ordered tasks and a configured regression check.',
        );
        await checkDependencies(b);
        const tasks = b.tasks.map((value) => {
          const { title, criteria, scope, proof, risk } = obj(value);
          return {
            title,
            criteria,
            scope,
            risk,
            proof: turn.keepTests && proof === 'tests' ? 'command' : proof,
            keepTests: turn.keepTests,
          };
        });
        const page = await c.request<List>('/api/bundles', {
          project,
          design: b.design,
          depends: b.depends,
          tasks,
          topic: b.topic ?? defaultSubject(tasks[0]?.title),
        });
        const first = page.tickets[0]!;
        if (first.topic !== topic) followTopic(folder, first.topic, true, session);
        chat.remember(first, turn);
        if (b.start === true) return chat.dispatch({ id: first.id, background: b.background });
        return { id: first.bundle, steps: page.tickets.map(summary) };
      },
    ),
  );
  if (delegate)
    tools.push(
      tool(
        'dispatch',
        'Run the selected draft or resume work. Resolve names with status. Use ids for an explicit group of 2–3 independent projects, then ask for confirmation.',
        { id: textField, ids: strings, background: flag },
        [],
        (b) => (b.ids ? chat.group(b) : chat.dispatch(b)),
      ),
      tool(
        'respond',
        'Answer one presented decision, or “reply 2 to the question about Exports” with one exact subject match. Pass verbatim text except for explicit approval.',
        { id: textField, text: textField },
        ['id'],
        chat.respond,
      ),
      tool(
        'manage',
        'Manage work here. Show any confirmation and wait for respond. recheck refreshes an advanced base and re-runs checks before fresh approval. text is a reason, question, comment or follow-up criteria. follow also takes a finding index and scope. sync checks the forge. revise requests changes.',
        {
          action: { type: 'string', enum: actions },
          id: textField,
          text: textField,
          scope: strings,
          index: integer,
          proof: fields.proof,
        },
        ['action', 'id'],
        chat.manage,
      ),
    );
  return tools;
}
