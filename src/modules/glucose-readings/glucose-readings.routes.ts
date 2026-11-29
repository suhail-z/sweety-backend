import { json, Router } from 'express';
import type { Pool } from 'pg';
import { HttpError } from '../../auth/http-error';
import { requirePatient } from '../../middleware/requireRole';
import { requireAuth } from '../../auth/require-auth';
import type { serverConfig } from '../../config/env';
import { calendarDate } from '../../shared/clock';
import { createReadingsController } from './glucose-readings.controller';
import { createReadingsService } from './glucose-readings.service';

export function glucoseReadingsRoutes(
  pool: Pool,
  config: ReturnType<typeof serverConfig>,
  today: (timeZone?: string) => string = calendarDate,
) {
  const router = Router();
  const controller = createReadingsController(createReadingsService(pool, today));
  const parseBody = json({ limit: '16kb', strict: false });
  router.use((_req, res, next) => {
    res.locals.readingsApi = true;
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireAuth(pool, config.jwtSecret), requirePatient);
  router.use((req, _res, next) => {
    const origin = req.get('Origin');
    if (['POST', 'PATCH', 'DELETE'].includes(req.method) && origin !== undefined && !config.allowedOrigins.has(origin)) {
      return next(new HttpError(403, 'Open the app at its configured URL and try again.'));
    }
    next();
  });
  router.get('/', controller.list);
  router.post('/', parseBody, controller.create);
  router.get('/:id', controller.get);
  router.patch('/:id', parseBody, controller.update);
  router.delete('/:id', controller.remove);
  router.use((_req, _res, next) => next(new HttpError(404, 'Route not found.')));
  return router;
}
