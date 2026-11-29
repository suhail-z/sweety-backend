# Sweety backend

## Run with Docker

Install Docker Desktop or Docker Engine with the Compose plugin. Check out both repositories side by side as `sweety-backend` and `sweety-ui`. From `sweety-backend`, run:

```sh
docker compose up --build
```

Compose starts PostgreSQL, applies pending migrations, then starts the API and UI. Open the app at http://localhost:3000. The API is available at http://localhost:4000. Use `docker compose ps` to check container health. Next.js forwards the browser's API requests to Express over the Compose network.

In a Codespace, open the forwarded UI port and set `CORS_ORIGIN` in the backend's `.env` to that exact HTTPS origin, with no path. Run `docker compose up -d` to apply the setting before signing in.

The UI image skips Next.js build-time type checking because of existing type errors in the doctor screens. Local UI builds still check types.

To load demo data, run `docker compose exec server node dist/seed/seed.js`. The demo doctor uses `suhail@hospital.com` and `Doctor@123`. Demo patients use `patient01@example.com` through `patient12@example.com` and `Patient@123`.

`docker compose down` stops the stack and keeps the database. `docker compose down -v` permanently deletes the Compose database.

Use `docker compose up -d db` to run only PostgreSQL and then follow the local development instructions below for hot reload. Set `DATABASE_URL` to `postgresql://sweety:sweety_pass@localhost:5432/sweety` in the backend's local environment. A native PostgreSQL installation also works with its own connection URL.

If a host port is already in use, set `POSTGRES_HOST_PORT`, `API_HOST_PORT`, or `UI_HOST_PORT` in the backend's `.env` or shell. For example, set `POSTGRES_HOST_PORT=5433` and use port 5433 in local database tools. If you change the UI port, update `CORS_ORIGIN` too. Compose uses the `POSTGRES_*` credentials to construct its internal database URL, so use URL-safe credentials. PostgreSQL initializes its credentials and database only on an empty volume. Rebuild with `docker compose up --build` after changing either repository.

## Run locally

Use Node.js 20 or newer and PostgreSQL. Copy `.env.example` to `.env` and set `DATABASE_URL`, `JWT_ACCESS_SECRET`, and `CORS_ORIGIN` (the exact public URL origin of the Next.js app). In production, serve the UI over HTTPS so the browser can use the Secure cookies.

```sh
npm ci
npm run migrate
npm run dev
```

The migration command tracks applied files in `sweety_schema_migrations`. It also recognizes the `users` and `glucose_readings` tables created by the original standalone migrations. It can be rerun safely. For production, run migrations before starting the API with `npm run build` and `npm start`. Set `API_BACKEND_URL` on the Next.js server to the backend's origin, such as `http://127.0.0.1:4000`.

In development, the default `CORS_ORIGIN=http://127.0.0.1:3000` allows the UI at both `http://127.0.0.1:3000` and `http://localhost:3000`. If you change the UI port, update `CORS_ORIGIN` to match. The backend accepts either hostname with the configured scheme and port. In production, set `CORS_ORIGIN` to the exact HTTPS origin of the UI.

Start PostgreSQL and run the migrations before testing signup. If auth returns 503, check the API log for connection or schema errors.

Each refresh token hash is retained with its session. Expired session rows can be deleted after expiry, which also deletes their token history.

## Doctor access and demo data

For demo data, point `DATABASE_URL` in the backend `.env` at an empty development database. You can also connect to your existing development database as the application database user, run `CREATE SCHEMA sweety_demo;`, and append `?options=-c%20search_path%3Dsweety_demo` to its connection URL. If the URL already has query parameters, append the option with `&` instead of `?`. Use the same connection URL for all three commands and set `NODE_ENV=development`.

```sh
npm run migrate
npm run seed
npm run dev
```

Run each command after the previous one succeeds. The seed creates one doctor and twelve patients (`patient01@example.com` through `patient12@example.com`). Eight patients receive sample glucose readings.

To upgrade an existing database, supply real email addresses for users with missing or blank emails before migration 004. Before migration 005, run `ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;` in the target schema and populate it with verified dates of birth for every existing user. Then rerun `npm run migrate`. Use the dedicated demo database or schema for the seed.

The seed is the only doctor creation path. The development doctor is `suhail@hospital.com` with password `Doctor@123`. The demo patients use `Patient@123`. Change demo credentials before any real deployment. The seed refuses to run in production unless invoked with `npm run seed -- --force`. Rerunning the seed restores demo credentials and invalidates existing demo sessions.

Roles live in `users.role`. Signup always creates a patient and requires email, mobile number, and date of birth. Local mobile numbers default to India (+91) and are stored in E.164. Sign in uses either email or mobile number. Age is computed using the app timezone. A Feb 29 birthday counts on Mar 1 in non-leap years.

Every doctor has read-only access to every patient through `/api/doctor/patients`. The rule is isolated in `canDoctorAccessPatient` for a future assignment-based policy. Patient self-service endpoints require the patient role.

Set `TEST_DATABASE_URL` and run `npm run test:doctor` for the age, seed, auth, and doctor API tests.

## Glucose readings API

All routes use the signed-in user's access cookie (`sweety_access`) or an `Authorization: Bearer <token>` header. The API verifies that the access session is active and that its session version matches the user's current version.

| Method | Path | Request and response |
| --- | --- | --- |
| POST | `/api/glucose-readings` | Send `readingDate`, `slot`, and `valueMgDl`. Returns the reading with status 201. |
| GET | `/api/glucose-readings?page=1&pageSize=10` | Lists the signed-in user's full reading history, newest first. Both parameters are optional and default to the values shown. Set `pageSize=20` for 20 readings. |
| GET | `/api/glucose-readings?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&pageSize=10` | Lists readings in an inclusive range of up to 366 calendar days. Pages start at 1 and default to 10 readings. Set `pageSize=20` for 20 readings. |
| GET | `/api/glucose-readings/:id` | Returns the reading. |
| PATCH | `/api/glucose-readings/:id` | Send one or more of the POST fields. Returns the reading. |
| DELETE | `/api/glucose-readings/:id` | Permanently deletes the reading and returns 204 with an empty body. |

A reading contains `id`, `readingDate`, `slot`, `slotLabel`, `valueMgDl`, `createdAt`, and `updatedAt`. Errors use `{ error: { code, message, field? } }`. Malformed IDs, missing readings, and readings owned by another user all return 404. Repeating a successful delete returns 404.

Set `from` and `to` to the same date to list a single calendar day. The optional `search` parameter matches slot labels and glucose values.

For POST and PATCH, send the browser's `Intl.DateTimeFormat().resolvedOptions().timeZone` in the `X-Client-Time-Zone` header so future-date validation uses the browser's calendar day. The API uses the current UTC date when the header is missing or invalid. Reading dates remain `YYYY-MM-DD` strings. List filters may include future dates. Date-filtered lists sort by date and then by slot in this order: `MORNING_FASTING`, `AFTER_BREAKFAST`, `AFTER_LUNCH`, `AFTER_DINNER`. Full history reverses both the date and slot order.

Glucose values must be integers between 40 and 600 mg/dL. Decimals such as 120.5 use the range validation message. Each day can contain one reading per slot, up to four readings. A single PATCH updates one reading, so two readings cannot swap slots in one request.

Paginated responses return `{ data, meta: { count, page, pageSize, total, totalPages } }`. The `count` is the number of readings on the current page, and `total` is the number of readings across all pages for the request. A page past the end returns an empty `data` array with the same totals.

Set `TEST_DATABASE_URL` to a PostgreSQL test database and run `npm run test:readings`. The suite applies the existing migrations to a temporary schema and removes that schema after the run.

## Reports API

The three read-only endpoints use the same access cookie or bearer token as the glucose readings API. They compute reports from the signed-in user's current readings.

| Method | Path | Inclusive period |
| --- | --- | --- |
| GET | `/api/reports/daily` | The selected date |
| GET | `/api/reports/month-to-date` | The first day of the selected month through the selected date |
| GET | `/api/reports/previous-month` | The full month before the selected date's month. January rolls back to December of the previous year. |

Pass `?date=YYYY-MM-DD` to select a date. Missing or empty dates use today's date in `APP_TIMEZONE`, which defaults to UTC. The same timezone determines whether a selected date is in the future. Future dates, dates before 2000-01-01, invalid dates, and unknown query parameters return 400.

Each response includes the period and a summary with count, highest, lowest, and average. The average is the mean of all readings in the period, rounded to one decimal place. Daily reports also list readings in slot order. Empty reports return 200 with `isEmpty: true`, a count of zero, and null summary values for highest, lowest, and average.

Status metrics assume that values below 70 mg/dL are low, 70 through 180 mg/dL are in range, and values above 180 mg/dL are high. `timeInRangePct` is the percentage of recorded readings in range, rounded to one decimal place. Monthly reports include days logged, highest and lowest readings, slot averages, and a per-day summary. Tied extremes use the most recent date, then slot order. For empty periods, scalar and object metrics return null and lists return empty arrays.

Set `TEST_DATABASE_URL` to a PostgreSQL test database and run `npm run test:reports`.
