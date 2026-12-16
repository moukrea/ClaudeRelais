import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

// The API reference is a contract. These checks fail when a ticket action, an
// admin action or a route is added to the store without being documented, or
// when the two languages stop saying the same thing.
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const found = (text, pattern) => [...new Set([...text.matchAll(pattern)].map((m) => m[1]))].sort();
const section = (doc, title) => {
  const from = doc.indexOf('### `' + title + '`');
  assert.ok(from >= 0, 'Missing section ' + title);
  const to = doc.indexOf('\n### ', from + 1);
  return doc.slice(from, to < 0 ? undefined : to);
};
// The first column of the tables, up to the paragraph that details submit.
const rows = (text) => found(text.split('\n`submit` ')[0], /^\| `([a-z-]+)` +\|/gm);
const en = read('docs/api.md'),
  fr = read('docs/api.fr.md');

test('The API reference lists the same routes and actions in both languages', () => {
  const routes = /^### `((?:GET|POST) \/api\/[^`]+)`/gm;
  assert.deepEqual(found(fr, routes), found(en, routes));
  for (const title of ['POST /api/tickets/ID/ACTION', 'POST /api/admin'])
    assert.deepEqual(rows(section(fr, title)), rows(section(en, title)));
});

test('The API reference names every ticket action the store accepts', () => {
  const lifecycle = read('src/core/lifecycle.ts');
  const accepted = [
    ...new Set([
      ...found(lifecycle, /case '([a-z-]+)'/g),
      ...found(lifecycle, /action === '([a-z-]+)'/g),
      'follow',
    ]),
  ].sort();
  assert.deepEqual(rows(section(en, 'POST /api/tickets/ID/ACTION')), accepted);
});

test('The API reference names every admin action the store accepts', () => {
  const access = read('src/core/access.ts');
  const accepted = found(
    access.slice(access.indexOf('const action = str(b.action)')),
    /'([a-z-]+)'/g,
  ).filter((name) => new RegExp("action === '" + name + "'").test(access));
  assert.deepEqual(rows(section(en, 'POST /api/admin')), accepted);
});

test('The API reference states the version both stores report', () => {
  const stated = Number(/"version":(\d+)/.exec(en)?.[1]);
  assert.equal(Number(/version: (\d+)/.exec(read('src/core/api.ts'))?.[1]), stated);
  assert.equal(Number(/"version":(\d+)/.exec(read('crates/relais/src/store/route.rs'))?.[1]), stated);
  assert.ok(fr.includes('"version":' + stated));
});
