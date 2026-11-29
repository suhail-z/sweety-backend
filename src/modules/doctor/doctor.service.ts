import type { Pool } from 'pg';
import { calculateAge } from '../../shared/age';
import { patientNotFound } from './doctor-access';
import * as repository from './doctor.repository';
import { parsePatientList } from './doctor.schemas';

export function createDoctorService(pool: Pool, today: () => string) {
  return {
    async list(query: unknown) {
      const { page, limit, search } = parsePatientList(query);
      const { rows, total } = await repository.listPatients(pool, page, limit, search);
      const date = today();
      return {
        data: rows.map(({ dateOfBirth, ...patient }) => ({ ...patient, age: calculateAge(dateOfBirth, date) })),
        meta: { count: rows.length, page, pageSize: limit, total, totalPages: Math.ceil(total / limit) },
      };
    },
    async detail(id: string) {
      const patient = await repository.getPatient(pool, id);
      if (!patient) throw patientNotFound();
      return { ...patient, age: calculateAge(patient.dateOfBirth, today()) };
    },
  };
}
