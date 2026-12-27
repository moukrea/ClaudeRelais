import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  mkdtempSync,
  renameSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir, homedir } from 'node:os';
const { RELAIS_LANG, LC_ALL, LC_MESSAGES, LANG } = process.env;
const french =
  RELAIS_LANG === 'fr' ||
  (RELAIS_LANG !== 'en' && /^fr(?:$|[-_.@])/i.test(LC_ALL || LC_MESSAGES || LANG || ''));
const msg = (en, fr) => (french ? fr : en);
process.umask(0o077);
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const wrangler = resolve('node_modules/.bin/wrangler');
const args = process.argv.slice(2);
if (args.some((x) => !['--bootstrap', '--dry-run'].includes(x)))
  throw new Error(
    msg(
      'Unknown deployment flag. Use --dry-run to preview.',
      'Option de déploiement inconnue. Utiliser --dry-run pour un aperçu.',
    ),
  );
const dry = args.includes('--dry-run');
const prod = 'wrangler.production.json';
const existing = existsSync(prod);
const options = {
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  stdio: 'inherit',
};
const run = (args, opts = {}) => execFileSync(wrangler, args, { ...options, ...opts });
if (!existsSync(wrangler))
  throw new Error(
    msg('Run npm ci in the ClaudeRelais repository.', 'Lancer npm ci dans le dépôt ClaudeRelais.'),
  );
const template = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
// Older installations already own a D1 database and may have custom routes
// and bindings. Append only the new listener and its tagged migration.
let preview;
if (existing) {
  const config = JSON.parse(readFileSync(prod, 'utf8'));
  const before = JSON.stringify(config);
  const binding = template.durable_objects.bindings[0],
    migration = template.migrations[0];
  config.durable_objects ??= {};
  const bindings = (config.durable_objects.bindings ??= []),
    migrations = (config.migrations ??= []);
  const prior = bindings.find((b) => b.name === binding.name);
  const tag = migrations.find((m) => m.tag === migration.tag);
  if (
    (prior && (prior.class_name !== binding.class_name || prior.script_name)) ||
    (tag && !tag.new_sqlite_classes?.includes(binding.class_name)) ||
    (!tag &&
      migrations.some((m) =>
        [...(m.new_classes ?? []), ...(m.new_sqlite_classes ?? [])].includes(binding.class_name),
      ))
  )
    throw new Error(
      msg(
        'Conflicting LIVE binding or migration. Check wrangler.production.json.',
        'Conflit de liaison LIVE ou de migration. Vérifier wrangler.production.json.',
      ),
    );
  if (!prior) bindings.push(binding);
  if (!tag) migrations.push(migration);
  if (JSON.stringify(config) !== before) {
    const file = '.relais-build-' + randomBytes(12).toString('hex') + '.json';
    writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    if (dry) preview = file;
    else renameSync(file, prod);
  }
}
if (dry) {
  try {
    run(['deploy', '--dry-run', '--config', preview ?? (existing ? prod : 'wrangler.jsonc')]);
  } finally {
    if (preview) rmSync(preview, { force: true });
  }
  process.exit(0);
}
if (!existing) {
  const name = process.env.RELAIS_WORKER || 'claude-relais-' + randomBytes(4).toString('hex');
  if (!/^[a-z][a-z0-9-]{2,52}$/.test(name))
    throw new Error(msg('Invalid RELAIS_WORKER name', 'Nom RELAIS_WORKER invalide'));
  const db = template.d1_databases[0];
  template.name = name;
  db.database_name = process.env.RELAIS_DATABASE || name;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(db.database_name))
    throw new Error(msg('Invalid RELAIS_DATABASE name', 'Nom RELAIS_DATABASE invalide'));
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
    throw new Error(
      msg(
        'Check wrangler d1 list and retry with RELAIS_D1_ID.',
        'Vérifier wrangler d1 list et réessayer avec RELAIS_D1_ID.',
      ),
    );
  db.database_id = id;
  writeFileSync(prod, JSON.stringify(template, null, 2) + '\n', { flag: 'wx' });
}
const { name } = JSON.parse(readFileSync(prod, 'utf8'));
if (!/^[a-z][a-z0-9-]{2,52}$/.test(name))
  throw new Error(msg('Invalid Worker name', 'Nom de Worker invalide'));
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
    console.log(
      msg(
        '\nAfter deployment replace URL and account in the following command.',
        '\nAprès déploiement, remplacer URL et compte dans la commande suivante.',
      ),
    );
    console.log(
      'claude-relais login URL --profile ' +
        msg('team --bootstrap --account account', 'equipe --bootstrap --account compte') +
        ' < ' +
        JSON.stringify(secretPath),
    );
    console.log(
      msg(
        '\nOnce whoami says admin · yes, delete this file and run the following command.',
        '\nDès que whoami affiche administrateur · oui, supprimer ce fichier et lancer la commande suivante.',
      ),
    );
    console.log('npx wrangler secret delete RELAIS_BOOTSTRAP --config ' + prod);
  }
} finally {
  rmSync(tmp, { force: true, recursive: true });
}
