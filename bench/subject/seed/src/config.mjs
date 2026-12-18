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

function positiveInteger(raw, key) {
  const value = raw[key];
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError(`"${key}" must be a positive whole number`);
  }
  return value;
}

export function parseConfig(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError('must be a JSON object');
  }
  const categories = raw.categories;
  if (!Array.isArray(categories) || categories.length === 0) {
    throw new ConfigError('"categories" must be a list of category names');
  }
  for (const name of categories) {
    if (typeof name !== 'string' || !/^[a-z]+$/.test(name)) {
      throw new ConfigError(`"${name}" is not a category name (lower-case letters only)`);
    }
  }
  return {
    categories: [...categories],
    loanDays: positiveInteger(raw, 'loanDays'),
    maxLoans: positiveInteger(raw, 'maxLoans'),
  };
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
