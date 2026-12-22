import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EMPTY, toolshed } from '../../check.mjs';

const report = (library) => JSON.parse(toolshed(['report', '--json'], library).stdout);

test('the report counts the tools on the shelf', () => {
  const { today, members, tools, onLoan, onShelf } = report();
  assert.deepEqual([today, members, tools, onLoan, onShelf], ['2026-03-10', 2, 4, 2, 2]);
});

test('an empty library has none', () => {
  assert.equal(report(EMPTY).onShelf, 0);
});

test('the README describes onShelf', () => {
  assert.match(readFileSync('README.md', 'utf8'), /\bonShelf\b/);
});
