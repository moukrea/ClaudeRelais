import assert from 'node:assert/strict';
import { test } from 'node:test';
import { today } from '../src/clock.mjs';
import { addDays, daysBetween, formatLong, isIsoDate, weekdayName } from '../src/dates.mjs';

test('isIsoDate accepts real calendar dates only', () => {
  assert.equal(isIsoDate('2026-03-02'), true);
  assert.equal(isIsoDate('2028-02-29'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('2026-3-2'), false);
  assert.equal(isIsoDate('02/03/2026'), false);
  assert.equal(isIsoDate(20260302), false);
});

test('daysBetween counts whole days in both directions', () => {
  assert.equal(daysBetween('2026-03-02', '2026-03-02'), 0);
  assert.equal(daysBetween('2026-03-02', '2026-03-16'), 14);
  assert.equal(daysBetween('2026-03-16', '2026-03-02'), -14);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('addDays moves a date forwards and backwards', () => {
  assert.equal(addDays('2026-03-02', 0), '2026-03-02');
  assert.equal(addDays('2026-03-02', 14), '2026-03-16');
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
});

test('weekdayName and formatLong name the day', () => {
  assert.equal(weekdayName('2026-03-01'), 'Sunday');
  assert.equal(weekdayName('2026-03-02'), 'Monday');
  assert.equal(formatLong('2026-03-02'), 'Monday 2 March 2026');
});

test('today follows TOOLSHED_NOW, as a date or a UTC date-time', () => {
  assert.equal(today({ TOOLSHED_NOW: '2026-03-02' }), '2026-03-02');
  assert.equal(today({ TOOLSHED_NOW: '2026-03-20T23:59:00Z' }), '2026-03-20');
  assert.match(today({}), /^\d{4}-\d{2}-\d{2}$/);
  assert.throws(() => today({ TOOLSHED_NOW: 'tomorrow' }), { code: 'invalid_clock' });
});
