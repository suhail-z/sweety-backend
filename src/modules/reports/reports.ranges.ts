import { daysInMonth, formatDateLabel } from '../../shared/date-utils';
import type { DateRange, ReportType } from './reports.types';

export function getReportRange(type: ReportType, selectedDate: string): DateRange {
  if (type === 'daily') return { from: selectedDate, to: selectedDate };
  if (type === 'month-to-date') return { from: selectedDate.slice(0, 7) + '-01', to: selectedDate };

  const [year, month] = selectedDate.split('-').map(Number);
  const previousYear = month === 1 ? year - 1 : year;
  const previousMonth = month === 1 ? 12 : month - 1;
  const prefix = `${String(previousYear).padStart(4, '0')}-${String(previousMonth).padStart(2, '0')}`;
  return { from: prefix + '-01', to: `${prefix}-${daysInMonth(previousYear, previousMonth)}` };
}

export function formatPeriodLabel({ from, to }: DateRange) {
  const start = formatDateLabel(from);
  return from === to ? start : `${start} – ${formatDateLabel(to)}`;
}
