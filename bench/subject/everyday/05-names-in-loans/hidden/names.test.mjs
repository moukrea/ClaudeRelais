import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIBRARY, toolshed } from '../../check.mjs';

test('the loans list shows the name of the member beside the id', () => {
  for (const [args, shown] of [
    [['loans'], ['L1', 'L2', 'L3']],
    [['loans', '--member', 'M2'], ['L2']],
  ]) {
    const { code, stdout, stderr } = toolshed(args);
    assert.equal(code, 0, stderr);
    for (const id of shown) {
      const loan = LIBRARY.loans.find((each) => each.id === id);
      const { name } = LIBRARY.members.find((each) => each.id === loan.memberId);
      const line = stdout.split('\n').find((each) => new RegExp(`\\b${id}\\b`).test(each)) ?? '';
      assert.ok(line.includes(name), `no "${name}" on the line of ${id}: ${line}`);
      assert.match(line, new RegExp(`\\b${loan.memberId}\\b`));
    }
  }
});

test('the JSON of the loans list keeps every field', () => {
  const list = JSON.parse(toolshed(['loans', '--json']).stdout);
  assert.equal(list.length, LIBRARY.loans.length);
  for (const [index, loan] of LIBRARY.loans.entries())
    for (const [key, value] of Object.entries(loan)) assert.equal(list[index][key], value, key);
});
