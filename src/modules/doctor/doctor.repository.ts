import type { Pool } from 'pg';
import type { UserRecord } from '../../types/user';

type Patient = Pick<UserRecord, 'id' | 'fullName' | 'email' | 'mobileNumber' | 'dateOfBirth'>;
const columns = 'id, full_name AS "fullName", email, mobile_number AS "mobileNumber", date_of_birth AS "dateOfBirth"';

export async function listPatients(pool: Pool, page: number, limit: number, search: string) {
  const pattern = search ? '%' + search.replace(/[\\%_]/g, '\\$&') + '%' : null;
  const where = `WHERE role = 'PATIENT' AND ($1::text IS NULL OR full_name ILIKE $1 OR email ILIKE $1 OR mobile_number ILIKE $1)`;
  const { rows } = await pool.query<(Patient | { id: null }) & { total: number }>(`
    WITH matching AS (SELECT id, full_name, email, mobile_number, date_of_birth FROM users ${where}),
    page AS (SELECT * FROM matching ORDER BY full_name ASC, id ASC LIMIT $2 OFFSET $3)
    SELECT ${columns}, total FROM (SELECT count(*)::int AS total FROM matching) AS totals
    LEFT JOIN page ON true
    ORDER BY full_name ASC, id ASC
  `, [pattern, limit, (page - 1) * limit]);
  return {
    total: rows[0].total,
    rows: rows.flatMap(row => {
      if (row.id === null) return [];
      const { total, ...patient } = row;
      return [patient];
    }),
  };
}

export async function getPatient(pool: Pool, id: string) {
  const { rows } = await pool.query<Patient & Pick<UserRecord, 'createdAt'>>(`
    SELECT ${columns}, created_at AS "createdAt" FROM users WHERE id = $1 AND role = 'PATIENT'
  `, [id]);
  return rows[0];
}
