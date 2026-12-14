import { ensure, number, pick, slug, str } from '../core/foundation.js';
import type { Project, Role } from '../core/types.js';
import type { Client } from './client.js';
import type { conversation } from './chat.js';
import { keyFor } from './hooks.js';
import { tool, textField, type Args } from './mcp.js';
import type { conversationViews } from './views.js';

const changes = [
  'account',
  'grant',
  'revoke',
  'invite',
  'web-code',
  'remove-account',
  'revoke-device',
] as const;
const actions = [...changes, 'accounts', 'devices', 'confirm'] as const;
const roles = ['reader', 'member', 'manager'] as const;
type Action = (typeof changes)[number];
type Account = { id: string; admin: number };
type Device = {
  id: string;
  account: string;
  label: string;
  kind: string;
  expires: number;
  created: number;
};
type Plan = {
  action: Action;
  account: string;
  project?: string;
  role?: Role;
  device?: string;
};
type Pending = { turn: string; at: number; plan: Plan; snapshot: string };

// A separate acknowledgement names the account. A delivery "yes" cannot change
// access. Preview metadata disappears when the interactive session is closed.
export function memberTool(
  c: Client,
  projects: Project[],
  chat: ReturnType<typeof conversation>,
  views: ReturnType<typeof conversationViews>,
) {
  let pending: Pending | undefined;
  const rows = <T>(action: string, fields: Args = {}) =>
    c.request<T[]>('/api/admin', { action, ...fields });
  function parameters(b: Args, action: Action): Plan {
    const plan: Plan = { action, account: slug(b.account) };
    const invitation = action === 'invite' || action === 'web-code';
    if (invitation)
      ensure(
        c.profile.url,
        409,
        'Invitations require a shared profile. Local SQLite is private to this device.',
      );
    const projectAction =
      action === 'grant' || action === 'revoke' || (invitation && (b.project || b.role));
    if (projectAction) {
      plan.project = b.project ? slug(b.project) : projects.length === 1 ? projects[0]!.id : undefined;
      ensure(
        plan.project && projects.some((p) => p.id === plan.project && p.role === 'manager'),
        403,
        'Choose a managed project in this folder.',
      );
      if (action !== 'revoke') plan.role = pick(b.role, roles);
    } else
      ensure(
        !b.project && !b.role,
        400,
        'This is an account-wide action. Do not supply a project or a role.',
      );
    if (action === 'revoke-device') plan.device = str(b.device, 100);
    return plan;
  }
  async function inspect(plan: Plan) {
    const { action, account, project, device } = plan;
    const { actor, projects: current } = await c.me();
    const self = account === actor.account;
    const manager = project && current.some((p) => p.id === project && p.role === 'manager');
    if (project) ensure(manager, 403, 'Your project access changed. Reopen this conversation.');
    if (action === 'revoke-device') {
      ensure(actor.admin || self, 403, 'Access denied');
      const target = (await rows<Device>('devices')).find(
        (d) => d.id === device && d.account === account,
      );
      ensure(
        target && device !== actor.device,
        409,
        'Select a different active device of this account.',
      );
      return { device: target };
    }
    const membership =
      project &&
      (await rows<{ account: string; role: Role }>('members', { project })).find(
        (m) => m.account === account,
      );
    const previousRole = membership ? membership.role : 'none';
    if (action === 'grant' || action === 'revoke') {
      ensure(manager, 403, 'Project manager access required.');
      if (action === 'revoke') ensure(membership, 409, 'This account has no membership in the project.');
      return { previousRole };
    }
    if (action === 'invite' && self && !project) return { currentAccount: true };
    ensure(actor.admin && !self, 403, 'Administrator access required for a different account.');
    if (action === 'remove-account') {
      const { claims, projects, credentials } = await c.admin(action, { account });
      return {
        claims,
        projects,
        credentials,
        permanent: true,
        effect:
          'All projects, invitations and sessions. The account ID stays reserved. Keep history and reassign open work.',
      };
    }
    const existing = (await rows<Account>('accounts')).find((a) => a.id === account);
    ensure(!existing?.admin, 403, 'The administrator account is protected.');
    ensure(action !== 'account' || !existing, 409, 'This account already exists.');
    ensure(
      action !== 'web-code' || existing || plan.role,
      409,
      'Choose a project and role for this new dashboard account.',
    );
    return {
      createAccount: !existing,
      ...(project ? { previousRole } : {}),
      ...(action === 'account'
        ? {}
        : {
            durationMinutes: action === 'invite' ? 15 : 5,
            access:
              action === 'invite'
                ? 'A new CLI device receives all roles on the account.'
                : 'The dashboard can read every project of this account.',
            ...(existing && project && plan.role !== previousRole ? { roleChange: true } : {}),
          }),
    };
  }
  async function apply(plan: Plan, snapshot: Awaited<ReturnType<typeof inspect>>) {
    const { action, account, project, role, device } = plan;
    const completed: string[] = [];
    try {
      if (action === 'invite' || action === 'web-code') {
        if ('createAccount' in snapshot && snapshot.createAccount) {
          await c.admin('account', { account });
          completed.push('account');
        }
        if (project && role) {
          await c.admin('grant', { account, project, role });
          completed.push('grant');
        }
        const { code, id, expires } = await c.admin(action, { account });
        ensure(
          typeof code === 'string' && typeof id === 'string' && typeof expires === 'number',
          409,
          'Invalid invitation response.',
        );
        const display = await views.reveal(action, account, code, expires);
        if (!display) {
          await c.admin('revoke-device', { device: id });
          throw new Error('No private display available. The unused code was revoked.');
        }
        return {
          ...plan,
          completed: [...completed, action],
          display,
          expires,
          notice:
            'The private code goes to the user only. Never ask them to paste it here. They share it themselves.',
        };
      }
      const result = await c.admin(action, {
        account,
        project,
        role,
        device,
        ...(action === 'remove-account' ? { apply: true } : {}),
      });
      return { ...plan, completed: [action], removed: result.removed, claims: result.claims };
    } catch (error) {
      if (!completed.length) throw error;
      return {
        ...plan,
        completed,
        error: (error as Error).message,
        notice: 'Partial change. Inspect the account before retrying.',
      };
    }
  }
  async function access(b: Args) {
    const turn = chat.latest();
    const action = pick(b.action, actions);
    if (action === 'accounts' || action === 'devices') {
      const account = b.account ? slug(b.account) : undefined;
      const offset = number(b.offset ?? 0, 0, 1e7);
      const data =
        action === 'accounts'
          ? (await rows<Account>(action)).filter((a) => !account || a.id === account)
          : (await rows<Device>(action))
              .filter((d) => !account || d.account === account)
              .map((d) => ({ ...d, current: d.id === c.profile.device }));
      return { total: data.length, entries: data.slice(offset, offset + 15) };
    }
    chat.check(turn);
    if (action === 'confirm') {
      const saved = pending;
      ensure(
        saved &&
          saved.turn === turn.previous &&
          Date.now() >= saved.at &&
          Date.now() - saved.at < 5 * 60000,
        409,
        'Preview access again, then wait for a new message.',
      );
      ensure(
        Object.keys(b).length === 1,
        400,
        'Confirm only the previewed action without new arguments.',
      );
      const { account, action: prior } = saved.plan;
      const phrases =
        prior === 'remove-account'
          ? ['supprime le compte', 'delete account', 'remove account']
          : ['je confirme pour', 'confirm for', 'i confirm for'];
      ensure(
        turn.accessHash &&
          phrases.some((p) =>
            ['', '.', '!'].some((s) => keyFor(p + ' ' + account + s) === turn.accessHash),
          ),
        403,
        'A separate explicit confirmation naming the account is required.',
      );
      const snapshot = await inspect(saved.plan);
      ensure(
        JSON.stringify(snapshot) === saved.snapshot,
        409,
        'Access changed. Preview the operation again.',
      );
      chat.consume(turn, 'access');
      pending = undefined;
      return apply(saved.plan, snapshot);
    }
    const plan = parameters(b, action);
    const before = await inspect(plan);
    chat.check(turn);
    ensure(
      !pending || pending.turn !== turn.nonce || JSON.stringify(pending.plan) === JSON.stringify(plan),
      409,
      'Present one account change per message.',
    );
    pending = { turn: turn.nonce, at: Date.now(), plan, snapshot: JSON.stringify(before) };
    const remove = action === 'remove-account';
    return {
      preview: true,
      ...plan,
      before,
      confirmation: {
        fr: (remove ? 'Supprime le compte ' : 'Je confirme pour ') + plan.account,
        en: (remove ? 'Delete account ' : 'Confirm for ') + plan.account,
      },
      reply:
        'State the exact change, role and affected account. Ask the user for the confirmation sentence in their language. Wait for a new message, then call access with action=confirm alone.',
    };
  }
  return tool(
    'access',
    'Manage accounts, project roles and devices. Preview first. An invite or web-code with project + role can create the account and set its role. Never share credentials in chat.',
    {
      action: { type: 'string', enum: actions },
      account: textField,
      project: textField,
      role: { type: 'string', enum: roles },
      device: textField,
      offset: { type: 'integer' },
    },
    ['action'],
    access,
  );
}
