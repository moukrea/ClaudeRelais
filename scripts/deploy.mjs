import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir, homedir } from 'node:os';
process.umask(0o077);
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const wrangler = resolve('node_modules/.bin/wrangler');
const args = process.argv.slice(2);
if (args.some((x) => !['--bootstrap', '--dry-run'].includes(x)))
  throw new Error('Drapeau de déploiement inconnu. Utiliser --dry-run pour une simulation.');
const dry = args.includes('--dry-run');
const prod = 'wrangler.production.json';
const existing = existsSync(prod);
const options = {
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  stdio: 'inherit',
};
const run = (args, opts = {}) => execFileSync(wrangler, args, { ...options, ...opts });
if (!existsSync(wrangler)) throw new Error('Dans le dépôt de Claude Relais, exécuter npm ci.');
if (dry) {
  run(['deploy', '--dry-run', '--config', existing ? prod : 'wrangler.jsonc']);
  process.exit(0);
}
if (!existing) {
  const name = process.env.RELAIS_WORKER || 'claude-relais-' + randomBytes(4).toString('hex');
  if (!/^[a-z][a-z0-9-]{2,52}$/.test(name)) throw new Error('Nom RELAIS_WORKER invalide');
  const template = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
  const db = template.d1_databases[0];
  template.name = name;
  db.database_name = process.env.RELAIS_DATABASE || name;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(db.database_name))
    throw new Error('Nom RELAIS_DATABASE invalide');
  let id = process.env.RELAIS_D1_ID;
  if (!id) {
    run([
      'd1',
      'create',
      db.database_name,
      '--no-update-config',
      ...(process.env.RELAIS_JURISDICTION ? ['--jurisdiction', process.env.RELAIS_JURISDICTION] : []),
    ]);
    const info = JSON.parse(
      run(['d1', 'info', db.database_name, '--json'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
      }),
    );
    const metadata = Array.isArray(info) ? info[0] : info;
    id = metadata?.uuid ?? metadata?.id;
  }
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id ?? ''))
    throw new Error('Relancer avec RELAIS_D1_ID après consultation de wrangler d1 list.');
  db.database_id = id;
  writeFileSync(prod, JSON.stringify(template, null, 2) + '\n', { flag: 'wx' });
}
const { name } = JSON.parse(readFileSync(prod, 'utf8'));
if (!/^[a-z][a-z0-9-]{2,52}$/.test(name)) throw new Error('Nom du Worker invalide');
const folder = join(
  process.env.RELAIS_HOME ??
    join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'claude-relais'),
  'bootstrap',
);
const secretPath = join(folder, name + '.txt');
if (!existing || args.includes('--bootstrap')) {
  mkdirSync(folder, { mode: 0o700, recursive: true });
  if (!existsSync(secretPath))
    writeFileSync(secretPath, randomBytes(32).toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
}
const extra = [],
  tmp = mkdtempSync(join(tmpdir(), 'relais-deploy-'));
try {
  if (existsSync(secretPath)) {
    const file = join(tmp, 'secrets.json');
    writeFileSync(file, JSON.stringify({ RELAIS_BOOTSTRAP: readFileSync(secretPath, 'utf8').trim() }), {
      mode: 0o600,
    });
    extra.push('--secrets-file', file);
  }
  run(['d1', 'migrations', 'apply', 'DB', '--remote', '--config', prod]);
  run(['deploy', '--config', prod, ...extra]);
  if (extra.length) {
    console.log('\nAprès publication, remplacer URL et compte dans la commande suivante.');
    console.log(
      'claude-relais login URL --profile cloud --bootstrap --account compte < ' +
        JSON.stringify(secretPath),
    );
    console.log(
      'Après connexion, supprimer ce fichier et retirer le secret via wrangler secret delete RELAIS_BOOTSTRAP --config ' +
        prod +
        '.',
    );
  }
} finally {
  rmSync(tmp, { force: true, recursive: true });
}
