const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { once } = require('node:events');
const { before, after, test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { glucoseReadingsRoutes } = require('../dist/modules/glucose-readings/glucose-readings.routes');
const { handleError } = require('../dist/middleware/error-handler');
const { calendarDate } = require('../dist/shared/clock');

const path = '/api/glucose-readings';
const today = '2026-10-15';
const secret = 'integration-test-secret-at-least-32-bytes';
const schema = `readings_test_${randomUUID().replaceAll('-', '')}`;
const slots = ['MORNING_FASTING', 'AFTER_BREAKFAST', 'AFTER_LUNCH', 'AFTER_DINNER'];
let admin, pool, server, base, userA, userB, schemaCreated;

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

before(async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString, 'Set TEST_DATABASE_URL to a PostgreSQL database for integration testing.');
  admin = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  await admin.query(`CREATE SCHEMA ${schema}`);
  schemaCreated = true;
  pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  for (const migration of ['001_create_users.sql', '002_create_glucose_readings.sql', '003_create_auth_sessions.sql', '004_require_user_email.sql', '005_add_roles_and_dob.sql']) {
    await pool.query(await readFile(join(__dirname, '../src/db/migrations', migration), 'utf8'));
  }
  userA = await account('+919876543210');
  userB = await account('+919876543211');
  const app = express();
  app.use(path, glucoseReadingsRoutes(pool, { jwtSecret: secret, allowedOrigins: new Set() }, () => today));
  app.use(handleError);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}${path}`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  try {
    await pool?.end();
    if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  } finally {
    await admin?.end();
  }
});

async function request(method, suffix = '', body, user = userA) {
  const headers = {};
  if (user) headers.cookie = `sweety_access=${user.token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(base + suffix, { method, headers, body: JSON.stringify(body) });
  const result = response.status === 204 ? await response.text() : await response.json();
  return { status: response.status, result };
}

const input = (readingDate = today, slot = slots[0], valueMgDl = 120) => ({ readingDate, slot, valueMgDl });

async function create(body, user) {
  const response = await request('POST', '', body, user);
  assert.equal(response.status, 201, JSON.stringify(response.result));
  assert.equal(response.result.readingDate, body.readingDate);
  assert.equal(response.result.slot, body.slot);
  assert.equal(response.result.valueMgDl, body.valueMgDl);
  assert.equal('userId' in response.result, false);
  return response.result;
}

async function expectError(method, suffix, body, status, code, field, user) {
  const response = await request(method, suffix, body, user);
  assert.equal(response.status, status, JSON.stringify(response.result));
  assert.equal(response.result.error.code, code);
  assert.equal(response.result.error.field, field);
  return response.result.error.message;
}

test('local calendar day follows the reported browser time zone', () => {
  const now = new Date('2026-10-14T19:00:00Z');
  assert.equal(calendarDate('Asia/Tokyo', now), today);
  assert.equal(calendarDate('America/Los_Angeles', now), '2026-10-14');
  assert.equal(calendarDate(undefined, now), '2026-10-14');
  assert.equal(calendarDate('invalid', now), '2026-10-14');
});

test('validates create input and prioritizes the daily limit over duplicate slots', async () => {
  const missingValue = { readingDate: today, slot: slots[0] };
  await expectError('POST', '', missingValue, 400, 'VALIDATION_ERROR', 'valueMgDl');
  const valueMessages = [];
  for (const invalid of [39, 601, 120.5, '120', null]) {
    valueMessages.push(await expectError('POST', '', input(today, slots[0], invalid), 400, 'VALIDATION_ERROR', 'valueMgDl'));
  }
  assert.equal(new Set(valueMessages).size, 1);
  await expectError('POST', '', input('2026-10-16'), 400, 'VALIDATION_ERROR', 'readingDate');
  await expectError('POST', '', input('2026-02-30'), 400, 'VALIDATION_ERROR', 'readingDate');
  await expectError('POST', '', input(today, 'UNKNOWN'), 400, 'VALIDATION_ERROR', 'slot');
  await expectError('POST', '', [], 400, 'VALIDATION_ERROR');
  await expectError('POST', '', { ...input(), userId: userB.id }, 400, 'VALIDATION_ERROR', 'userId');
  await create(input(today, slots[2], 40));
  assert.equal(await expectError('POST', '', input(today, slots[2]), 409, 'DUPLICATE_SLOT', 'slot'),
    'You already have an After lunch reading for this date.');
  await create(input(today, slots[3], 600));
  await create(input(today, slots[0]));
  await create(input(today, slots[1]));
  assert.equal(await expectError('POST', '', input(), 409, 'DAILY_LIMIT_REACHED', 'readingDate'),
    'You can add only 4 readings per day.');
  await create(input('2026-10-14', slots[2]));
});

test('updates partially with row ownership, conflict checks and no-op handling', async () => {
  const fullDay = '2026-10-11';
  const sourceDay = '2026-10-10';
  const fullDayReadings = [];
  for (const slot of slots) fullDayReadings.push(await create(input(fullDay, slot)));
  const own = await create(input(sourceDay));
  await create(input(sourceDay, slots[1]));
  const fullPath = `/${fullDayReadings[0].id}`;
  const ownPath = `/${own.id}`;
  const change = await request('PATCH', fullPath, { valueMgDl: 121 });
  assert.equal(change.status, 200);
  assert.equal(change.result.valueMgDl, 121);
  assert.deepEqual(await request('PATCH', fullPath, { slot: slots[0], valueMgDl: 121 }), change);
  assert.equal((await request('PATCH', ownPath, { slot: slots[2] })).result.slotLabel, 'After lunch');
  await expectError('PATCH', ownPath, { slot: slots[1] }, 409, 'DUPLICATE_SLOT', 'slot');
  await expectError('PATCH', ownPath, { readingDate: fullDay }, 409, 'DAILY_LIMIT_REACHED', 'readingDate');
  await expectError('PATCH', ownPath, { readingDate: '2026-10-16' }, 400, 'VALIDATION_ERROR', 'readingDate');
  await expectError('PATCH', ownPath, {}, 400, 'VALIDATION_ERROR');
  await expectError('PATCH', ownPath, { valueMgDl: '130' }, 400, 'VALIDATION_ERROR', 'valueMgDl');
  await expectError('PATCH', ownPath, { createdAt: 'x' }, 400, 'VALIDATION_ERROR', 'createdAt');
  assert.equal((await request('PATCH', ownPath, { readingDate: '2026-10-12' })).result.readingDate, '2026-10-12');
  await expectError('PATCH', ownPath, { valueMgDl: 130 }, 404, 'READING_NOT_FOUND', undefined, userB);
});

test('lists sorted results, and validates filter bounds', async () => {
  const day = '2026-10-08';
  await create(input(day, slots[3]));
  await create(input(day, slots[1]));
  await create(input(day, slots[0]));
  const single = await request('GET', `?from=${day}&to=${day}`);
  assert.equal(single.status, 200);
  assert.deepEqual(single.result.data.map(row => row.slot), [slots[0], slots[1], slots[3]]);
  assert.deepEqual(single.result.meta, { count: 3, page: 1, pageSize: 10, total: 3, totalPages: 1 });
  await create(input('2026-10-09'));
  await create(input(day), userB);
  const search = await request('GET', `?from=${day}&to=${day}&pageSize=20`);
  assert.deepEqual(search, {
    status: 200,
    result: { data: single.result.data, meta: { count: 3, page: 1, pageSize: 20, total: 3, totalPages: 1 } },
  });
  const pastEnd = await request('GET', `?from=${day}&to=${day}&page=2`);
  assert.deepEqual(pastEnd, {
    status: 200,
    result: { data: [], meta: { count: 0, page: 2, pageSize: 10, total: 3, totalPages: 1 } },
  });
  await expectError('GET', `?from=${day}&to=${day}&page=0`, undefined, 400, 'VALIDATION_ERROR', 'page');
  const range = await request('GET', `?from=${day}&to=2026-10-09`);
  assert.deepEqual(range.result.data.map(row => row.readingDate), [day, day, day, '2026-10-09']);
  assert.deepEqual(range.result.meta, { count: 4, page: 1, pageSize: 10, total: 4, totalPages: 1 });
  assert.equal((await request('GET', '?from=2024-01-01&to=2024-12-31')).status, 200);
  for (const date of ['2026-10-07', '2026-11-01']) {
    assert.deepEqual((await request('GET', `?from=${date}&to=${date}`)).result, {
      data: [], meta: { count: 0, page: 1, pageSize: 10, total: 0, totalPages: 0 },
    });
  }
  for (const query of ['?from=2026-10-08', `?date=${day}&from=${day}&to=${day}`, `?date=${day}&userId=${userB.id}`]) {
    await expectError('GET', query, undefined, 400, 'VALIDATION_ERROR');
  }
  await expectError('GET', '?from=2024-01-01&to=2025-01-01', undefined, 400, 'VALIDATION_ERROR', 'to');
  assert.equal(await expectError('GET', '?from=2026-10-10&to=2026-10-09', undefined, 400, 'VALIDATION_ERROR', 'from'),
    'Start date must be on or before end date.');
});

test('paginates a date range at both sizes with stable order and user-scoped totals', async () => {
  const range = '?from=2026-09-01&to=2026-09-06';
  const ids = [];
  for (let day = 1; day <= 6; day++) {
    const date = `2026-09-0${day}`;
    for (const slot of slots) ids.push((await create(input(date, slot))).id);
  }
  await create(input('2026-09-02'), userB);
  for (const pageSize of [10, 20]) {
    const totalPages = Math.ceil(ids.length / pageSize);
    for (let page = 1; page <= totalPages + 1; page++) {
      const response = await request('GET', `${range}&pageSize=${pageSize}&page=${page}`);
      const expected = ids.slice((page - 1) * pageSize, page * pageSize);
      assert.equal(response.status, 200);
      assert.deepEqual(response.result.data.map(row => row.id), expected);
      assert.deepEqual(response.result.meta, { count: expected.length, page, pageSize, total: ids.length, totalPages });
    }
  }
  for (const value of ['', '0', '-1', '1.5', '1e2', '2147483648', '1&page=2']) {
    await expectError('GET', `${range}&page=${value}`, undefined, 400, 'VALIDATION_ERROR', 'page');
  }
  for (const value of ['', '15', '10.0', '10&pageSize=20']) {
    await expectError('GET', `${range}&pageSize=${value}`, undefined, 400, 'VALIDATION_ERROR', 'pageSize');
  }
  assert.deepEqual((await request('GET', '?from=2026-08-01&to=2026-08-02')).result, {
    data: [], meta: { count: 0, page: 1, pageSize: 10, total: 0, totalPages: 0 },
  });
});

test('isolates users across list, get, edit and delete, and enforces session version', async () => {
  const day = '2026-10-06';
  const reading = await create(input(day), userB);
  const suffix = `/${reading.id}`;
  assert.deepEqual((await request('GET', `?from=${day}&to=${day}`)).result.data, []);
  assert.deepEqual(await request('GET', suffix, undefined, userB), { status: 200, result: reading });
  await create(input(day), userA);
  for (const method of ['GET', 'PATCH', 'DELETE']) {
    await expectError(method, suffix, undefined, 404, 'READING_NOT_FOUND');
    await expectError(method, '/not-a-uuid', undefined, 404, 'READING_NOT_FOUND');
  }
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    await expectError(method, method === 'POST' ? '' : suffix, undefined, 401, 'AUTHENTICATION_REQUIRED', undefined, null);
  }
  assert.deepEqual(await request('DELETE', suffix, undefined, userB), { status: 204, result: '' });
  await expectError('DELETE', suffix, undefined, 404, 'READING_NOT_FOUND', undefined, userB);
  await pool.query('UPDATE users SET session_version = session_version + 1 WHERE id = $1', [userB.id]);
  await expectError('GET', `?from=${day}&to=${day}`, undefined, 401, 'AUTHENTICATION_REQUIRED', undefined, userB);
});

test('concurrent inserts for one slot produce one reading and a duplicate conflict', async () => {
  const body = input('2026-10-05');
  const results = await Promise.all([request('POST', '', body), request('POST', '', body)]);
  assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
  assert.equal(results.find(response => response.status === 409).result.error.code, 'DUPLICATE_SLOT');
});

test('paginates full reading history newest first and scopes totals to the signed-in user', async () => {
  const user = await account('+919876543212');
  const empty = await request('GET', '', undefined, user);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.result, {
    data: [], meta: { count: 0, page: 1, pageSize: 10, total: 0, totalPages: 0 },
  });
  const oldest = await create(input('2020-01-01'), user);
  const latest = [];
  for (const date of ['2026-10-13', '2026-10-14', '2026-10-15']) {
    for (const slot of slots.slice(0, 3)) {
      latest.push(await create(input(date, slot), user));
    }
  }
  latest.push(await create(input('2026-10-15', slots[3]), user));

  const first = await request('GET', '?page=1&pageSize=10', undefined, user);
  assert.equal(first.status, 200);
  assert.deepEqual(first.result.data.map(row => row.id), latest.reverse().map(row => row.id));
  assert.deepEqual(first.result.meta, { count: 10, page: 1, pageSize: 10, total: 11, totalPages: 2 });

  const second = await request('GET', '?page=2&pageSize=10', undefined, user);
  assert.equal(second.status, 200);
  assert.deepEqual(second.result.data, [oldest]);
  assert.deepEqual(second.result.meta, { count: 1, page: 2, pageSize: 10, total: 11, totalPages: 2 });

  const matchingOldest = await request('GET', '?from=2020-01-01&to=2020-01-01', undefined, user);
  assert.equal(matchingOldest.status, 200);
  assert.deepEqual(matchingOldest.result.data, [oldest]);
  assert.equal(matchingOldest.result.meta.total, 1);

  const matchingSlot = await request('GET', '?search=FASTING&from=2026-10-14&to=2026-10-15', undefined, user);
  assert.equal(matchingSlot.status, 200);
  assert.equal(matchingSlot.result.meta.total, 2);
  assert.deepEqual(matchingSlot.result.data.map(row => row.slot), [slots[0], slots[0]]);

  const wildcard = await request('GET', '?search=%25', undefined, user);
  assert.equal(wildcard.status, 200);
  assert.equal(wildcard.result.meta.total, 0);
});
