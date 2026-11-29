import { formatPeriodLabel, getReportRange } from './reports.ranges';
import type { createReportsRepository } from './reports.repository';
import { resolveReportDate } from './reports.schemas';
import type { ReportResponse, ReportType } from './reports.types';

export function createReportsService(repository: ReturnType<typeof createReportsRepository>, today: () => string) {
  return {
    async getReport(userId: string, type: ReportType, rawDate?: unknown): Promise<ReportResponse> {
      const selectedDate = resolveReportDate(rawDate, today());
      const range = getReportRange(type, selectedDate);
      const [{ summary, statusCounts }, details] = await Promise.all([
        repository.getSummary(userId, range.from, range.to),
        type === 'daily'
          ? repository.getDailyReadings(userId, selectedDate).then(readings => ({ readings }))
          : repository.getMonthlyMetrics(userId, range.from, range.to).then(metrics => ({
            ...metrics,
            daysLogged: metrics.dailySeries.length || null,
          })),
      ]);
      const isEmpty = summary.count === 0;

      return {
        report: type,
        selectedDate,
        period: { ...range, label: formatPeriodLabel(range) },
        isEmpty,
        summary,
        statusCounts: isEmpty ? null : statusCounts,
        timeInRangePct: isEmpty ? null : Math.round(statusCounts.inRange * 1000 / summary.count) / 10,
        ...details,
      };
    },
  };
}
