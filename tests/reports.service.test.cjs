const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createReportsService } = require('../dist/modules/reports/reports.service');
const { calendarDate } = require('../dist/shared/clock');

test('reports use the client calendar date across the UTC midnight boundary', async () => {
  const now = new Date('2026-11-29T20:00:00Z');
  const service = createReportsService({
    async getSummary() {
      return { summary: { count: 0 }, statusCounts: { low: 0, inRange: 0, high: 0 } };
    },
    async getDailyReadings() { return []; },
  }, timeZone => calendarDate(timeZone, now));

  const report = await service.getReport('user-a', 'daily', '2026-11-30', 'Asia/Kolkata');
  assert.equal(report.selectedDate, '2026-11-30');
  assert.equal((await service.getReport('user-a', 'daily')).selectedDate, '2026-11-29');
  await assert.rejects(
    service.getReport('user-a', 'daily', '2026-12-01', 'Asia/Kolkata'),
    /Date cannot be in the future/,
  );
});

test('daily calls both repository methods with the authenticated user and clock date', async () => {
  let finishSummary;
  const pendingSummary = new Promise(resolve => { finishSummary = resolve; });
  const summary = { count: 0, highest: null, lowest: null, average: null };
  const service = createReportsService({
    getSummary(...args) {
      assert.deepEqual(args, ['user-a', '2026-10-15', '2026-10-15']);
      return pendingSummary;
    },
    async getDailyReadings(...args) {
      assert.deepEqual(args, ['user-a', '2026-10-15']);
      finishSummary({ summary, statusCounts: { low: 0, inRange: 0, high: 0 } });
      return [];
    },
  }, () => '2026-10-15');

  assert.deepEqual(await service.getReport('user-a', 'daily', ''), {
    report: 'daily',
    selectedDate: '2026-10-15',
    period: { from: '2026-10-15', to: '2026-10-15', label: 'Oct 15, 2026' },
    isEmpty: true,
    summary,
    readings: [],
    statusCounts: null,
    timeInRangePct: null,
  });
});

test('monthly reports request aggregates for the calculated period', async t => {
  const summary = { count: 4, highest: 186, lowest: 92, average: 132.5 };
  const statusCounts = { low: 0, inRange: 3, high: 1 };
  const highestReading = { readingDate: '2025-12-31', slot: 'AFTER_BREAKFAST', valueMgDl: 186 };
  const lowestReading = { readingDate: '2025-12-31', slot: 'MORNING_FASTING', valueMgDl: 92 };
  const averageBySlot = [{ slot: 'MORNING_FASTING', average: 92 }];
  const dailySeries = [{ readingDate: '2025-12-31', ...summary }];
  const service = createReportsService({
    async getSummary(...args) {
      assert.deepEqual(args, ['user-a', '2025-12-01', '2025-12-31']);
      return { summary, statusCounts };
    },
    async getMonthlyMetrics(...args) {
      assert.deepEqual(args, ['user-a', '2025-12-01', '2025-12-31']);
      return { highestReading, lowestReading, averageBySlot, dailySeries };
    },
    getDailyReadings() { assert.fail('Unexpected daily readings query'); },
  }, () => '2026-01-15');

  const { statusCounts: statuses, timeInRangePct, daysLogged, highestReading: highest,
    lowestReading: lowest, averageBySlot: bySlot, dailySeries: series, ...report } =
    await service.getReport('user-a', 'previous-month');
  assert.deepEqual(report, {
    report: 'previous-month',
    selectedDate: '2026-01-15',
    period: { from: '2025-12-01', to: '2025-12-31', label: 'Dec 1, 2025 – Dec 31, 2025' },
    isEmpty: false,
    summary,
  });
  await t.test('status counts', () => assert.deepEqual(statuses, statusCounts));
  await t.test('in-range percentage', () => assert.equal(timeInRangePct, 75));
  await t.test('days logged', () => assert.equal(daysLogged, 1));
  await t.test('highest reading', () => assert.deepEqual(highest, highestReading));
  await t.test('lowest reading', () => assert.deepEqual(lowest, lowestReading));
  await t.test('slot averages', () => assert.deepEqual(bySlot, averageBySlot));
  await t.test('daily series', () => assert.deepEqual(series, dailySeries));
});
