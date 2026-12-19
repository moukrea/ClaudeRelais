import { today } from './clock.mjs';
import { settleHolds } from './domain/holds.mjs';
import { upgradeState } from './migrate.mjs';
import { loadState, saveState } from './store.mjs';

// One unit of work on the data file, for a request of the API or a command of
// the command line: the file is loaded, brought up to date with today's date,
// worked on, and written back only if something changed.

export function openSession({ dataFile, config, env = process.env }) {
  const session = { dataFile, state: loadState(dataFile), config, today: today(env), changed: false };
  // An older file is brought to the current version in memory only: it is
  // written back, at that version, when something actually changes.
  upgradeState(session.state, config);
  // Holds run out with time alone; catch up before anything looks at the state.
  if (settleHolds(session.state, config, session.today)) session.changed = true;
  return session;
}

export function closeSession(session) {
  if (session.changed) saveState(session.dataFile, session.state);
}
