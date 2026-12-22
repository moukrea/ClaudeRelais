import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { toolshed } from '../../check.mjs';

test('a tool without a category is refused with the list of the categories', () => {
  const { code, stderr } = toolshed(['tool', 'add', 'Shears']);
  assert.equal(code, 1);
  assert.match(stderr, /^error: invalid_input: .*garden.*$/m);
});

test('the list is the one of the config', () => {
  const { categories } = JSON.parse(readFileSync('config/rules.json', 'utf8'));
  const { stderr } = toolshed(['tool', 'add', 'Shears']);
  for (const name of Array.isArray(categories) ? categories : Object.keys(categories))
    assert.match(stderr, new RegExp(`\\b${name}\\b`));
});
