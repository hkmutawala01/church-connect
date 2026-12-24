/**
 * Audit round 4, N2 — upgrade drill from the PREVIOUS release.
 *
 * The round-3 journal rewrite set every `when` to early-2025 dates, which
 * are OLDER than the timestamps existing installs already recorded in
 * drizzle.__drizzle_migrations — so migrations 0009/0010 were silently
 * skipped on upgrade and sign-in crashed on the missing columns.
 *
 * This drill reproduces the real upgrade path end-to-end:
 *   1. Extract the PREVIOUS release's migration folder from git (original
 *      journal timestamps) and apply it to a scratch database — exactly
 *      what a production database recorded at release 0.2.0 looks like.
 *   2. Run the CURRENT `pnpm db:migrate` entrypoint against it.
 *   3. Assert the new columns/tables from 0009 actually exist afterwards
 *      (and the new policy objects from 0013/0014).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { applyMigrations } from '../scripts/migrate';
import { loadEnv, REPO_ROOT } from '../scripts/env';

const PREV_RELEASE = '920ad45'; // round-2 release (the last before 0009/0010)

async function main() {
  loadEnv();
  const port = 5160;
  const superUser = 'postgres:postgres';
  const admin = new Pool({ connectionString: `postgres://${superUser}@127.0.0.1:${port}/postgres`, max: 1 });

  const dbName = 'church_connect_upgrade_drill';
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  const ownerUrl = `postgres://${superUser}@127.0.0.1:${port}/${dbName}`;
  const appUrl = `postgres://church_app:Drill-Upgrade-2026x@127.0.0.1:${port}/${dbName}`;

  // 1. Previous release's migration folder, straight from git history.
  const prevDir = fs.mkdtempSync(path.join('/tmp', 'cc-prev-release-'));
  const tarPath = path.join(prevDir, 'prev.tar');
  const tarball = execFileSync('git', ['archive', PREV_RELEASE, 'packages/database/drizzle'], {
    cwd: REPO_ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
  fs.writeFileSync(tarPath, tarball);
  execFileSync('tar', ['-xf', tarPath, '-C', prevDir]);

  try {
    // 2a. Apply the OLD migrations as the previous release did (the role
    // must exist first — the same C1 bootstrap).
    const oldPool = new Pool({ connectionString: ownerUrl, max: 1 });
    const { ensureRuntimeRole } = await import('../scripts/migrate');
    await ensureRuntimeRole(oldPool, appUrl);
    const oldDb = drizzle(oldPool);
    await migrate(oldDb, { migrationsFolder: path.join(prevDir, 'packages/database/drizzle') });
    await oldPool.end();

    // What an upgraded database must NOT look like (guards the fix): the
    // 0009 columns do not exist at the previous release.
    const before = new Pool({ connectionString: ownerUrl, max: 1 });
    const preCheck = await beforePoolHasColumn(before);
    if (preCheck) throw new Error('scratch DB unexpectedly already has failed_login_count');
    await before.end();

    // 2b. Run the CURRENT migrate entrypoint (role bootstrap + 0009/0010 +
    // policies 0001-0014) against the existing database.
    await applyMigrations(ownerUrl, appUrl);

    // 3. The upgrade applied the new schema: 0009 columns + 0010 no-op +
    // 0013 trigger + 0014 lookup functions.
    const after = new Pool({ connectionString: ownerUrl, max: 1 });
    const cols = await after.query(`
      SELECT column_name FROM information_schema.columns
       WHERE table_name = 'users'
         AND column_name IN ('failed_login_count', 'locked_until', 'password_changed_at', 'totp_last_step', 'email_verified_at')
    `);
    const got = cols.rows.map((r) => r.column_name).sort();
    const want = ['email_verified_at', 'failed_login_count', 'locked_until', 'password_changed_at', 'totp_last_step'];
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      throw new Error(`upgrade did NOT apply migration 0009 — columns: ${got.join(', ') || '(none)'}`);
    }
    const hasSessionCol = await after.query(`
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'sessions' AND column_name = 'prev_refresh_token_hash'
    `);
    if (hasSessionCol.rowCount === 0) throw new Error('sessions.prev_refresh_token_hash missing (0009 skipped)');
    const triggers = await after.query(`
      SELECT tgname FROM pg_trigger WHERE tgname IN ('journal_entries_no_update', 'journal_lines_no_update')
    `);
    if ((triggers.rowCount ?? 0) < 2) throw new Error('ledger immutability triggers missing (0013 skipped)');
    const fn = await after.query(`SELECT 1 FROM pg_proc WHERE proname = 'lookup_invitation_by_token'`);
    if ((fn.rowCount ?? 0) === 0) throw new Error('invitation lookup function missing (0014 skipped)');
    // Re-audit of the former audits: migration 0012 (per-tenant M-Pesa
    // credentials, gap-safe numbering counters, offboarding retention).
    const c3cols = await after.query(`
      SELECT column_name FROM information_schema.columns
       WHERE table_name = 'tenants' AND column_name IN ('offboarded_at', 'purge_not_before')
    `);
    if ((c3cols.rowCount ?? 0) < 2) throw new Error('tenants offboarding columns missing (0012 skipped)');
    const c6table = await after.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'tenant_mpesa_settings'`);
    if ((c6table.rowCount ?? 0) === 0) throw new Error('tenant_mpesa_settings missing (0012 skipped)');
    const counters = await after.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'tenant_membership_counters'`);
    if ((counters.rowCount ?? 0) === 0) throw new Error('tenant_membership_counters missing (0012 skipped)');
    const mpesaRls = await after.query(`
      SELECT 1 FROM pg_tables WHERE tablename = 'tenant_mpesa_settings' AND rowsecurity
    `);
    if ((mpesaRls.rowCount ?? 0) === 0) throw new Error('tenant_mpesa_settings RLS missing (policy 0018 skipped)');
    await after.end();

    console.log('✓ N2: upgrading a previous-release database applies 0009/0010/0012 and policies 0013/0014/0018');
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`).catch(() => undefined);
    await admin.end();
    fs.rmSync(prevDir, { recursive: true, force: true });
  }
  process.exit(0);
}

async function beforePoolHasColumn(pool: Pool): Promise<boolean> {
  const r = await pool.query(`
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'failed_login_count'
  `);
  return (r.rowCount ?? 0) > 0;
}

main().catch((err) => {
  console.error('UPGRADE DRILL FAILED:', err.message);
  process.exit(1);
});
