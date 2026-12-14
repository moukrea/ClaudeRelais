import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { ensure, slug, str, Fault } from '../core/foundation.js';
import { type Client, type Binding, login } from '../local/client.js';
import {
  configPath,
  home,
  machine,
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
  process.stderr.write('Code ou secret (saisie masquée) · ');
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
            reject(new Error('Connexion annulée'));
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
    'Sur un poste dédié uniquement. Toutes les sessions Relais démarreront avec --dangerously-skip-permissions. Claude peut modifier des fichiers et utiliser les accès du poste sans demander confirmation. Les vérifications Git ne constituent pas une isolation.',
  );
  const accept =
    (o.has('dedicated') && o.has('accept')) ||
    (process.stdin.isTTY &&
      (await input('Écrire POSTE DÉDIÉ pour accepter, Entrée pour conserver le mode standard · ')) ===
        'POSTE DÉDIÉ');
  ensure(accept, 400, 'Aucun changement. Pour le mode standard, lancer setup --standard.');
  write(join(home, 'machine.json'), { dedicated: true, label, acceptedAt: new Date().toISOString() });
  return machine();
}
export async function signIn(o: Options) {
  const url = validateUrl(o.need(0, 'URL du Worker')),
    name = slug(o.get('profile') ?? 'cloud');
  ensure(name !== 'local', 400, 'Nom de profil réservé');
  const folder = join(home, 'profiles', name);
  const path = join(folder, 'profile.json'),
    binding = join(folder, 'identity.json');
  ensure(!existsSync(path), 409, 'Profil déjà présent. Utiliser profile use ou un autre nom.');
  const expected = read<Binding | undefined>(binding, undefined);
  ensure(
    !expected || expected.url === url,
    409,
    'Ce profil est lié à une autre URL. Choisir un autre nom de profil.',
  );
  ensure(
    expected || !existsSync(folder) || !readdirSync(folder).length,
    409,
    'Ce profil contient déjà des données locales sans identité vérifiable. Choisir un autre nom de profil.',
  );
  const code = str(await secret(), 256);
  const p = await login(url, code, o.has('bootstrap') ? slug(o.get('account')) : undefined, expected);
  write(binding, { url, account: p.account, instance: p.instance });
  saveProfile(name, p);
  selectProfile(name);
  return { profile: name, url: p.url, device: p.device };
}
export function profiles(o: Options) {
  if (o.args[0] === 'use') {
    selectProfile(slug(o.args[1]));
    return { active: profileName() };
  }
  const folder = join(home, 'profiles');
  const names = new Set(['local', ...(existsSync(folder) ? readdirSync(folder) : [])]);
  return Array.from(names).map((name) => ({
    name,
    active: profileName() === name,
    url:
      read<Partial<Profile>>(join(folder, name, 'profile.json'), {}).url ??
      (name === 'local' ? 'SQLite' : 'Déconnecté'),
  }));
}
export async function logout(c: Client) {
  ensure(c.profile.url, 400, 'Le profil local reste disponible. Utiliser profile use pour changer.');
  try {
    await c.request('/api/auth/logout', {});
  } catch (e) {
    if (!(e instanceof Fault && e.status === 401)) throw e;
  }
  rmSync(configPath(), { force: true });
  selectProfile('local');
  return 'Poste déconnecté et jeton révoqué.';
}
export async function admin(c: Client, o: Options) {
  const cmd = o.need(
    0,
    'account, invite, web-code, grant, revoke, devices, accounts, members, project, revoke-device, log',
  );
  const has = (n: number) => o.need(n, 'compte ou projet');
  switch (cmd) {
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
      throw new Error('Commande admin inconnue');
  }
}
