import { attachDatabasePool } from '@vercel/functions';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type DbClient = ReturnType<typeof createDb>;

function createDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Missing DATABASE_URL environment variable.');
  }

  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

  const pool = new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 15_000,
  });

  attachDatabasePool(pool);

  return drizzle(pool, { schema });
}

let _db: DbClient | null = null;

/**
 * Lazy Drizzle Postgres client so Next.js build evaluation never throws when DATABASE_URL is absent.
 */
export function getDb(): DbClient {
  if (!_db) {
    _db = createDb();
  }
  return _db;
}

export { schema };
