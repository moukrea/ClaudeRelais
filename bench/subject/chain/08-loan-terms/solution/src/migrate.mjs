import fs from 'node:fs';
import { termsOf } from './domain/terms.mjs';
import { ToolshedError } from './errors.mjs';
import { FORMAT_VERSION, parseState, saveState } from './store.mjs';

// From version 1 to version 2 of the data file: every loan carries its terms.
//
// The service upgrades in memory whatever it loads (upgradeState), so a
// version 1 file works as it is and becomes version 2 the first time it is
// written. `migrate` does the same on purpose, and keeps the original.

// Brings a loaded state to the current version. Returns true when it was older.
export function upgradeState(state, config) {
  if (state.version === FORMAT_VERSION) return false;
  for (const loan of state.loans) loan.terms = termsOf(state, config, loan);
  state.version = FORMAT_VERSION;
  return true;
}

export function backupFile(file) {
  return `${file}.v1.bak`;
}

// Rewrites `file` at the current version. A file that is older is first copied,
// byte for byte, next to itself; a file that is current is left alone.
export function migrateFile(file, config) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new ToolshedError(404, 'not_found', `There is no data file at ${file}`);
  }
  const state = parseState(text, file);
  const from = state.version;
  if (!upgradeState(state, config))
    return { file, from, to: FORMAT_VERSION, migrated: false, backup: null };
  fs.copyFileSync(file, backupFile(file));
  saveState(file, state);
  return { file, from, to: FORMAT_VERSION, migrated: true, backup: backupFile(file) };
}
