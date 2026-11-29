import express from 'express';
import { authRoutes } from './auth/routes';
import { serverConfig } from './config/env';
import { createPool } from './db/pool';
import { handleError } from './middleware/error-handler';
import { glucoseReadingsRoutes } from './modules/glucose-readings/glucose-readings.routes';
import { doctorRoutes } from './modules/doctor/doctor.routes';
import { reportsRoutes } from './modules/reports/reports.routes';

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
      res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Client-Time-Zone');
      return res.sendStatus(204);
    }
    next();
  });
}
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes(pool, config));
app.use('/api/glucose-readings', glucoseReadingsRoutes(pool, config));
app.use('/api/doctor', doctorRoutes(pool, config.jwtSecret));
app.use('/api/reports', reportsRoutes(pool, config.jwtSecret));
app.use((_req, res) => res.status(404).json({ message: 'Route not found.' }));

app.use(handleError);
pool.on('error', () => console.error('An idle database connection failed.'));
const server = app.listen(config.port, () => console.log(`Sweety API listening on port ${config.port}.`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => void pool.end()));
}
