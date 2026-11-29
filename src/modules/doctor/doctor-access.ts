import type { Pool } from 'pg';
import { HttpError } from '../../auth/http-error';
import type { UserRole } from '../../types/user';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const patientNotFound = () => new HttpError(404, 'Patient not found.', undefined, 'PATIENT_NOT_FOUND');

export async function canDoctorAccessPatient(pool: Pool, _doctorId: string, patientId: string) {
  // All doctors can view all patients. Assignment checks belong here.
  const { rows } = await pool.query<{ role: UserRole }>('SELECT role FROM users WHERE id = $1', [patientId]);
  return rows[0]?.role === 'PATIENT';
}

export async function assertDoctorCanAccessPatient(pool: Pool, doctorId: string, patientId: string) {
  if (!uuid.test(patientId) || !(await canDoctorAccessPatient(pool, doctorId, patientId))) {
    throw patientNotFound();
  }
}
