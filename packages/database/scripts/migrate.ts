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
import { createHash } from 'node:crypto';
import { loadAppConfig } from '@church-connect/config';
import { syncRolesAndPermissions } from '../src/role-sync';
import { loadEnv, PACKAGE_ROOT } from './env';

/**
 * Bootstrap the runtime role BEFORE any schema migration (audit round 3,
 * C1 + C2). The drizzle migrations 0005/0006 already `GRANT ... TO
 * church_app`, so the role must exist first — previously it was only
 * created by policy file 0001 afterwards, which made `pnpm db:migrate`
 * fail on every empty database.
 *
 * The password is NEVER hardcoded (C2): it is taken from the application's
 * DATABASE_URL — in production that value comes from the deployment
 * secret, and this bootstrap rotates the existing role password to match
 * it, so any previously-published default is replaced on the next migrate.
 */
export async function ensureRuntimeRole(
  ownerPool: Pool,
  appDatabaseUrl: string,
  mode: 'create-or-rotate' | 'create-only' = 'create-or-rotate',
): Promise<void> {
  const url = new URL(appDatabaseUrl);
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (username !== 'church_app') {
    throw new Error(
      `The application must connect as the 'church_app' role (found '${username}' in DATABASE_URL) — ` +
        'row-level security grants target church_app.',
    );
  }
  // Double single-quotes for a safe SQL string literal; the value comes from
  // the deployment's own secret, never from user input.
  const escaped = password.replace(/'/g, "''");
  await ownerPool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'church_app') THEN
        CREATE ROLE church_app LOGIN PASSWORD '${escaped}';
      ELSE
        -- Rotate to the configured secret (C2): replaces any earlier
        -- default password, e.g. from installs created before this fix.
        -- 'create-only' (restore drills, audit round 4 N6) NEVER touches an
        -- existing role: roles are server-global, so a drill on the
        -- production server must not reset the live application's password.
        IF '${mode}' = 'create-or-rotate' THEN
          ALTER ROLE church_app LOGIN PASSWORD '${escaped}';
        END IF;
      END IF;
    END $$;
  `);
  await ownerPool.query('GRANT USAGE ON SCHEMA public TO church_app');
}

export async function applyMigrations(
  ownerUrl: string,
  appDatabaseUrl: string,
  roleMode: 'create-or-rotate' | 'create-only' = 'create-or-rotate',
): Promise<void> {
  const pool = new Pool({ connectionString: ownerUrl, max: 1 });
  try {
    await ensureRuntimeRole(pool, appDatabaseUrl, roleMode);

    // Audit round 5, N2: installs created from earlier uploads recorded
    // migration timestamps dated in the future (up to 2027-01-01) — drizzle
    // applies only entries NEWER than the last recorded one, so every
    // migration generated before that date would be silently skipped, and
    // databases installed from earlier uploads could miss or re-run entries.
    // The journal is the source of truth: any recorded row whose SQL HASH
    // matches a current folder migration is re-dated to that migration's
    // timestamp. Real upgrade scenarios all converge: every applied entry
    // aligns with the journal, and everything not yet applied runs in order.
    try {
      const { rows: recorded } = await pool.query<{ hash: string }>(
        'SELECT hash FROM drizzle.__drizzle_migrations',
      );
      const journalPath = path.join(PACKAGE_ROOT, 'drizzle/meta/_journal.json');
      const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
        entries: { tag: string; when: number }[];
      };
      for (const entry of journal.entries) {
        const sqlText = fs.readFileSync(path.join(PACKAGE_ROOT, 'drizzle', `${entry.tag}.sql`)).toString();
        const hash = createHash('sha256').update(sqlText).digest('hex');
        if (recorded.some((r) => r.hash === hash)) {
          await pool.query(
            'UPDATE drizzle.__drizzle_migrations SET created_at = $1 WHERE hash = $2 AND created_at <> $1',
            [entry.when, hash],
          );
        }
      }
    } catch {
      /* fresh database — nothing recorded yet */
    }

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

    // Audit round 5, R2: permissions + system role templates are synced on
    // EVERY migrate — idempotent and non-destructive — so upgraded
    // databases receive new permissions (e.g. staff:manage) and new
    // tenants get their roles without depending on the demo seed.
    await syncRolesAndPermissions(pool);
    console.log('Permission catalog and role templates synced.');
  } finally {
    await pool.end();
  }
}

async function main() {
  loadEnv();
  const config = loadAppConfig();
  await applyMigrations(config.databaseOwnerUrl, config.DATABASE_URL);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exit(1);
  });
}
