import { ui } from '../local/i18n.js';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { ensure, slug, str, Fault } from '../core/foundation.js';
import { type Client, type Binding, login } from '../local/client.js';
import {
  configPath,
  defaultProfile,
  home,
  machine,
  pinnedProfile,
  pinPlan,
  applyPin,
  profileName,
  read,
  saveProfile,
  selectProfile,
  validateUrl,
  write,
  type Profile,
} from '../local/config.js';
import { type Options } from './options.js';
export async function stdin() {
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
    ensure(data.length <= 200000, 413);
  }
  return data.trim();
}
export async function input(text: string) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question(text)).trim();
  } finally {
    rl.close();
  }
}
async function secret() {
  if (!process.stdin.isTTY) return stdin();
  process.stderr.write(ui('Code or secret (hidden) · '));
  const wasRaw = process.stdin.isRaw;
  process.stdin.setRawMode(true);
  process.stdin.resume();
  try {
    return await new Promise<string>((resolve, reject) => {
      let current = '';
      const onData = (chunk: Buffer) => {
        for (const c of chunk.toString()) {
          if (c === '\x03' || c === '\x04') {
            process.stdin.off('data', onData);
            reject(new Error(ui('Sign-in cancelled')));
            return;
          }
          if (c === '\n' || c === '\r') {
            process.stdin.off('data', onData);
            resolve(current.trim());
            return;
          }
          if (c === '\x7f' || c === '\b') current = current.slice(0, -1);
          else if (c >= ' ' && current.length < 257) current += c;
        }
      };
      process.stdin.on('data', onData);
    });
  } finally {
    process.stdin.setRawMode(wasRaw);
    process.stdin.pause();
    process.stderr.write('\n');
  }
}
export async function configure(o: Options) {
  const label = o.has('label') ? str(o.get('label'), 64) : machine().label;
  if (o.has('standard')) {
    write(join(home, 'machine.json'), { dedicated: false, label });
    return machine();
  }
  console.error(
    ui(
      'Dedicated machines only. Every Relais session will use --dangerously-skip-permissions. Claude can modify files and use this device’s credentials without asking. Git checks do not isolate the session.',
    ),
  );
  const accept =
    (o.has('dedicated') && o.has('accept')) ||
    (process.stdin.isTTY &&
      (await input(
        ui('Type DEDICATED MACHINE to accept, or press Enter to keep standard permissions · '),
      )) === ui('DEDICATED MACHINE'));
  ensure(accept, 400, ui('No changes made. Run setup --standard to use standard permissions.'));
  write(join(home, 'machine.json'), { dedicated: true, label, acceptedAt: new Date().toISOString() });
  return machine();
}
export async function signIn(o: Options) {
  const url = validateUrl(o.need(0, ui('Worker URL'))),
    name = slug(o.get('profile') ?? 'cloud');
  ensure(name !== 'local', 400, ui('Reserved profile name'));
  const folder = join(home, 'profiles', name);
  const path = join(folder, 'profile.json'),
    binding = join(folder, 'identity.json');
  ensure(!existsSync(path), 409, ui('Profile already exists. Use profile use or choose a new name.'));
  const expected = read<Binding | undefined>(binding, undefined);
  ensure(
    !expected || expected.url === url,
    409,
    ui('This profile uses a different URL. Choose another profile name.'),
  );
  ensure(
    expected || !existsSync(folder) || !readdirSync(folder).length,
    409,
    ui('This profile has local data with no verifiable identity. Choose another profile name.'),
  );
  const code = str(await secret(), 256);
  const p = await login(url, code, o.has('bootstrap') ? slug(o.get('account')) : undefined, expected);
  write(binding, { url, account: p.account, instance: p.instance });
  saveProfile(name, p);
  selectProfile(name);
  return { profile: name, url: p.url, device: p.device };
}
export function profiles(o: Options) {
  if (o.args[0] === 'pin' || o.args[0] === 'unpin') {
    const pin = o.args[0] === 'pin';
    ensure(o.args.length <= (pin ? 2 : 1), 400, ui('Use profile pin [NAME] or profile unpin.'));
    const name = pin ? slug(o.args[1] ?? profileName()) : undefined;
    return applyPin(pinPlan(process.cwd(), name));
  }
  if (o.args[0] === 'use') {
    selectProfile(slug(o.args[1]));
    const active = profileName();
    return {
      active,
      ...(active !== defaultProfile()
        ? { defaultProfile: defaultProfile(), pinnedAt: pinnedProfile()?.path }
        : {}),
    };
  }
  const folder = join(home, 'profiles');
  const names = new Set(['local', ...(existsSync(folder) ? readdirSync(folder) : [])]);
  const pin = pinnedProfile();
  return Array.from(names).map((name) => ({
    name,
    active: profileName() === name,
    defaultProfile: defaultProfile() === name,
    pinnedAt: pin?.profile === name ? pin.path : '',
    url:
      read<Partial<Profile>>(join(folder, name, 'profile.json'), {}).url ??
      (name === 'local' ? 'SQLite' : ui('Signed out')),
  }));
}
export async function logout(c: Client) {
  ensure(c.profile.url, 400, ui('The local profile stays available. Switch with profile use.'));
  try {
    await c.request('/api/auth/logout', {});
  } catch (e) {
    if (!(e instanceof Fault && e.status === 401)) throw e;
  }
  rmSync(configPath(), { force: true });
  selectProfile('local');
  return ui('Device signed out and token revoked.');
}
export async function admin(c: Client, o: Options) {
  const cmd = o.need(
    0,
    'account, invite, web-code, grant, revoke, devices, accounts, members, project, revoke-device, remove-account, log',
  );
  const has = (n: number) => o.need(n, ui('account or project'));
  switch (cmd) {
    case 'remove-account':
      ensure(o.args.length === 2, 400, ui('Specify just one account to remove.'));
      return c.admin(cmd, { account: has(1), apply: o.has('apply') });
    case 'web-code':
    case 'account':
    case 'invite':
      return c.admin(cmd, { account: has(1) });
    case 'user':
      ensure(has(1) === 'add');
      return c.admin('invite', { account: has(2) });
    case 'grant':
      return c.admin(cmd, { account: has(1), project: has(2), role: has(3) });
    case 'revoke':
      return c.admin(cmd, { account: has(1), project: has(2) });
    case 'revoke-device':
      return c.admin(cmd, { device: has(1) });
    case 'project':
    case 'update-project':
      return c.admin(cmd, {
        project: has(1),
        name: o.get('name'),
        spaces: o.many('space'),
        summary: o.get('summary'),
      });
    case 'members':
      return c.admin(cmd, { project: has(1) });
    case 'log':
    case 'accounts':
    case 'devices':
      return c.admin(cmd);
    default:
      throw new Error(ui('Unknown admin command'));
  }
}
