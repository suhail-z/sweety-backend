import { Router } from 'express';
import type { Pool } from 'pg';
import { HttpError } from '../../auth/http-error';
import { requirePatient } from '../../middleware/requireRole';
import { requireAuth } from '../../auth/require-auth';
import { todayInAppTimezone } from '../../shared/clock';
import { reportHandler } from './reports.controller';
import { createReportsRepository } from './reports.repository';
import { createReportsService } from './reports.service';

export function reportsRoutes(pool: Pool, jwtSecret: string, today = todayInAppTimezone) {
  const router = Router();
  const service = createReportsService(createReportsRepository(pool), today);
  router.use((_req, res, next) => {
    res.locals.reportsApi = true;
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireAuth(pool, jwtSecret), requirePatient);
  router.get('/daily', reportHandler(service, 'daily'));
  router.get('/month-to-date', reportHandler(service, 'month-to-date'));
  router.get('/previous-month', reportHandler(service, 'previous-month'));
  router.use((_req, _res, next) => next(new HttpError(404, 'Route not found.')));
  return router;
}
