import express, { type ErrorRequestHandler } from 'express';
import { HttpError } from './auth/http-error';
import { authRoutes } from './auth/routes';
import { serverConfig } from './config/env';
import { createPool } from './db/pool';

const config = serverConfig();
const pool = createPool();
const app = express();
app.disable('x-powered-by');
if (config.development) {
  app.use((req, res, next) => {
    res.vary('Origin');
    const origin = req.get('Origin');
    if (!origin || !config.allowedOrigins.has(origin)) return next();

    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS' && req.get('Access-Control-Request-Method')) {
      res.set('Access-Control-Allow-Methods', 'GET, POST');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      return res.sendStatus(204);
    }
    next();
  });
}
app.use('/api/auth', authRoutes(pool, config));
app.use((_req, res) => res.status(404).json({ message: 'Route not found.' }));

const handleError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);

  if (error instanceof HttpError) {
    res.status(error.status).json({ message: error.message });
  } else if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ message: 'Invalid JSON body.' });
  } else if (error?.type === 'entity.too.large') {
    res.status(413).json({ message: 'Request body is too large.' });
  } else {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code)
      ? error.code : undefined;
    const context = { method: req.method, route: req.route?.path, code };
    if (code === '42P01' || code === '42703') {
      console.error('Database schema is incomplete. Run npm run migrate.', context);
      res.status(503).json({ message: 'Account services are temporarily unavailable.' });
      return;
    }
    if (code && (/^08[0-9A-Z]{3}$/.test(code)
      || ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '57P03'].includes(code))) {
      console.error('Database connection failed. Check PostgreSQL and DATABASE_URL.', context);
      res.status(503).json({ message: 'Account services are temporarily unavailable.' });
      return;
    }
    console.error('API request failed.', context);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  }
};

app.use(handleError);
pool.on('error', () => console.error('An idle database connection failed.'));
const server = app.listen(config.port, () => console.log(`Sweety API listening on port ${config.port}.`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => void pool.end()));
}
