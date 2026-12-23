import {
  codes,
  digest,
  ensure,
  Fault,
  json,
  list,
  noAccess,
  obj,
  one,
  pick,
  slug,
  str,
  type Store,
  type Stmt,
} from './foundation.js';
import type { Actor, Project, Role } from './types.js';

const hour = 3600000,
  day = hour * 24;
type Body = Record<string, unknown>;
const denied = 'Invalid, used or expired code';
const cookie = (req: Request, value: string, ttl: number) => {
  const https = new URL(req.url).protocol === 'https:';
  return (
    (https ? '__Host-' : '') +
    'relais=' +
    value +
    '; Path=/; Max-Age=' +
    ttl +
    '; HttpOnly; SameSite=Strict' +
    (https ? '; Secure' : '')
  );
};
function token(req: Request) {
  const header = req.headers.get('authorization');
  if (header) return { kind: 'device', secret: header.match(/^Bearer ([0-9a-f]{64})$/)?.[1] };
  const name = (new URL(req.url).protocol === 'https:' ? '__Host-' : '') + 'relais=';
  return {
    kind: 'web',
    secret: req.headers
      .get('cookie')
      ?.split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(name))
      ?.slice(name.length),
  };
}
export async function identity(db: Store, req: Request): Promise<Actor> {
  const { kind, secret } = token(req);
  ensure(secret && /^[a-f0-9]{64}$/.test(secret), 401, 'Sign-in required');
  const row = await one<Actor>(
    db,
    `SELECT c.id AS device, c.label, c.account, c.expires, c.kind, a.admin
 FROM credentials c JOIN accounts a ON c.account=a.id
 WHERE c.digest=? AND c.kind=? AND c.expires>? AND (c.parent IS NULL OR EXISTS(
 SELECT 1 FROM credentials p WHERE p.id=c.parent AND p.expires>? AND p.kind='device'))`,
    await digest(secret),
    kind,
    Date.now(),
    Date.now(),
  );
  ensure(row, 401, 'Session expired or revoked');
  return { ...row, admin: !!row.admin };
}
export async function projects(db: Store, a: Actor): Promise<Project[]> {
  const rows = await db.all<Omit<Project, 'spaces'> & { spaces: string }>(
    `SELECT p.id,p.name,p.summary,p.spaces,CASE WHEN ?=1 THEN 'manager' ELSE m.role END AS role,
 coalesce((SELECT parallel FROM capacity c WHERE c.project=p.id),1) AS parallel,
 coalesce((SELECT questions FROM capacity c WHERE c.project=p.id),2) AS questions,
 coalesce((SELECT approval FROM capacity c WHERE c.project=p.id),'person') AS approval
 FROM projects p LEFT JOIN memberships m ON m.project=p.id AND m.account=?
 WHERE ?=1 OR m.account IS NOT NULL ORDER BY p.name COLLATE NOCASE,p.id`,
    +a.admin,
    a.account,
    +a.admin,
  );
  return rows.map((p) => ({ ...p, spaces: JSON.parse(p.spaces) }));
}
export function access(visible: Project[], id: string, level: Role = 'reader') {
  const p = visible.find((p) => p.id === id);
  ensure(p, 404, 'Project not found');
  ensure(
    level === 'reader' || p.role === 'manager' || p.role === level,
    403,
    'Insufficient permissions',
  );
  return p;
}

export async function exchange(db: Store, req: Request, path: string, b: Body, bootstrap?: string) {
  const now = Date.now(),
    secret = codes(),
    hash = await digest(secret);
  if (path === 'bootstrap') {
    ensure(!b.expected, 409, 'Use a new profile to initialise a store.');
    const candidate = str(b.code, 256, 32);
    ensure(
      bootstrap && bootstrap.length >= 32 && (await digest(bootstrap)) === (await digest(candidate)),
      403,
      'Initialisation denied',
    );
    const account = slug(b.account),
      label = str(b.label, 64),
      id = codes(12);
    try {
      await db.batch([
        ['INSERT INTO accounts VALUES(?,1,?)', account, now],
        [
          "INSERT INTO credentials VALUES(?,?,?,'device',?,NULL,?,?)",
          id,
          account,
          label,
          hash,
          now,
          now + 365 * day,
        ],
        [
          'INSERT INTO access_log(at,actor,action,detail) VALUES(?,?,?,?)',
          now,
          account,
          'bootstrap',
          label,
        ],
      ]);
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new Fault(409, 'Instance already initialised');
      throw e;
    }
    const instance = (await one<{ instance: string }>(
      db,
      'SELECT instance FROM installation WHERE id=1',
    ))!.instance;
    return json({ token: secret, device: id, account, instance }, 201);
  }
  const login = path === 'login';
  ensure(login || path === 'enroll', 404);
  const input = str(b.code, 128);
  ensure(/^[a-f0-9]{48}$/.test(input), 401, denied);
  const label = login ? 'Browser' : str(b.label, 64);
  const expected = b.expected === undefined ? undefined : obj(b.expected);
  const id = codes(12),
    expires = now + (login ? 8 * hour : 365 * day);
  const [count] = await db.batch([
    [
      `UPDATE credentials SET id=?,kind=?,digest=?,label=?,created=?,expires=?,parent=CASE WHEN kind='invite' THEN NULL ELSE parent END
 WHERE digest=? AND kind=? AND expires>? AND (parent IS NULL OR EXISTS(
 SELECT 1 FROM credentials p WHERE p.id=credentials.parent AND p.kind='device' AND p.expires>?))
 AND (? IS NULL OR (account=? AND (SELECT instance FROM installation WHERE id=1)=?))`,
      id,
      login ? 'web' : 'device',
      hash,
      label,
      now,
      expires,
      await digest(input),
      login ? 'code' : 'invite',
      now,
      now,
      expected ? 1 : null,
      expected ? slug(expected.account) : null,
      expected ? str(expected.instance, 32, 32) : null,
    ],
  ]);
  ensure(
    count === 1,
    401,
    expected
      ? denied + ' or intended for a different account or store. Choose another profile name if needed.'
      : denied,
  );
  if (login) return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, secret, 8 * 3600) });
  const identity = await one<{ account: string; instance: string }>(
    db,
    'SELECT c.account,i.instance FROM credentials c JOIN installation i ON i.id=1 WHERE c.id=?',
    id,
  );
  ensure(identity, 401, denied);
  return json({ token: secret, device: id, ...identity });
}

export async function manage(db: Store, req: Request, a: Actor, path: string, b: Body) {
  const now = Date.now();
  if (path === 'logout') {
    const [changed] = await db.batch([
      [
        `DELETE FROM credentials WHERE id=? AND (?=0 OR EXISTS(
        SELECT 1 FROM credentials other WHERE other.account=? AND other.kind='device' AND other.id<>? AND other.expires>?))`,
        a.device,
        +(a.admin && a.kind === 'device'),
        a.account,
        a.device,
        now,
      ],
    ]);
    ensure(changed, 409, 'Last administrator device. Connect a second device before signing out.');
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', 0) });
  }
  if (a.kind !== 'device') throw noAccess();
  if (path === 'code') {
    const code = codes(24);
    await db.batch([
      ['DELETE FROM credentials WHERE expires<=?', now],
      [
        "INSERT INTO credentials VALUES(?,?,?,'code',?,?,?,?)",
        codes(12),
        a.account,
        'Web',
        await digest(code),
        a.device,
        now,
        now + 300000,
      ],
    ]);
    return json({ code, expires: now + 300000 });
  }
  const action = str(b.action);
  if (['web-code', 'invite', 'grant', 'revoke', 'account'].includes(action)) {
    const account = slug(b.account);
    if (action === 'grant' || action === 'revoke')
      access(await projects(db, a), slug(b.project), 'manager');
    else ensure(a.admin || (action === 'invite' && account === a.account), 403, 'Access denied');
    ensure(
      !(await one(db, 'SELECT 1 FROM departures WHERE account=?', account)),
      409,
      'Account removed. Use a new ID.',
    );
  }
  const activeAdmin = `EXISTS (SELECT 1 FROM credentials requester JOIN accounts owner ON owner.id=requester.account
    WHERE requester.id=? AND requester.kind='device' AND requester.expires>? AND owner.admin=1)`;
  const log = (detail: string): Stmt => [
    'INSERT INTO access_log(at,actor,action,detail) SELECT ?,?,?,? WHERE changes()>0',
    now,
    a.account,
    action,
    detail,
  ];
  if (action === 'web-code') {
    ensure(a.admin, 403, 'Administrator access required');
    const account = slug(b.account);
    ensure(
      await one(db, 'SELECT 1 FROM accounts WHERE id=? AND admin=0', account),
      404,
      'Member account not found',
    );
    const code = codes(24),
      id = codes(12),
      expires = now + 300000;
    await db.batch([
      [
        "INSERT INTO credentials VALUES(?,?,?,'code',?,?,?,?)",
        id,
        account,
        'Web',
        await digest(code),
        a.device,
        now,
        expires,
      ],
      log(account),
    ]);
    return json({ id, account, code, expires });
  }
  if (action === 'devices') {
    return json(
      await db.all(
        `SELECT id,account,label,kind,created,expires FROM credentials
    WHERE (?=1 OR account=?) AND expires>? ORDER BY created`,
        +a.admin,
        a.account,
        now,
      ),
    );
  }
  if (action === 'revoke-device') {
    const device = str(b.device);
    ensure(device !== a.device, 409, 'Use logout for this device');
    const [count] = await db.batch([
      [
        `DELETE FROM credentials WHERE id=? AND (account=? OR ${activeAdmin})
        AND EXISTS(SELECT 1 FROM credentials c WHERE c.id=? AND c.kind='device' AND c.expires>?)`,
        device,
        a.account,
        a.device,
        now,
        a.device,
        now,
      ],
      log(device),
    ]);
    ensure(count, 404, 'Unknown device');
    return json({ ok: true });
  }
  if (action === 'members') {
    const project = slug(b.project);
    access(await projects(db, a), project, 'manager');
    return json(
      await db.all('SELECT account,role FROM memberships WHERE project=? ORDER BY account', project),
    );
  }
  if (action === 'grant' || action === 'revoke') {
    const account = slug(b.account),
      project = slug(b.project);
    ensure(
      await one(db, 'SELECT 1 FROM accounts WHERE id=? AND admin=0', account),
      404,
      'Member account not found',
    );
    const role = action === 'grant' ? pick(b.role, ['reader', 'member', 'manager'] as const) : 'none';
    const canManage = `EXISTS(SELECT 1 FROM credentials c JOIN accounts actor ON actor.id=c.account
      WHERE c.id=? AND c.kind='device' AND c.expires>? AND
      (actor.admin=1 OR EXISTS(SELECT 1 FROM memberships m WHERE m.account=actor.id AND m.project=? AND m.role='manager')))`;
    const [changed] = await db.batch([
      action === 'grant'
        ? [
            `INSERT INTO memberships SELECT ?,?,? WHERE ${canManage} ON CONFLICT(account,project) DO UPDATE SET role=excluded.role`,
            account,
            project,
            role,
            a.device,
            now,
            project,
          ]
        : [
            `DELETE FROM memberships WHERE account=? AND project=? AND ${canManage}`,
            account,
            project,
            a.device,
            now,
            project,
          ],
      log(account + ' ' + project + ' ' + role),
    ]);
    ensure(changed, 409, 'Permissions changed or access already removed');
    return json({ ok: true });
  }
  if (action === 'invite') {
    const account = slug(b.account),
      code = codes(24),
      id = codes(12);
    ensure(a.admin || account === a.account, 403, 'Invitation denied');
    await db.batch([
      ['INSERT OR IGNORE INTO accounts VALUES(?,0,?)', account, now],
      [
        "INSERT INTO credentials VALUES(?,?,?,'invite',?,?,?,?)",
        id,
        account,
        'Invitation',
        await digest(code),
        a.device,
        now,
        now + 15 * 60000,
      ],
      log(account + ' ' + id),
    ]);
    return json({ id, account, code, expires: now + 15 * 60000 });
  }
  if (!a.admin) throw noAccess();
  if (action === 'remove-account') {
    const account = slug(b.account);
    const state = await one<{ projects: number; credentials: number; claims: number }>(
      db,
      `SELECT (SELECT count(*) FROM memberships WHERE account=a.id) AS projects,
       (SELECT count(*) FROM credentials WHERE account=a.id AND expires>?) AS credentials,
       (SELECT count(*) FROM tickets WHERE json_extract(data,'$.claim.account')=a.id) AS claims
       FROM accounts a WHERE a.id=? AND a.admin=0 AND NOT EXISTS(SELECT 1 FROM departures WHERE account=a.id)`,
      now,
      account,
    );
    ensure(state, 404, 'Member account not found. The administrator account is protected.');
    if (b.apply !== true)
      return json({
        account,
        ...state,
        removed: false,
        notice:
          'Add --apply to revoke all access and permanently reserve this ID. Tickets and history will be preserved.',
      });
    const [removed] = await db.batch([
      [
        `INSERT OR IGNORE INTO departures SELECT id,? FROM accounts WHERE id=? AND admin=0 AND ${activeAdmin}`,
        now,
        account,
        a.device,
        now,
      ],
      log(account),
    ]);
    ensure(removed, 409, 'Account already removed or permissions changed.');
    return json({
      account,
      removed: true,
      claims: state.claims,
      notice: 'Access revoked. Review outstanding claims and reassign remaining tickets.',
    });
  }
  if (action === 'pause') {
    const on = b.on !== false;
    const [changed] = await db.batch([
      [`UPDATE installation SET paused=? WHERE id=1 AND ${activeAdmin}`, +on, a.device, now],
      log(on ? 'on' : 'off'),
      // Every client and board is told: the pause shows, and the work that waited resumes when it ends.
      [
        `INSERT INTO project_activity SELECT id,1 FROM projects WHERE ${activeAdmin} ON CONFLICT(project) DO UPDATE SET version=version+1`,
        a.device,
        now,
      ],
    ]);
    ensure(changed, 409, 'Permissions changed');
    return json({ paused: on });
  }
  if (action === 'account') {
    const account = slug(b.account);
    const [created] = await db.batch([
      [`INSERT OR IGNORE INTO accounts SELECT ?,0,? WHERE ${activeAdmin}`, account, now, a.device, now],
      log(account),
    ]);
    ensure(created, 409, 'Account already exists or permissions changed.');
    return json({ account });
  }
  if (action === 'project' || action === 'update-project') {
    const id = slug(b.project),
      name = str(b.name ?? id, 100),
      summary = str(b.summary ?? '', 400, 0);
    const spaces = list(b.spaces ?? ['default'], 12, 60);
    ensure(spaces.length, 400, 'A workspace is required');
    const parallel = b.parallel === undefined ? undefined : Number(b.parallel);
    ensure(
      parallel === undefined || (Number.isInteger(parallel) && parallel >= 1 && parallel <= 8),
      400,
      'Choose between 1 and 8 tickets at once',
    );
    const questions = b.questions === undefined ? undefined : Number(b.questions);
    ensure(
      questions === undefined || (Number.isInteger(questions) && questions >= 1 && questions <= 100),
      400,
      'Choose between 1 and 100 questions per ticket',
    );
    const approval =
      b.approval === undefined ? undefined : pick(b.approval, ['person', 'checks'] as const);
    let changes;
    try {
      [changes] = await db.batch([
        action === 'project'
          ? [
              `INSERT INTO projects SELECT ?,?,?,?,? WHERE ${activeAdmin}`,
              id,
              name,
              JSON.stringify(spaces),
              summary,
              now,
              a.device,
              now,
            ]
          : [
              `UPDATE projects SET name=coalesce(?,name),spaces=coalesce(?,spaces),summary=coalesce(?,summary) WHERE id=? AND ${activeAdmin}`,
              b.name === undefined ? null : name,
              b.spaces === undefined ? null : JSON.stringify(spaces),
              b.summary === undefined ? null : summary,
              id,
              a.device,
              now,
            ],
        ...(parallel === undefined
          ? []
          : ([
              [
                `INSERT INTO capacity(project,parallel) SELECT ?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=?) AND ${activeAdmin} ON CONFLICT(project) DO UPDATE SET parallel=excluded.parallel`,
                id,
                parallel,
                id,
                a.device,
                now,
              ],
            ] as Stmt[])),
        ...(questions === undefined
          ? []
          : ([
              [
                `INSERT INTO capacity(project,parallel,questions) SELECT ?,1,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=?) AND ${activeAdmin} ON CONFLICT(project) DO UPDATE SET questions=excluded.questions`,
                id,
                questions,
                id,
                a.device,
                now,
              ],
            ] as Stmt[])),
        ...(approval === undefined
          ? []
          : ([
              [
                `INSERT INTO capacity(project,parallel,approval) SELECT ?,1,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=?) AND ${activeAdmin} ON CONFLICT(project) DO UPDATE SET approval=excluded.approval`,
                id,
                approval,
                id,
                a.device,
                now,
              ],
            ] as Stmt[])),
        log(id),
        // More places or another approver let work go on: every client is told.
        ...(action === 'project'
          ? []
          : ([
              [
                `INSERT INTO project_activity SELECT id,1 FROM projects WHERE id=? AND ${activeAdmin} ON CONFLICT(project) DO UPDATE SET version=version+1`,
                id,
                a.device,
                now,
              ],
            ] as Stmt[])),
      ]);
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new Fault(409, 'Project already exists');
      throw e;
    }
    ensure(changes, 404, 'Project not found');
    return json({ id });
  }
  if (action === 'accounts')
    return json(
      await db.all(
        'SELECT id,admin,created FROM accounts WHERE NOT EXISTS(SELECT 1 FROM departures WHERE account=accounts.id) ORDER BY id',
      ),
    );
  if (action === 'log')
    return json(
      await db.all('SELECT at,actor,action,detail FROM access_log ORDER BY id DESC LIMIT 200'),
    );
  throw new Fault(404, 'Unknown operation');
}
/** Whether the administrator paused every launch and resumption. */
export async function paused(db: Store) {
  return !!(await one<{ paused: number }>(db, 'SELECT paused FROM installation WHERE id=1'))?.paused;
}
