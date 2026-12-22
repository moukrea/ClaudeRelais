import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LIBRARY, toolshed } from '../../check.mjs';

const report = (library) => JSON.parse(toolshed(['report', '--json'], library).stdout);

test('the report lists the tools nobody ever borrowed, in order', () => {
  // T3 came back: it was borrowed.
  assert.deepEqual(report().neverBorrowed, ['T4']);
  const more = { id: 'T5', name: 'Shears', category: 'garden' };
  const library = { ...LIBRARY, tools: [more, ...LIBRARY.tools] };
  assert.deepEqual(report(library).neverBorrowed, ['T5', 'T4']);
});

test('a library without loans lists every tool', () => {
  assert.deepEqual(report({ ...LIBRARY, loans: [] }).neverBorrowed, ['T1', 'T2', 'T3', 'T4']);
});

test('there is no tool unused command', () => {
  assert.equal(toolshed(['tool', 'unused']).code, 2);
  assert.doesNotMatch(toolshed(['help']).stdout, /tool unused/);
  assert.doesNotMatch(readFileSync('README.md', 'utf8'), /tool unused/);
});

test('the README describes neverBorrowed', () => {
  assert.match(readFileSync('README.md', 'utf8'), /\bneverBorrowed\b/);
});
