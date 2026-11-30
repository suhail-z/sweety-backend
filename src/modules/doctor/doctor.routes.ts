import { Router } from 'express';
import type { Pool } from 'pg';
import { requireAuth } from '../../auth/require-auth';
import { requireDoctor } from '../../middleware/requireRole';
import { calendarDate, todayInAppTimezone } from '../../shared/clock';
import { createReadingsService } from '../glucose-readings/glucose-readings.service';
import { createReportsRepository } from '../reports/reports.repository';
import { parseReportQuery } from '../reports/reports.schemas';
import { createReportsService } from '../reports/reports.service';
import { assertDoctorCanAccessPatient } from './doctor-access';
import { createDoctorController } from './doctor.controller';
import { createDoctorService } from './doctor.service';

export function doctorRoutes(pool: Pool, jwtSecret: string, today = todayInAppTimezone) {
  const router = Router();
  const controller = createDoctorController(createDoctorService(pool, today));
  const readings = createReadingsService(pool, calendarDate);
  const reports = createReportsService(createReportsRepository(pool), today);

  router.use((_req, res, next) => {
    res.locals.doctorApi = true;
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireAuth(pool, jwtSecret), requireDoctor);
  router.param('patientId', async (req, _res, next, id: string) => {
    await assertDoctorCanAccessPatient(pool, req.user!.id, id);
    next();
  });
  router.get('/patients', controller.list);
  router.get('/patients/:patientId', controller.detail);
  router.get('/patients/:patientId/readings', async (req, res) => {
    res.json(await readings.list(req.params.patientId, req.query));
  });
  for (const type of ['daily', 'month-to-date', 'previous-month'] as const) {
    router.get(`/patients/:patientId/reports/${type}`, async (req, res) => {
      const { date } = parseReportQuery(req.query);
      res.json(await reports.getReport(req.params.patientId, type, date, req.get('X-Client-Time-Zone')));
    });
  }
  return router;
}
