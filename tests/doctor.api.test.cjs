const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { before, after, test } = require('node:test');
const bcrypt = require('bcryptjs');
const express = require('express');
const { Pool } = require('pg');
const request = require('supertest');
const { authRoutes } = require('../dist/auth/routes');
const { doctorRoutes } = require('../dist/modules/doctor/doctor.routes');
const { glucoseReadingsRoutes } = require('../dist/modules/glucose-readings/glucose-readings.routes');
const { reportsRoutes } = require('../dist/modules/reports/reports.routes');
const { handleError } = require('../dist/middleware/error-handler');
const { todayInAppTimezone } = require('../dist/shared/clock');

const schema = 'doctor_test_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const config = { jwtSecret: 'integration-test-secret-at-least-32-bytes', allowedOrigins: new Set([origin]) };
const base = '/api/doctor/patients';
const today = todayInAppTimezone();
let admin, pool, api, doctor, patient;

const signIn = (agent, identifier, password) => agent.post('/api/auth/login').set('Origin', origin).send({ identifier, password });
const seed = (url, environment) => promisify(execFile)(process.execPath, ['dist/seed/seed.js'], {
  env: { ...process.env, DATABASE_URL: url, NODE_ENV: environment },
});
before(async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL for doctor integration tests.');
  const url = new URL(process.env.TEST_DATABASE_URL);
  admin = new Pool({ connectionString: url.href });
  await admin.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set('options', '-c search_path=' + schema);
  pool = new Pool({ connectionString: url.href });
  await promisify(execFile)(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/db/migrate.ts'], {
    env: { ...process.env, DATABASE_URL: url.href },
  });
  await assert.rejects(seed(url.href, 'production'), /disabled in production/);
  await seed(url.href, 'test');
  await seed(url.href, 'test');

  const app = express();
  app.use('/api/auth', authRoutes(pool, config));
  app.use('/api/doctor', doctorRoutes(pool, config.jwtSecret));
  app.use('/api/glucose-readings', glucoseReadingsRoutes(pool, config));
  app.use('/api/reports', reportsRoutes(pool, config.jwtSecret));
  app.use(handleError);
  api = app;
  doctor = request.agent(app);
  patient = request.agent(app);
  assert.equal((await signIn(doctor, 'SUHAIL@HOSPITAL.COM', 'Doctor@123').expect(200)).body.user.role, 'DOCTOR');
  assert.equal((await signIn(patient, '9000000001', 'Patient@123').expect(200)).body.user.role, 'PATIENT');
});
after(async () => {
  await pool?.end();
  if (admin) {
    try { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { await admin.end(); }
  }
});

test('seed stays unique and keeps valid readings and bcrypt credentials', async () => {
  const { rows } = await pool.query("SELECT password_hash FROM users WHERE role = 'DOCTOR'");
  assert.equal(rows.length, 1);
  assert.equal(await bcrypt.compare('Doctor@123', rows[0].password_hash), true);
  const { rows: invalid } = await pool.query(`
    SELECT user_id FROM glucose_readings GROUP BY user_id, reading_date
    HAVING count(*) > 4 OR reading_date > $1::date
  `, [today]);
  assert.deepEqual(invalid, []);
  const { rows: [counts] } = await pool.query('SELECT count(DISTINCT user_id)::int AS patients FROM glucose_readings');
  assert.equal(counts.patients, 8);
});

test('role guards, access checks and read-only routes', async () => {
  const { body: { user: target } } = await patient.get('/api/auth/me').expect(200);
  const { body: { user: physician } } = await doctor.get('/api/auth/me').expect(200);
  const detail = base + '/' + target.id;
  const reports = ['daily', 'month-to-date', 'previous-month'];
  for (const path of [base, detail, detail + '/readings', ...reports.map(type => detail + '/reports/' + type)]) {
    await patient.get(path).expect(403);
    await request(api).get(path).expect(401);
  }
  for (const path of ['/api/glucose-readings', ...reports.map(type => '/api/reports/' + type)]) {
    await doctor.get(path).expect(403);
  }
  for (const method of ['post', 'patch', 'delete']) await doctor[method](detail + '/readings').expect(404);
  for (const id of ['bad-id', randomUUID(), physician.id]) {
    const { body } = await doctor.get(base + '/' + id).expect(404);
    assert.equal(body.error.code, 'PATIENT_NOT_FOUND');
  }
  const { body } = await doctor.get(detail).expect(200);
  assert.deepEqual(Object.keys(body).sort(), ['age', 'createdAt', 'dateOfBirth', 'email', 'fullName', 'id', 'mobileNumber']);
  assert.deepEqual((await doctor.get(detail + '/readings').expect(200)).body,
    (await patient.get('/api/glucose-readings').expect(200)).body);
  await doctor.get(detail + '/readings').query({ from: today }).expect(400);
  for (const type of reports) {
    const path = '/reports/' + type;
    assert.deepEqual((await doctor.get(detail + path).query({ date: today }).expect(200)).body,
      (await patient.get('/api' + path).query({ date: today }).expect(200)).body);
    await doctor.get(detail + path).query({ date: 'invalid' }).expect(400);
  }
});

test('patient list sorts, paginates and searches literal text', async () => {
  for (const [page, count] of [[1, 5], [2, 5], [3, 2], [4, 0]]) {
    const { body } = await doctor.get(base).query({ page, limit: 5 }).expect(200);
    assert.deepEqual(body.meta, { count, page, pageSize: 5, total: 12, totalPages: 3 });
    assert.equal(body.data.length, count);
    const names = body.data.map(row => row.fullName);
    assert.deepEqual(names, [...names].sort());
    for (const row of body.data) assert.deepEqual(Object.keys(row).sort(), ['age', 'email', 'fullName', 'id', 'mobileNumber']);
  }
  for (const [search, count] of [['  asha  ', 1], ['patient01@', 1], ['9000000001', 1], ['%', 0], ['_', 0], ['\\', 0]]) {
    assert.equal((await doctor.get(base).query({ search }).expect(200)).body.meta.total, count);
  }
  for (const query of [{ limit: 51 }, { page: 0 }, { extra: 1 }]) await doctor.get(base).query(query).expect(400);
});

test('signup requires profile fields, normalizes identifiers and always creates a patient', async () => {
  const input = { fullName: ' Test Patient ', email: ' TEST@example.com ', mobileNumber: '98765 43210', dateOfBirth: '1990-01-01', password: 'Password@123', role: 'DOCTOR' };
  const signup = patch => request(api).post('/api/auth/signup').set('Origin', origin).send({ ...input, ...patch });
  for (const [field, value, message] of [
    ['fullName', '', 'Please enter your full name.'],
    ['email', '', 'Please enter your email.'],
    ['email', 'broken', 'Please enter a valid email address.'],
    ['mobileNumber', '', 'Please enter your mobile number.'],
    ['mobileNumber', '123', 'Please enter a valid mobile number.'],
    ['dateOfBirth', '', 'Please enter your date of birth.'],
    ['dateOfBirth', '1990-02-29', 'Please enter a valid date of birth.'],
    ['dateOfBirth', '2099-01-01', 'Date of birth cannot be in the future.'],
    ['dateOfBirth', '1899-12-31', 'Please enter a valid date of birth.'],
    ['dateOfBirth', '1900-01-01', 'Please enter a valid date of birth.'],
  ]) {
    const { body } = await signup({ [field]: value }).expect(400);
    assert.equal(body.field, field);
    assert.equal(body.message, message);
  }
  const { body: { user } } = await signup({}).expect(201);
  assert.deepEqual(user, { id: user.id, fullName: 'Test Patient', email: 'test@example.com', mobileNumber: '+919876543210', role: 'PATIENT' });
  assert.equal((await signup({}).expect(409)).body.code, 'EMAIL_TAKEN');
  assert.equal((await signup({ email: 'other@example.com' }).expect(409)).body.code, 'MOBILE_TAKEN');
  const wrong = await signIn(request(api), user.email, 'wrong').expect(401);
  const missing = await signIn(request(api), 'missing@example.com', 'wrong').expect(401);
  assert.deepEqual(wrong.body, missing.body);
});

test('login checks Origin and establishes a cookie session', async () => {
  const agent = request.agent(api);
  const credentials = { identifier: 'patient02@example.com', password: 'Patient@123' };
  await agent.post('/api/auth/login').send(credentials).expect(403);
  await agent.post('/api/auth/login').set('Origin', 'http://localhost:3001').send(credentials).expect(403);
  await agent.get('/api/auth/me').expect(401);
  const { body } = await signIn(agent, credentials.identifier, credentials.password).expect(200);
  assert.equal(body.user.email, credentials.identifier);
  assert.deepEqual((await agent.get('/api/auth/me').expect(200)).body.user, body.user);
});

test('five failed logins lock an account until the lock expires', async () => {
  const email = 'patient03@example.com';
  const agent = request.agent(api);
  for (let attempt = 0; attempt < 5; attempt++) {
    await signIn(agent, email, 'wrong').expect(401);
  }
  await signIn(agent, email, 'Patient@123').expect(401);
  await agent.get('/api/auth/me').expect(401);
  const { rows: [locked] } = await pool.query(
    'SELECT failed_login_attempts, locked_until > now() AS locked FROM users WHERE email = $1',
    [email],
  );
  assert.deepEqual(locked, { failed_login_attempts: 5, locked: true });
  await pool.query("UPDATE users SET locked_until = now() - interval '1 second' WHERE email = $1", [email]);
  await signIn(agent, email, 'Patient@123').expect(200);
  const { rows: [unlocked] } = await pool.query(
    'SELECT failed_login_attempts, locked_until FROM users WHERE email = $1',
    [email],
  );
  assert.deepEqual(unlocked, { failed_login_attempts: 0, locked_until: null });
});

test('refresh rotates cookies and replay outside the grace period revokes the session', async () => {
  const agent = request.agent(api);
  const refresh = (client) => client.post('/api/auth/refresh').set('Origin', origin);
  const refreshCookie = response => response.headers['set-cookie']
    .find(cookie => cookie.startsWith('sweety_refresh=')).split(';')[0];
  await refresh(request(api)).expect(401);
  const login = await signIn(agent, 'patient04@example.com', 'Patient@123').expect(200);
  const previous = refreshCookie(login);
  const rotated = await refresh(agent).expect(200);
  assert.notEqual(refreshCookie(rotated), previous);
  assert.deepEqual(rotated.body.user, login.body.user);
  await refresh(request(api)).set('Cookie', previous).expect(409);
  await agent.get('/api/auth/me').expect(200);
  await pool.query(`
    UPDATE auth_refresh_tokens SET rotated_at = now() - interval '1 minute'
    WHERE rotated_at IS NOT NULL AND session_id IN (SELECT id FROM auth_sessions WHERE user_id = $1)
  `, [login.body.user.id]);
  await refresh(request(api)).set('Cookie', previous).expect(401);
  await refresh(agent).expect(401);
  await agent.get('/api/auth/me').expect(401);
});
