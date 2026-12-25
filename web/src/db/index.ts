import { attachDatabasePool } from '@vercel/functions';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type DbClient = ReturnType<typeof createDb>;

function createDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Missing DATABASE_URL environment variable.');
  }

  const client = postgres(connectionString, {
    prepare: false, // Required for Supabase PgBouncer Transaction pooler (port 6543)
    max: 5,
    idle_timeout: 20,
    connect_timeout: 15,
  });

  attachDatabasePool(client);

  return drizzle(client, { schema });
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
