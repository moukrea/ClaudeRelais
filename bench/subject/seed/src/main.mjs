import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// True when the module at `metaUrl` is the script Node was started with, as
// opposed to a module another file imports. Paths are resolved first, so it
// also holds when the project sits behind a symbolic link.
export function isMain(metaUrl) {
  if (process.argv[1] === undefined) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}
