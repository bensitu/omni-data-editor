import { readFile } from 'node:fs/promises';
import pg, { type Pool, type PoolClient } from 'pg';

export function connect(connectionString: string | undefined) {
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    lock_timeout: 4000,
    idle_in_transaction_session_timeout: 15000,
  });
  pool.on('error', () =>
    console.error('The database connection was interrupted.'),
  );
  return pool;
}

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function migrate(pool: Pool) {
  await transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('order_schema_versions'))",
    );
    await client.query(
      'CREATE TABLE IF NOT EXISTS order_schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const inserted = await client.query(
      'INSERT INTO order_schema_versions (version) VALUES (1) ON CONFLICT DO NOTHING',
    );
    if (inserted.rowCount)
      await client.query(
        await readFile(
          new URL('../migrations/001-orders.sql', import.meta.url),
          'utf8',
        ),
      );
  });
}
