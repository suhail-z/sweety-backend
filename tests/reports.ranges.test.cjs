const assert = require('node:assert/strict');
const { test } = require('node:test');
const { formatPeriodLabel, getReportRange } = require('../dist/modules/reports/reports.ranges');

for (const [type, date, from, to] of [
  ['daily', '2026-10-15', '2026-10-15', '2026-10-15'],
  ['month-to-date', '2026-10-15', '2026-10-01', '2026-10-15'],
  ['month-to-date', '2026-10-01', '2026-10-01', '2026-10-01'],
  ['previous-month', '2026-10-15', '2026-09-01', '2026-09-30'],
  ['previous-month', '2026-03-31', '2026-02-01', '2026-02-28'],
  ['previous-month', '2028-03-10', '2028-02-01', '2028-02-29'],
  ['previous-month', '2026-01-15', '2025-12-01', '2025-12-31'],
  ['previous-month', '2100-03-01', '2100-02-01', '2100-02-28'],
  ['previous-month', '2000-03-01', '2000-02-01', '2000-02-29'],
]) {
  test(`${type} on ${date}`, () => assert.deepEqual(getReportRange(type, date), { from, to }));
}

test('formats single days and ranges across years', () => {
  assert.equal(formatPeriodLabel({ from: '2026-10-15', to: '2026-10-15' }), 'Oct 15, 2026');
  assert.equal(formatPeriodLabel({ from: '2026-10-01', to: '2026-10-15' }), 'Oct 1, 2026 – Oct 15, 2026');
  assert.equal(formatPeriodLabel({ from: '2025-12-31', to: '2026-01-01' }), 'Dec 31, 2025 – Jan 1, 2026');
});
