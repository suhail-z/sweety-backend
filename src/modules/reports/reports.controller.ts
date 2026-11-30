import type { Request, Response } from 'express';
import { parseReportQuery } from './reports.schemas';
import type { createReportsService } from './reports.service';
import type { ReportType } from './reports.types';

export function reportHandler(service: ReturnType<typeof createReportsService>, type: ReportType) {
  return async (req: Request, res: Response) => {
    const { date } = parseReportQuery(req.query);
    res.json(await service.getReport(req.user!.id, type, date, req.get('X-Client-Time-Zone')));
  };
}
