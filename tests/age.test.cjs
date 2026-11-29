const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateAge } = require('../dist/shared/age');

for (const [birth, today, age] of [
  ['1998-04-12', '2026-04-12', 28],
  ['1998-04-12', '2026-04-11', 27],
  ['1998-04-12', '2026-04-13', 28],
  ['2000-02-29', '2024-02-29', 24],
  ['2000-02-29', '2025-02-28', 24],
  ['2000-02-29', '2025-03-01', 25],
  ['1900-01-01', '2020-01-01', 120],
  ['2025-12-31', '2026-01-01', 0],
]) {
  test(`age for ${birth} on ${today}`, () => assert.equal(calculateAge(birth, today), age));
}
