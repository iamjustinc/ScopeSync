import pg from 'pg';

// Return DATE columns as plain 'YYYY-MM-DD' strings instead of local-midnight Dates.
pg.types.setTypeParser(1082, (v) => v);
// Return numeric (effort hours) as JS numbers.
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// Return bigint ids as JS numbers (ids stay far below 2^53).
pg.types.setTypeParser(20, (v) => Number(v));

export type Db = pg.Pool | pg.PoolClient;

let pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set');
    // On Vercel many short-lived instances share one database: keep each instance's pool
    // small and release idle connections quickly. Locally a larger, longer-lived pool is fine.
    const serverless = !!process.env.VERCEL;
    pool = new pg.Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX ?? (serverless ? 5 : 10)),
      idleTimeoutMillis: serverless ? 5_000 : 10_000,
      connectionTimeoutMillis: 15_000,
    });
    // An idle connection can be closed by the database (restart, failover, sleep/wake). Without
    // a listener that event is an uncaught exception and stops the server; with one, the pool
    // discards the dead connection and opens a new one on the next query.
    pool.on('error', (err) => {
      console.error(`Database connection lost (${err.message}); it will be re-established on the next query.`);
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function query<T extends pg.QueryResultRow = any>(
  db: Db,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await db.query<T>(text, params);
  return res.rows;
}

export async function one<T extends pg.QueryResultRow = any>(
  db: Db,
  text: string,
  params: unknown[] = [],
): Promise<T | undefined> {
  const rows = await query<T>(db, text, params);
  return rows[0];
}

/** Run fn inside a single transaction; everything commits or nothing does. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
