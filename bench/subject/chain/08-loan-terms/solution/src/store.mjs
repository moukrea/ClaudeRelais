import fs from 'node:fs';
import path from 'node:path';
import { ToolshedError } from './errors.mjs';

// The whole library lives in one JSON file (see README, "Data file"). It is
// read at the start of every request or command and written back in one piece
// after every change, so the server and the command line can work on the same
// file one after the other.

// Version 2 is what is written. Version 1 is still read: see migrate.mjs.
export const FORMAT_VERSION = 2;
export const READABLE_VERSIONS = [1, 2];

const ID_PREFIX = { member: 'M', tool: 'T', loan: 'L', payment: 'P', reservation: 'R' };
const COLLECTIONS = ['members', 'tools', 'loans', 'payments', 'reservations'];

export function emptyState() {
  return {
    version: FORMAT_VERSION,
    counters: { member: 0, tool: 0, loan: 0, payment: 0, reservation: 0 },
    members: [],
    tools: [],
    loans: [],
    payments: [],
    reservations: [],
  };
}

function corrupt(file, why) {
  return new ToolshedError(500, 'corrupt_data', `${file}: ${why}`);
}

function readCounters(raw, file) {
  const counters = emptyState().counters;
  if (raw === undefined) return counters;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw corrupt(file, '"counters" is not an object');
  }
  for (const kind of Object.keys(counters)) {
    if (raw[kind] === undefined) continue;
    if (!Number.isInteger(raw[kind]) || raw[kind] < 0) {
      throw corrupt(file, `counter "${kind}" is not a whole number`);
    }
    counters[kind] = raw[kind];
  }
  return counters;
}

// Turns the text of a data file into a state object, or says why it cannot.
// Collections and counters that are missing are read as empty: a file written
// by an earlier release must keep loading. The state keeps the version of the
// file it came from; upgradeState (migrate.mjs) brings it to the current one.
export function parseState(text, file = 'data file') {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw corrupt(file, 'not valid JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw corrupt(file, 'not a JSON object');
  }
  if (!READABLE_VERSIONS.includes(data.version)) {
    const found = JSON.stringify(data.version);
    throw new ToolshedError(
      500,
      'unsupported_version',
      `${file}: data format version ${found} is not supported (this release reads versions ${READABLE_VERSIONS.join(' and ')})`,
    );
  }
  const state = { ...data, counters: readCounters(data.counters, file) };
  for (const name of COLLECTIONS) {
    if (data[name] === undefined) {
      state[name] = [];
    } else if (!Array.isArray(data[name])) {
      throw corrupt(file, `"${name}" is not a list`);
    }
  }
  return state;
}

// A file that does not exist yet is an empty library; it appears at the first change.
export function loadState(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState();
    throw error;
  }
  return parseState(text, file);
}

// Writes next to the target and renames, so a crash never leaves half a file.
export function saveState(file, state) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const draft = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(draft, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(draft, file);
}

// Ids are a letter and a running number: M1, T7, L42, P3, R5. The counter holds the
// last number handed out for each kind.
export function nextId(state, kind) {
  const prefix = ID_PREFIX[kind];
  if (prefix === undefined) throw new Error(`no id prefix for ${kind}`);
  state.counters[kind] += 1;
  return `${prefix}${state.counters[kind]}`;
}
