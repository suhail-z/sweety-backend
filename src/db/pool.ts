import { Pool, types, type PoolClient } from 'pg';
import { databaseUrl } from '../config/env';

types.setTypeParser(1082, value => value);

export function createPool() {
  return new Pool({ connectionString: databaseUrl(), connectionTimeoutMillis: 5000 });
}

export async function transaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  let releaseError: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      releaseError = new Error('Transaction rollback failed.');
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
