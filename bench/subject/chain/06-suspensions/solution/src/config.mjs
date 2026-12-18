import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// The numbers the shed has agreed on live in config/rules.json, next to the
// rules document. The service and the rules card both read them from there.

const DEFAULT_FILE = fileURLToPath(new URL('../config/rules.json', import.meta.url));

export class ConfigError extends Error {
  constructor(message) {
    super(`config/rules.json: ${message}`);
    this.name = 'ConfigError';
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Reads raw[key] as a positive whole number; `where` names the place for messages.
function positiveInteger(raw, key, where = '') {
  const value = isObject(raw) ? raw[key] : undefined;
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError(`"${where}${key}" must be a positive whole number`);
  }
  return value;
}

function wholeNumber(raw, key) {
  const value = isObject(raw) ? raw[key] : undefined;
  if (!Number.isInteger(value) || value < 0) {
    throw new ConfigError(`"${key}" must be a whole number, zero or more`);
  }
  return value;
}

// The shape the service works with:
//
//   categories   { <name>: { loanDays, maxLoans, lateFeeCents, feeCapCents } }
//                per tool category: loan period, tools at a time, late fee per
//                day and the most one loan can cost
//   maxLoans     tools a member can have at a time, all categories together
//   newMember    { days, maxLoans }  the limit during a member's first days
//   graceDays    days a tool can be late for free
//   feeRoundingCents
//                the fee of each loan is rounded down to a multiple of this
//   holdDays     days a returned tool is held for the first in its queue
//   maxRenewals  times one loan can be renewed
//   suspension   { owedCents, lateDays, days }  owing this much suspends a
//                member; so does a return more than lateDays days late, for
//                `days` days
export function parseConfig(raw) {
  if (!isObject(raw)) throw new ConfigError('must be a JSON object');
  if (!isObject(raw.categories) || Object.keys(raw.categories).length === 0) {
    throw new ConfigError('"categories" must give the numbers of each category');
  }
  const categories = {};
  for (const [name, numbers] of Object.entries(raw.categories)) {
    if (!/^[a-z]+$/.test(name)) {
      throw new ConfigError(`"${name}" is not a category name (lower-case letters only)`);
    }
    const where = `categories.${name}.`;
    categories[name] = {
      loanDays: positiveInteger(numbers, 'loanDays', where),
      maxLoans: positiveInteger(numbers, 'maxLoans', where),
      lateFeeCents: positiveInteger(numbers, 'lateFeeCents', where),
      feeCapCents: positiveInteger(numbers, 'feeCapCents', where),
    };
  }
  return {
    categories,
    maxLoans: positiveInteger(raw, 'maxLoans'),
    newMember: {
      days: positiveInteger(raw.newMember, 'days', 'newMember.'),
      maxLoans: positiveInteger(raw.newMember, 'maxLoans', 'newMember.'),
    },
    graceDays: wholeNumber(raw, 'graceDays'),
    feeRoundingCents: positiveInteger(raw, 'feeRoundingCents'),
    holdDays: positiveInteger(raw, 'holdDays'),
    maxRenewals: wholeNumber(raw, 'maxRenewals'),
    suspension: {
      owedCents: positiveInteger(raw.suspension, 'owedCents', 'suspension.'),
      lateDays: positiveInteger(raw.suspension, 'lateDays', 'suspension.'),
      days: positiveInteger(raw.suspension, 'days', 'suspension.'),
    },
  };
}

export function categoryNames(config) {
  return Object.keys(config.categories).sort();
}

export function loadConfig(file = DEFAULT_FILE) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ConfigError(`cannot be read (${error.message})`);
  }
  return parseConfig(raw);
}
