import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { ensure } from '../core/foundation.js';
import { installDir } from '../local/store.js';
import { type Client } from '../local/client.js';
import { type Options } from './options.js';
export async function store(_c: Client, o: Options) {
  ensure(o.args[0] === 'deploy', 400, 'Commande attendue · store deploy');
  execFileSync(
    process.execPath,
    [resolve(installDir, 'scripts/deploy.mjs'), ...(o.has('dry-run') ? ['--dry-run'] : [])],
    { stdio: 'inherit', cwd: installDir },
  );
  return 'Opération terminée.';
}
