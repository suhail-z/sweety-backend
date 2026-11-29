const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { before, after, test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const request = require('supertest');
const { reportsRoutes } = require('../dist/modules/reports/reports.routes');
const { handleError } = require('../dist/middleware/error-handler');

const today = '2026-10-15';
const secret = 'integration-test-secret-at-least-32-bytes';
const schema = `reports_test_${randomUUID().replaceAll('-', '')}`;
const slots = ['MORNING_FASTING', 'AFTER_BREAKFAST', 'AFTER_LUNCH', 'AFTER_DINNER'];
let admin, pool, schemaCreated, api, userA, userB;

async function account(number) {
  const { rows: [user] } = await pool.query(
    "INSERT INTO users (full_name, mobile_number, email, password_hash, date_of_birth) VALUES ('Test User', $1, $2, 'unused', '1990-01-01') RETURNING id, session_version",
    [number, `${number.slice(1)}@example.test`],
  );
  const { rows: [session] } = await pool.query(
    'INSERT INTO auth_sessions (user_id, session_version) VALUES ($1, $2) RETURNING id',
    [user.id, user.session_version],
  );
  const token = jwt.sign({ typ: 'access', sid: session.id, ver: user.session_version }, secret, {
    subject: user.id, issuer: 'sweety-api', audience: 'sweety-ui', expiresIn: '5m',
  });
  return { id: user.id, token };
}

async function seed(user, date, slot, value) {
  const { rows: [row] } = await pool.query(
    'INSERT INTO glucose_readings (user_id, reading_date, slot, value_mg_dl) VALUES ($1, $2, $3, $4) RETURNING id',
    [user.id, date, slot, value],
  );
  return row.id;
}

before(async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a PostgreSQL database for integration testing.');
  admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL, connectionTimeoutMillis: 5000 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  schemaCreated = true;
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  for (const migration of ['001_create_users.sql', '002_create_glucose_readings.sql', '003_create_auth_sessions.sql', '004_require_user_email.sql', '005_add_roles_and_dob.sql']) {
    await pool.query(await readFile(join(__dirname, '../src/db/migrations', migration), 'utf8'));
  }
  userA = await account('+919876543210');
  userB = await account('+919876543211');
  const app = express();
  app.use('/api/reports', reportsRoutes(pool, secret, () => today));
  app.use(handleError);
  api = request(app);
});

after(async () => {
  try {
    await pool?.end();
    if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  } finally {
    await admin?.end();
  }
});

function report(type, date, user = userA) {
  const call = api.get(`/api/reports/${type}`).set('Authorization', `Bearer ${user.token}`);
  return date === undefined ? call : call.query({ date });
}

test('requires authentication on every report', async () => {
  for (const type of ['daily', 'month-to-date', 'previous-month']) {
    const { body } = await api.get(`/api/reports/${type}`).expect(401);
    assert.equal(body.error.code, 'AUTHENTICATION_REQUIRED');
  }
});

test('validates dates, duplicate dates and unknown parameters', async () => {
  for (const date of ['2026-02-30', '2026-13-01', 'abc', '1999-12-31', [today, today]]) {
    const { body } = await report('daily', date).expect(400);
    assert.deepEqual(body.error, { code: 'VALIDATION_ERROR', field: 'date', message: 'Please enter a valid date.' });
  }
  const future = await report('daily', '2026-10-16').expect(400);
  assert.deepEqual(future.body.error, { code: 'VALIDATION_ERROR', field: 'date', message: 'Date cannot be in the future.' });
  const unknown = await report('daily', today).query({ userId: userB.id }).expect(400);
  assert.equal(unknown.body.error.code, 'VALIDATION_ERROR');
  assert.equal(unknown.body.error.field, 'userId');
});

test('returns empty reports and defaults missing or empty dates to the injected clock', async () => {
  for (const date of [undefined, '']) {
    const { body } = await report('daily', date, userB).expect(200);
    assert.deepEqual(body, {
      report: 'daily', selectedDate: today,
      period: { from: today, to: today, label: 'Oct 15, 2026' },
      isEmpty: true,
      summary: { count: 0, highest: null, lowest: null, average: null },
      readings: [],
      statusCounts: null,
      timeInRangePct: null,
    });
  }
});

test('daily returns live user-scoped summaries, SQL rounding and slot-ordered readings', async () => {
  const values = [92, 186, 128, 124];
  const labels = ['Morning fasting', 'After breakfast', 'After lunch', 'After dinner'];
  const ids = [];
  for (const index of [3, 1, 0, 2]) ids[index] = await seed(userA, today, slots[index], values[index]);
  await seed(userB, today, slots[0], 600);
  const { body } = await report('daily', today).expect(200);
  assert.deepEqual(body.summary, { count: 4, highest: 186, lowest: 92, average: 132.5 });
  assert.equal(body.isEmpty, false);
  assert.equal('dailySeries' in body, false);
  assert.deepEqual(body.readings, slots.map((slot, index) => ({
    id: ids[index], readingDate: today, slot, slotLabel: labels[index], valueMgDl: values[index],
  })));

  await pool.query('UPDATE glucose_readings SET value_mg_dl = 100 WHERE id = $1', [ids[0]]);
  for (const [index, value] of [[1, 101], [2, 101]]) {
    await pool.query('UPDATE glucose_readings SET value_mg_dl = $1 WHERE id = $2', [value, ids[index]]);
  }
  await pool.query('DELETE FROM glucose_readings WHERE id = $1', [ids[3]]);
  assert.equal((await report('daily').expect(200)).body.summary.average, 100.7);
  await pool.query('DELETE FROM glucose_readings WHERE id = $1', [ids[2]]);
  assert.equal((await report('daily').expect(200)).body.summary.average, 100.5);
  await pool.query('DELETE FROM glucose_readings WHERE id = $1', [ids[1]]);
  await pool.query('UPDATE glucose_readings SET value_mg_dl = 120 WHERE id = $1', [ids[0]]);
  assert.equal((await report('daily').expect(200)).body.summary.average, 120);
});

test('monthly reports include both boundaries and exclude adjacent days and other users', async () => {
  for (const [date, value] of [
    ['2026-08-31', 600], ['2026-09-01', 90], ['2026-09-30', 110], ['2026-10-01', 100], ['2026-10-16', 600],
  ]) await seed(userA, date, slots[0], value);
  await seed(userB, '2026-09-10', slots[0], 600);
  const expectedDates = [['2026-10-01', today], ['2026-10-01'], ['2026-09-01', '2026-09-30']];

  for (const [type, date, period, summary] of [
    ['month-to-date', today, { from: '2026-10-01', to: today, label: 'Oct 1, 2026 – Oct 15, 2026' },
      { count: 2, highest: 120, lowest: 100, average: 110 }],
    ['month-to-date', '2026-10-01', { from: '2026-10-01', to: '2026-10-01', label: 'Oct 1, 2026' },
      { count: 1, highest: 100, lowest: 100, average: 100 }],
    ['previous-month', today, { from: '2026-09-01', to: '2026-09-30', label: 'Sep 1, 2026 – Sep 30, 2026' },
      { count: 2, highest: 110, lowest: 90, average: 100 }],
  ]) {
    const { body } = await report(type, date).expect(200);
    assert.equal(body.report, type);
    assert.equal(body.selectedDate, date);
    assert.deepEqual(body.period, period);
    assert.deepEqual(body.summary, summary);
    assert.equal(body.isEmpty, false);
    assert.equal('readings' in body, false);
    assert.deepEqual(body.dailySeries.map(point => point.date), expectedDates.shift());
  }
});

test('reports bonus metrics with inclusive thresholds, deterministic ties and empty periods', async t => {
  await seed(userB, '2026-07-01', slots[2], 69);
  await seed(userB, '2026-07-01', slots[0], 70);
  await seed(userB, '2026-07-01', slots[1], 180);
  await seed(userB, '2026-07-01', slots[3], 181);
  await seed(userB, '2026-07-02', slots[0], 181);
  await seed(userB, '2026-07-02', slots[1], 69);
  const { body } = await report('month-to-date', '2026-07-02', userB).expect(200);
  const { body: empty } = await report('previous-month', '2026-07-02', userB).expect(200);
  assert.equal(empty.isEmpty, true);

  const metrics = {
    statusCounts: [{ low: 2, inRange: 2, high: 2 }, null],
    timeInRangePct: [33.3, null],
    daysLogged: [2, null],
    highestReading: [{ readingDate: '2026-07-02', slot: slots[0], valueMgDl: 181 }, null],
    lowestReading: [{ readingDate: '2026-07-02', slot: slots[1], valueMgDl: 69 }, null],
    averageBySlot: [slots.map((slot, index) => ({ slot, average: [125.5, 124.5, 69, 181][index] })), []],
    dailySeries: [[
      { date: '2026-07-01', readingDate: '2026-07-01', average: 125, highest: 181, lowest: 69, count: 4,
        bySlot: { MORNING_FASTING: 70, AFTER_BREAKFAST: 180, AFTER_LUNCH: 69, AFTER_DINNER: 181 } },
      { date: '2026-07-02', readingDate: '2026-07-02', average: 125, highest: 181, lowest: 69, count: 2,
        bySlot: { MORNING_FASTING: 181, AFTER_BREAKFAST: 69, AFTER_LUNCH: null, AFTER_DINNER: null } },
    ], []],
  };
  for (const [metric, [populatedValue, emptyValue]] of Object.entries(metrics)) {
    await t.test(metric, () => {
      assert.deepEqual(body[metric], populatedValue);
      assert.deepEqual(empty[metric], emptyValue);
    });
  }
});
