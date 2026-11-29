import type { ReadingSlot } from '../glucose-readings/glucose-readings.constants';

export type ReportType = 'daily' | 'month-to-date' | 'previous-month';

export interface DateRange {
  from: string;
  to: string;
}

export interface ReportSummary {
  count: number;
  highest: number | null;
  lowest: number | null;
  average: number | null;
}

export interface ReportReadingItem {
  id: string;
  readingDate: string;
  slot: ReadingSlot;
  slotLabel: string;
  valueMgDl: number;
}

export interface DailySeriesPoint {
  date: string;
  readingDate: string;
  count: number;
  average: number;
  highest: number;
  lowest: number;
  bySlot: Record<ReadingSlot, number | null>;
}

export interface ReportResponse {
  report: ReportType;
  selectedDate: string;
  period: DateRange & { label: string };
  isEmpty: boolean;
  summary: ReportSummary;
  readings?: ReportReadingItem[];
  statusCounts?: { low: number; inRange: number; high: number } | null;
  timeInRangePct?: number | null;
  daysLogged?: number | null;
  highestReading?: ReportReadingDetails | null;
  lowestReading?: ReportReadingDetails | null;
  averageBySlot?: { slot: ReadingSlot; average: number }[];
  dailySeries?: DailySeriesPoint[];
}

export type ReportReadingDetails = Pick<ReportReadingItem, 'readingDate' | 'slot' | 'valueMgDl'>;
