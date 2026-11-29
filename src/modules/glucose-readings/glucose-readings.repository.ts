import type { Pool, PoolClient } from 'pg';
import type { GlucoseReading } from '../../types/glucose-reading';
import { readingSlots, slotOrder } from './glucose-readings.constants';
import type { ReadingInput } from './glucose-readings.schemas';

type Database = Pool | PoolClient;
const columns = 'id, reading_date AS "readingDate", slot, value_mg_dl AS "valueMgDl", created_at AS "createdAt", updated_at AS "updatedAt"';

export async function listPage(db: Database, userId: string, from: string | null, to: string | null, limit: number, offset: number, search: string) {
  const order = from === null
    ? 'reading_date DESC, array_position($4::text[], slot) DESC'
    : 'reading_date, array_position($4::text[], slot)';
  const { rows } = await db.query<(GlucoseReading | { id: null }) & { total: number }>(`
    WITH matching AS (
      SELECT * FROM glucose_readings
      WHERE user_id = $1 AND ($2::date IS NULL OR reading_date BETWEEN $2 AND $3::date)
        AND ($7::text = '' OR strpos(lower(($8::jsonb) ->> slot), lower($7)) > 0
          OR strpos(value_mg_dl::text, $7) > 0)
    ),
    page AS (
      SELECT * FROM matching
      ORDER BY ${order}
      LIMIT $5 OFFSET $6
    )
    SELECT ${columns}, total FROM (SELECT count(*)::int AS total FROM matching) AS totals
    LEFT JOIN page ON true
    ORDER BY ${order}
  `, [userId, from, to, slotOrder, limit, offset, search, JSON.stringify(readingSlots)]);
  return {
    total: rows[0].total,
    readings: rows.flatMap(row => {
      if (row.id === null) return [];
      const { total, ...reading } = row;
      return [reading];
    }),
  };
}

export async function find(db: Database, userId: string, id: string, lock = false) {
  const { rows } = await db.query<GlucoseReading>(`
    SELECT ${columns} FROM glucose_readings WHERE id = $1 AND user_id = $2
    ${lock ? 'FOR UPDATE' : ''}
  `, [id, userId]);
  return rows[0];
}

export async function slotsOnDate(db: Database, userId: string, date: string, excludedId?: string) {
  const { rows } = await db.query<Pick<GlucoseReading, 'slot'>>(`
    SELECT slot FROM glucose_readings WHERE user_id = $1 AND reading_date = $2
      AND ($3::uuid IS NULL OR id <> $3)
  `, [userId, date, excludedId ?? null]);
  return rows.map(row => row.slot);
}

export async function insert(db: Pool, userId: string, input: ReadingInput) {
  const { rows } = await db.query<GlucoseReading>(`
    INSERT INTO glucose_readings (user_id, reading_date, slot, value_mg_dl)
    VALUES ($1, $2, $3, $4) RETURNING ${columns}
  `, [userId, input.readingDate, input.slot, input.valueMgDl]);
  return rows[0];
}

export async function update(db: PoolClient, userId: string, id: string, input: ReadingInput) {
  const { rows } = await db.query<GlucoseReading>(`
    UPDATE glucose_readings SET reading_date = $3, slot = $4, value_mg_dl = $5
    WHERE id = $1 AND user_id = $2 RETURNING ${columns}
  `, [id, userId, input.readingDate, input.slot, input.valueMgDl]);
  return rows[0];
}

export async function remove(db: Pool, userId: string, id: string) {
  const { rowCount } = await db.query(
    'DELETE FROM glucose_readings WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId],
  );
  return rowCount === 1;
}
