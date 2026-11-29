import '../../db/pool';
import type { Pool } from 'pg';
import { readingSlots, slotOrder, type ReadingSlot } from '../glucose-readings/glucose-readings.constants';
import { HIGH_ABOVE, LOW_BELOW } from './reports.constants';
import type { DailySeriesPoint, ReportReadingItem, ReportSummary, ReportReadingDetails } from './reports.types';

interface SummaryRow {
  count: number;
  highest: number | null;
  lowest: number | null;
  average: string | null;
  low: number;
  in_range: number;
  high: number;
}

interface ReadingRow {
  id: string;
  reading_date: string;
  slot: ReadingSlot;
  value_mg_dl: number;
}

export function createReportsRepository(pool: Pool) {
  return {
    async getSummary(userId: string, from: string, to: string) {
      const { rows: [row] } = await pool.query<SummaryRow>(
        `SELECT COUNT(*)::int AS count, MAX(value_mg_dl) AS highest,
                MIN(value_mg_dl) AS lowest, ROUND(AVG(value_mg_dl), 1) AS average,
                (COUNT(*) FILTER (WHERE value_mg_dl < $4))::int AS low,
                (COUNT(*) FILTER (WHERE value_mg_dl BETWEEN $4 AND $5))::int AS in_range,
                (COUNT(*) FILTER (WHERE value_mg_dl > $5))::int AS high
         FROM glucose_readings
         WHERE user_id = $1 AND reading_date BETWEEN $2 AND $3`,
        [userId, from, to, LOW_BELOW, HIGH_ABOVE],
      );
      const summary: ReportSummary = {
        count: row.count,
        highest: row.highest === null ? null : Number(row.highest),
        lowest: row.lowest === null ? null : Number(row.lowest),
        average: row.average === null ? null : Number(row.average),
      };
      return { summary, statusCounts: { low: row.low, inRange: row.in_range, high: row.high } };
    },

    async getMonthlyMetrics(userId: string, from: string, to: string) {
      const { rows: [row] } = await pool.query<{
        highest_reading: ReportReadingDetails | null;
        lowest_reading: ReportReadingDetails | null;
        average_by_slot: { slot: ReadingSlot; average: number }[] | null;
        daily_series: DailySeriesPoint[] | null;
      }>(
        `WITH period AS (
           SELECT reading_date AS "readingDate", slot, value_mg_dl AS "valueMgDl"
           FROM glucose_readings
           WHERE user_id = $1 AND reading_date BETWEEN $2 AND $3
         ), by_slot AS (
           SELECT slot, ROUND(AVG("valueMgDl"), 1) AS average FROM period GROUP BY slot
         ), by_day AS (
           SELECT "readingDate", "readingDate" AS date, ROUND(AVG("valueMgDl"), 1) AS average,
                  MAX("valueMgDl") AS highest, MIN("valueMgDl") AS lowest, COUNT(*)::int AS count,
                  json_build_object(
                    'MORNING_FASTING', MAX("valueMgDl") FILTER (WHERE slot = 'MORNING_FASTING'),
                    'AFTER_BREAKFAST', MAX("valueMgDl") FILTER (WHERE slot = 'AFTER_BREAKFAST'),
                    'AFTER_LUNCH', MAX("valueMgDl") FILTER (WHERE slot = 'AFTER_LUNCH'),
                    'AFTER_DINNER', MAX("valueMgDl") FILTER (WHERE slot = 'AFTER_DINNER')
                  ) AS "bySlot"
           FROM period GROUP BY "readingDate"
         )
         SELECT
           (SELECT row_to_json(p) FROM period AS p
            ORDER BY "valueMgDl" DESC, "readingDate" DESC, array_position($4::text[], slot)
            LIMIT 1) AS highest_reading,
           (SELECT row_to_json(p) FROM period AS p
            ORDER BY "valueMgDl", "readingDate" DESC, array_position($4::text[], slot)
            LIMIT 1) AS lowest_reading,
           (SELECT json_agg(s ORDER BY array_position($4::text[], slot)) FROM by_slot AS s) AS average_by_slot,
           (SELECT json_agg(d ORDER BY "readingDate") FROM by_day AS d) AS daily_series`,
        [userId, from, to, slotOrder],
      );
      return {
        highestReading: row.highest_reading,
        lowestReading: row.lowest_reading,
        averageBySlot: row.average_by_slot ?? [],
        dailySeries: row.daily_series ?? [],
      };
    },

    async getDailyReadings(userId: string, date: string): Promise<ReportReadingItem[]> {
      const { rows } = await pool.query<ReadingRow>(
        `SELECT id, reading_date, slot, value_mg_dl
         FROM glucose_readings
         WHERE user_id = $1 AND reading_date = $2
         ORDER BY array_position($3::text[], slot::text)`,
        [userId, date, slotOrder],
      );
      return rows.map(row => ({
        id: row.id,
        readingDate: row.reading_date,
        slot: row.slot,
        slotLabel: readingSlots[row.slot],
        valueMgDl: row.value_mg_dl,
      }));
    },
  };
}
