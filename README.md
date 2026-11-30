# Sweety backend

Sweety is a blood glucose tracker. Patients record up to 4 readings a day and view daily, month-to-date and previous-month reports. Doctors can view patients, their readings and their reports. This repository is the Node.js, Express and PostgreSQL API.

## Demo

- **Screen recording:** [Watch the demo on Google Drive](https://drive.google.com/file/d/194Q7Wh0_AejdXKM96uB-odF8U6D1u6Hr/view?usp=sharing)
- **Backend repository (this one):** https://github.com/suhail-z/sweety-backend
- **Frontend repository:** https://github.com/suhail-z/sweety-ui
- **Quick start:** `docker compose up --build --wait`, then `docker compose exec server node dist/seed/seed.js`, and open http://localhost:3000. Full steps are in [Run with Docker](#run-with-docker).
- **Demo logins (after seeding):** doctor `suhail@hospital.com` / `Doctor@123`, patient `patient01@example.com` / `Patient@123`.

What the video shows:

- Sign up and log in
- Adding, editing and deleting readings, including validation errors
- Daily, month-to-date and previous-month reports with the trend chart
- The doctor view: the patient list and a patient's details, readings and reports

## Run locally

Install Node.js 20 or newer. For local development, check out this repository and the UI repository side by side as `sweety-backend` and `sweety-ui`. Commands use PowerShell. [Sweety UI repository](https://github.com/suhail-z/sweety-ui/tree/raj_workings)

### Start PostgreSQL

For a local PostgreSQL installation, connect as a PostgreSQL administrator and create the development user and database once.

```sql
CREATE ROLE sweety WITH LOGIN PASSWORD 'sweety';
CREATE DATABASE sweety OWNER sweety;
```

You can also start just the database with `docker compose up -d db` from `sweety-backend`. With the default Compose settings, use `postgresql://sweety:sweety_pass@127.0.0.1:5432/sweety` as `DATABASE_URL` in the next step.

### Start the backend

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
```

If `.env` already exists, keep it and check the settings below. The example `DATABASE_URL` matches the local database created above. Set `JWT_ACCESS_SECRET` to a random value generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep `NODE_ENV=development` and set `CORS_ORIGIN=http://127.0.0.1:3000` for the default frontend port.

Run each command after the previous command succeeds. Use a dedicated development database for the seed.

```powershell
npm run migrate
npm run seed
npm run dev
```

The API listens at http://127.0.0.1:4000. Leave this terminal running.

### Start the frontend

Open a second terminal in `sweety-ui`.

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm ci
npm run dev
```

The example sets `API_BACKEND_URL=http://127.0.0.1:4000`. If you already have `.env.local`, check that it points to the running API before starting the frontend. Open the app at http://127.0.0.1:3000 and sign in with a seeded account below.

## Run with Docker

Install Docker Desktop or Docker Engine with the Compose plugin and a Docker builder with Git support. Docker Desktop includes Git support. You only need to clone `sweety-backend`. Compose fetches the UI from the public `raj_workings` branch, which has a Dockerfile at its root. From `sweety-backend`, run the following commands. The first command waits for the stack to start before you seed it. [Sweety UI repository](https://github.com/suhail-z/sweety-ui/tree/raj_workings)

```sh
docker compose up --build --wait
docker compose exec server node dist/seed/seed.js
```

Compose pulls the PostgreSQL 16 image and builds the API and UI images. The API container applies pending migrations before starting Express. Open the app at http://localhost:3000 and sign in with a seeded account below. The API is available at http://localhost:4000. Its health endpoint, `GET /api/health`, returns HTTP 200 with `{"status":"ok"}`. Use `docker compose ps` to check container status. Next.js forwards the browser's API requests to Express over the Compose network.

In a Codespace, open the forwarded UI port and set `CORS_ORIGIN` in the backend's `.env` to that exact HTTPS origin, with no path. Run `docker compose up -d` to apply the setting before signing in.

If you have both repositories checked out side by side, add `UI_CONTEXT=../sweety-ui` to the backend's `.env` and run the same Compose commands to build from your local UI checkout.

`docker compose down` stops the stack and keeps the database. `docker compose down -v` permanently deletes the Compose database.

If a host port is already in use, set `POSTGRES_HOST_PORT`, `API_HOST_PORT`, or `UI_HOST_PORT` in the backend's `.env` or shell. For example, set `POSTGRES_HOST_PORT=5433` and use port 5433 in local database tools. If you change the UI port, update `CORS_ORIGIN` too. Compose uses the `POSTGRES_*` credentials to construct its internal database URL, so use URL-safe credentials. PostgreSQL initializes its credentials and database only on an empty volume. Rebuild with `docker compose up --build` after changing either repository.

## Seeded login credentials

Use the same accounts for local and Docker development after the seed command succeeds.

| Role | Email | Password |
| --- | --- | --- |
| Doctor | `suhail@hospital.com` | `Doctor@123` |
| Patient | `patient01@example.com` | `Patient@123` |

The other demo patients, `patient02@example.com` through `patient12@example.com`, use the same patient password.

## Backend configuration notes

The migration command tracks applied files in `sweety_schema_migrations`. It also recognizes the `users` and `glucose_readings` tables created by the original standalone migrations. It can be rerun safely. For production, run migrations before starting the API with `npm run build` and `npm start`. Set `API_BACKEND_URL` on the Next.js server to the backend's origin, such as `http://127.0.0.1:4000`.

In development, the default `CORS_ORIGIN=http://127.0.0.1:3000` allows the UI at both `http://127.0.0.1:3000` and `http://localhost:3000`. If you change the UI port, update `CORS_ORIGIN` to match. The backend accepts either hostname with the configured scheme and port. In production, serve the UI over HTTPS so the browser can use Secure cookies and set `CORS_ORIGIN` to the exact HTTPS origin of the UI.

Start PostgreSQL and run the migrations before testing signup. If auth returns 503, check the API log for connection or schema errors.

All POST requests under `/api/auth` require an allowed `Origin` header. curl and Postman omit it by default, which produces HTTP 403. In Postman, add an `Origin` header with the value configured in `CORS_ORIGIN`. With the default Compose origin, a curl login request looks like this.

```sh
curl -i http://localhost:4000/api/auth/login -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' -d '{"identifier":"patient01@example.com","password":"Patient@123"}'
```

Each refresh token hash is retained with its session. Expired session rows can be deleted after expiry, which also deletes their token history.

## Run backend tests

Create a dedicated PostgreSQL test database. For the local PostgreSQL setup above, run `CREATE DATABASE sweety_test OWNER sweety;` as a PostgreSQL administrator. Set `TEST_DATABASE_URL` in the backend's `.env` or shell to that database. The test user needs permission to create schemas. The integration suites apply migrations to temporary schemas and remove those schemas afterward.

For the default Compose database, start PostgreSQL with `docker compose up -d db`, run `docker compose exec db createdb -U sweety sweety_test` once, and set `TEST_DATABASE_URL=postgresql://sweety:sweety_pass@127.0.0.1:5432/sweety_test` in the backend's `.env`.

From `sweety-backend`, after installing dependencies with `npm ci`, run the full suite. This command builds the backend and loads `.env`. The tests start their own API instances.

```powershell
npm test
```

To run a single test file, build first and pass the file path to Node's test runner. The examples run one unit test file and one integration test file. Only the integration tests require `TEST_DATABASE_URL`.

```powershell
npm run build
node --require dotenv/config --test tests/age.test.cjs
node --require dotenv/config --test tests/doctor.api.test.cjs
```

You can also run `npm run test:readings`, `npm run test:reports`, or `npm run test:doctor`. Set `TEST_DATABASE_URL` in your shell for these scripts because they do not load `.env`.

## Doctor access and demo data

For demo data, point `DATABASE_URL` in the backend `.env` at an empty development database. You can also connect to your existing development database as the application database user, run `CREATE SCHEMA sweety_demo;`, and append `?options=-c%20search_path%3Dsweety_demo` to its connection URL. If the URL already has query parameters, append the option with `&` instead of `?`. Use the same connection URL for all three commands and set `NODE_ENV=development`.

```sh
npm run migrate
npm run seed
npm run dev
```

Run each command after the previous one succeeds. The seed creates one doctor and twelve patients (`patient01@example.com` through `patient12@example.com`). Eight patients receive sample glucose readings.

To upgrade an existing database, supply real email addresses for users with missing or blank emails before migration 004. Before migration 005, run `ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE;` in the target schema and populate it with verified dates of birth for every existing user. Then rerun `npm run migrate`. Use the dedicated demo database or schema for the seed.

The seed is the only doctor creation path. Change demo credentials before any real deployment. The seed refuses to run in production unless invoked with `npm run seed -- --force`. Rerunning the seed restores demo credentials and invalidates existing demo sessions.

Roles live in `users.role`. Signup always creates a patient and requires email, mobile number, and date of birth. Local mobile numbers default to India (+91) and are stored in E.164. Sign in uses either email or mobile number. Age is computed using the app timezone. A Feb 29 birthday counts on Mar 1 in non-leap years.

Every doctor has read-only access to every patient through `/api/doctor/patients`. The rule is isolated in `canDoctorAccessPatient` for a future assignment-based policy. Patient self-service endpoints require the patient role.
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
## Reports API
The three read-only endpoints use the same access cookie or bearer token as the glucose readings API. They compute reports from the signed-in user's current readings.

| Method | Path | Inclusive period |
| --- | --- | --- |
| GET | `/api/reports/daily` | The selected date |
| GET | `/api/reports/month-to-date` | The first day of the selected month through the selected date |
| GET | `/api/reports/previous-month` | The full month before the selected date's month. January rolls back to December of the previous year. |

Pass `?date=YYYY-MM-DD` to select a date. Missing or empty dates use today's date in the time zone supplied by `X-Client-Time-Zone`. If the header is missing, the API uses `APP_TIMEZONE` (default UTC). An invalid time zone falls back to UTC. The same timezone determines whether a selected date is in the future. Future dates, dates before 2000-01-01, invalid dates, and unknown query parameters return 400.

Each response includes the period and a summary with count, highest, lowest, and average. The average is the mean of all readings in the period, rounded to one decimal place. Daily reports also list readings in slot order. Empty reports return 200 with `isEmpty: true`, a count of zero, and null summary values for highest, lowest, and average.

Status metrics assume that values below 70 mg/dL are low, 70 through 180 mg/dL are in range, and values above 180 mg/dL are high. `timeInRangePct` is the percentage of recorded readings in range, rounded to one decimal place. Monthly reports include days logged, highest and lowest readings, slot averages, and a per-day summary. Tied extremes use the most recent date, then slot order. For empty periods, scalar and object metrics return null and lists return empty arrays.

## Assumptions

- The previous-month report is the whole month before the selected date's month. January rolls back to December of the previous year.
- The daily, month-to-date and previous-month ranges include both the start and end dates.
- Dates are `YYYY-MM-DD` strings. Reading dates are checked against the browser's time zone (`X-Client-Time-Zone` header). Reports use the same header, with the server's `APP_TIMEZONE` as the default when the header is absent.
- A future date is rejected for readings and for reports.
- Glucose values must be whole numbers from 40 to 600 mg/dL. A decimal such as 120.5 gets the range message.
- Each day allows one reading per slot and at most 4 readings. When a day is full, the "4 readings per day" message is shown instead of the duplicate-slot message.
- A single edit changes one reading, so two readings cannot swap slots in one request.
- Readings are permanently deleted.
- Report averages are the mean of all readings in the period, rounded to 1 decimal.
- Glucose status thresholds are placeholders for display, not medical advice: below 70 is low, 70 to 180 is in range, above 180 is high.
- The brief asks for name, email and password at signup. I also require a **mobile number** and **date of birth**. Because the app has a doctor portal, doctors need a way to contact a patient, and a mobile number is the most direct one. Date of birth lets doctors see a patient's age. Email stays mandatory, as the brief requires, and remains a second way to identify and reach the user.
- Login accepts either email or mobile number, so users can sign in with whichever they remember. This is a convenience for older users, who may find a phone number easier than an email address.
- Mobile numbers without a country code are treated as India (+91) and stored in E.164 format. The mobile number is currently used for login and for the doctor's patient view. It is not used to send SMS yet, and the alert idea in the Notes section would build on it.
- API login and signup requests must come from the origin set in `CORS_ORIGIN`. Tools such as Postman or curl need an `Origin` header with that value.
- Doctor accounts can only be created by the seed script. Public signup always creates a patient.
- **Doctor–patient assignment.** Today every doctor sees every patient. In a real system an admin (or the patient) would assign each patient to a doctor, and doctors would see only their own patients. The proposed abnormal-reading alerts would also need this, so they reach the right doctor.

## Notes: what I would add with more time

1. **Abnormal reading alerts.** When a reading is too high or too low, the system sends an alert to the patient's assigned doctor so the patient gets medical support quickly. This needs patients to be assigned to doctors first.
2. **Family members under one login.** A user can add other members and keep their glucose data in the same account. This helps when the patient is very old and a family member helps with the readings.
3. **Mobile app.** A mobile app so users can add readings and view reports easily from their phone.
