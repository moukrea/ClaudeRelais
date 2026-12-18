// A node:test reporter that prints one JSON line per test:
//
//   { "name": "<test name>", "ok": true | false, "error": "<the failure, on one line>" }
//
// Use it on one hidden test file at a time, from the root of the project under test:
//
//   node --test-reporter=<url of this file> --test-reporter-destination=stdout <file>.test.mjs
//
// Suites and the per-file wrappers some Node versions emit are left out: what remains is exactly the
// names that criteria.json refers to.

function oneLine(error) {
  const cause = error?.cause ?? error;
  const text = String(cause?.message ?? cause ?? '');
  return text.replace(/\s+/g, ' ').trim().slice(0, 300);
}

export default async function* testEvents(source) {
  for await (const event of source) {
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const { name, details, file } = event.data;
    if (details?.type === 'suite') continue;
    if (typeof file === 'string' && name === file) continue;
    const ok = event.type === 'test:pass';
    const line = ok ? { name, ok } : { name, ok, error: oneLine(details?.error) };
    yield `${JSON.stringify(line)}\n`;
  }
}
