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
