/**
 * Apply schema migrations (drizzle-kit generated SQL, as the OWNER role)
 * followed by the hand-written policy migration files (roles, grants, RLS).
 *
 * The owner role bypasses row-level security by design: it exists to create
 * and alter the security apparatus itself. Application traffic NEVER uses it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadAppConfig } from '@church-connect/config';
import { loadEnv, PACKAGE_ROOT } from './env';

export async function applyMigrations(ownerUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: ownerUrl, max: 1 });
  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: path.join(PACKAGE_ROOT, 'drizzle') });
    console.log('Schema migrations applied.');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS __policy_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const policiesDir = path.join(PACKAGE_ROOT, 'policies');
    const files = fs
      .readdirSync(policiesDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const applied = await pool.query<{ name: string }>(
        'SELECT name FROM __policy_migrations WHERE name = $1',
        [file],
      );
      if ((applied.rowCount ?? 0) > 0) continue;
      const sqlText = fs.readFileSync(path.join(policiesDir, file), 'utf8');
      await pool.query(sqlText);
      await pool.query('INSERT INTO __policy_migrations (name) VALUES ($1)', [file]);
      console.log(`Policy migration applied: ${file}`);
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  loadEnv();
  const config = loadAppConfig();
  await applyMigrations(config.databaseOwnerUrl);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exit(1);
  });
}
