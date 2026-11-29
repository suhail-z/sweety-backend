import { DatabaseError } from 'pg';
import { hashPassword } from '../auth/password';
import { upsertSeedUser } from '../auth/repository';
import { createPool, transaction } from '../db/pool';
import { slotOrder } from '../modules/glucose-readings/glucose-readings.constants';
import { todayInAppTimezone } from '../shared/clock';

const patients = [
  'Asha Nair', 'Bina Shah', 'Chitra Rao', 'Deepak Iyer', 'Farah Khan', 'Gita Das',
  'Hari Patel', 'Isha Sen', 'Jaya Roy', 'Kiran Mehta', 'Leela Bose', 'Mohan Jain',
];

async function seed() {
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
    throw new Error('Seeding is disabled in production without --force.');
  }
  const pool = createPool();
  try {
    const [doctorHash, patientHash] = await Promise.all([hashPassword('Doctor@123'), hashPassword('Patient@123')]);
    const today = todayInAppTimezone();
    const emails = await transaction(pool, async client => {
      const doctorEmail = 'suhail@hospital.com';
      await upsertSeedUser(client, {
        fullName: 'Dr. Suhail', email: doctorEmail, mobileNumber: '+919696969696',
        passwordHash: doctorHash, role: 'DOCTOR', dateOfBirth: '1985-06-15',
      });

      const accounts = [doctorEmail];
      for (const [index, fullName] of patients.entries()) {
        const number = String(index + 1).padStart(2, '0');
        const email = `patient${number}@example.com`;
        const userId = await upsertSeedUser(client, {
          fullName, email, mobileNumber: `+9190000000${number}`,
          role: 'PATIENT', passwordHash: patientHash, dateOfBirth: `${1950 + 5 * index}-04-12`,
        });
        accounts.push(email);
        if (index >= 8) continue;
        await client.query(`
          INSERT INTO glucose_readings (user_id, reading_date, slot, value_mg_dl)
          SELECT $1, $2::date - day, ($3::text[])[slot_index],
                 70 + ((day * 17 + slot_index * 29 + $4::int * 13) % 151)
          FROM generate_series(0, 29) AS day
          CROSS JOIN generate_series(1, 4) AS slot_index
          WHERE (day + $4::int) % 7 <> 6 AND slot_index <= 1 + (day + $4::int) % 4
          ON CONFLICT (user_id, reading_date, slot) DO NOTHING
        `, [userId, today, slotOrder, index]);
      }
      return accounts;
    });
    console.log('Seeded 1 doctor and 12 demo patients:', emails.join(', '));
  } finally {
    await pool.end();
  }
}

seed().catch(error => {
  if (error instanceof DatabaseError && ['42703', '42P01'].includes(error.code ?? '')) {
    console.error('The database schema is missing tables or columns required by the seed. Run npm run migrate with the same DATABASE_URL and resolve any migration failure before retrying.');
  } else if (error instanceof DatabaseError && error.code === '23505' && error.constraint === 'users_mobile_number_key') {
    console.error('A demo mobile number is already assigned to an account with a different email. Use a dedicated development database or schema for demo seeding.');
  } else {
    console.error(error instanceof Error ? error.message : 'Seeding failed.');
  }
  process.exitCode = 1;
});
