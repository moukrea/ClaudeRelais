import { ToolshedError } from './errors.mjs';

// The service counts in whole days. "Today" is the UTC date of the current
// instant. TOOLSHED_NOW replaces that instant (see README, "Test clock"); it is
// read every time the date is needed and never cached.

export function now(env = process.env) {
  const override = env.TOOLSHED_NOW;
  if (override === undefined || override === '') return new Date();
  const instant = new Date(override);
  if (Number.isNaN(instant.getTime())) {
    throw new ToolshedError(500, 'invalid_clock', `TOOLSHED_NOW is not a date: ${override}`);
  }
  return instant;
}

export function today(env = process.env) {
  return now(env).toISOString().slice(0, 10);
}
