# Sweety backend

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
