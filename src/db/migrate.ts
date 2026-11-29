import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createPool, transaction } from './pool';

const legacyTables = new Map([
  ['001_create_users.sql', 'users'],
  ['002_create_glucose_readings.sql', 'glucose_readings'],
]);

async function migrate() {
  const directory = resolve(__dirname, 'migrations');
  const files = (await readdir(directory)).filter(name => /^\d+_.+\.sql$/.test(name)).sort();
  const pool = createPool();
  try {
    await transaction(pool, async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('sweety_schema_migrations'))");
      await client.query(`
        CREATE TABLE IF NOT EXISTS sweety_schema_migrations (
          filename TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      const applied = await client.query<{ filename: string }>('SELECT filename FROM sweety_schema_migrations');
      const appliedNames = new Set(applied.rows.map(row => row.filename));

      for (const file of files) {
        if (appliedNames.has(file)) continue;

        const table = legacyTables.get(file);
        const existing = table && (await client.query<{ present: boolean }>(
          'SELECT to_regclass(format(\'%I.%I\', current_schema(), $1::text)) IS NOT NULL AS present',
          [table],
        )).rows[0].present;
        if (!existing) {
          const sql = await readFile(resolve(directory, file), 'utf8');
          // The original SQL files also support standalone execution.
          try {
            await client.query(sql.replace(/^\s*BEGIN;\s*/i, '').replace(/\s*COMMIT;\s*$/i, ''));
          } catch (error) {
            throw new Error(`${file} failed: ${error instanceof Error ? error.message : 'SQL execution failed.'}`, {
              cause: error,
            });
          }
        }
        await client.query('INSERT INTO sweety_schema_migrations (filename) VALUES ($1)', [file]);
      }
    });
    console.log('Sweety migrations are up to date.');
  } finally {
    await pool.end();
  }
}

migrate().catch(error => {
  console.error(error instanceof Error ? error.message : 'Migration failed.');
  process.exitCode = 1;
});
