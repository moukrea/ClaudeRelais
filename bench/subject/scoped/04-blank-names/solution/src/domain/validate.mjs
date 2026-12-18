import { invalidInput } from '../errors.mjs';

// Checks on what callers send. Each helper returns the checked value or
// refuses with invalid_input and a message that names the field.

const MAX_TEXT = 80;
const ID = /^[A-Z][0-9]+$/;

export function requireObject(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw invalidInput('A JSON object is expected');
  }
  return input;
}

// Text is kept without the spaces around it; nothing but spaces is no text.
export function requireText(input, field) {
  const value = typeof input[field] === 'string' ? input[field].trim() : input[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`"${field}" is required`);
  }
  if (value.length > MAX_TEXT) {
    throw invalidInput(`"${field}" is too long (${MAX_TEXT} characters at most)`);
  }
  return value;
}

export function requireId(input, field) {
  const value = input[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`"${field}" is required`);
  }
  if (!ID.test(value)) {
    throw invalidInput(`"${field}" is not an id: ${value}`);
  }
  return value;
}

export function requireOneOf(input, field, allowed) {
  const value = input[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw invalidInput(`"${field}" is required`);
  }
  if (!allowed.includes(value)) {
    throw invalidInput(`"${field}" must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

// Filters arrive as text ("true" / "false") from a query string, or as real
// booleans from the command line. Absent means "do not filter".
export function optionalFlag(value, field) {
  if (value === undefined || value === null) return undefined;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  throw invalidInput(`"${field}" must be true or false`);
}
