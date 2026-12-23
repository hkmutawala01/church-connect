/**
 * Connection management.
 *
 * Two connection profiles exist by design:
 *
 * 1. The **app pool** — connects as the restricted `church_app` role against
 *    which all row-level security policies are enforced. Every request the
 *    API serves goes through this pool, inside a transaction that sets the
 *    tenant context (see `context.ts`).
 *
 * 2. The **owner pool** — used ONLY by migrations, seeds and policy scripts.
 *    It must never serve application traffic.
 */
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
export type DbOrTx = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export function createPool(connectionString: string, max = 10): Pool {
  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

export function createDb(pool: Pool): Db {
  return drizzle(pool, { schema });
}

export { schema };
