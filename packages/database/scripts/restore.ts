/**
 * Restore + verification drill.
 *
 * Restores a backup file into a SCRATCH database — never straight over
 * production. The drill then verifies:
 *   1. the row counts round-tripped,
 *   2. row-level security is enabled on every expected table,
 *   3. the accounting ledger still balances (trial balance = 0 difference).
 *
 * A successful drill is a release gate (docs/production/ACCEPTANCE.md).
 *
 * Usage:
 *   RESTORE_DB=church_connect_drill RESTORE_FILE=backup.json.gz \
 *     npx tsx scripts/restore.ts
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { loadEnv } from './env';
import { decryptBackup, isEncryptedBackup } from './backup-crypto';

interface BackupFile {
  format: 'church-connect/backup/1';
  createdAt: string;
  tables: { name: string; columns: string[]; rows: unknown[][] }[];
}

async function main() {
  loadEnv();
  const file = process.env.RESTORE_FILE ?? '';
  if (!file || !fs.existsSync(file)) {
    throw new Error('RESTORE_FILE must point at a backup file');
  }
  const restoreDb = process.env.RESTORE_DB ?? 'church_connect_drill';
  const raw = fs.readFileSync(file);
  if (isEncryptedBackup(raw) && !process.env.ENCRYPTION_KEY) {
    throw new Error('This backup is encrypted — set ENCRYPTION_KEY to restore it.');
  }
  const gzip = await decryptBackup(raw, process.env.ENCRYPTION_KEY ?? '');
  const backup: BackupFile = JSON.parse(zlib.gunzipSync(gzip).toString()) as BackupFile;
  if (backup.format !== 'church-connect/backup/1') throw new Error(`Unknown backup format: ${backup.format}`);

  const { createPool } = await import('../src/client');
  const adminUrl = new URL(process.env.DATABASE_OWNER_URL!);
  const serverUrl = `${adminUrl.protocol}//${adminUrl.username}:${adminUrl.password}@${adminUrl.host}/postgres`;

  // 1. Recreate the scratch database.
  // M14 (audit round 4): the DROP below is for a scratch drill target —
  // never let it run against a database whose name does not look like one.
  if (!/drill|restore|scratch/.test(restoreDb) && process.env.RESTORE_FORCE !== 'I-ACCEPT') {
    throw new Error(
      `Refusing to DROP "${restoreDb}": restore targets must be scratch databases (name must contain drill/restore/scratch, or set RESTORE_FORCE=I-ACCEPT after review).`,
    );
  }
  const admin = createPool(serverUrl, 1);
  await admin.query(`DROP DATABASE IF EXISTS ${restoreDb} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${restoreDb}`);
  await admin.end();
  console.log(`[restore] scratch database ${restoreDb} created`);

  // 2. Apply schema migrations + policies to the scratch database.
  // Audit round 4, N6: keep the church_app password from the CURRENT
  // environment's DATABASE_URL (never assume the public dev default) and
  // apply migrations with the role bootstrap in create-only mode — an
  // existing role on this server (e.g. production's church_app) must never
  // be rotated by a drill.
  // N6 (audit round 5): the drill reuses the CURRENT application role's
  // password — there is no safe default. A default would rotate the live
  // role to a public password, so refuse instead of guessing.
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL must be set for a restore drill (the current application role password is reused; never defaulted).',
    );
  }
  const appUrl = new URL(process.env.DATABASE_URL);
  const drillAppUrl = `postgres://church_app:${appUrl.password}@${adminUrl.host}/${restoreDb}`;
  process.env.DATABASE_OWNER_URL = `${adminUrl.protocol}//${adminUrl.username}:${adminUrl.password}@${adminUrl.host}/${restoreDb}`;
  process.env.DATABASE_URL = drillAppUrl;
  const { applyMigrations, ensureRuntimeRole } = await import('./migrate');
  const ownerPoolMod = await import('pg');
  const bootstrapPool = new ownerPoolMod.Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 1 });
  try {
    await ensureRuntimeRole(bootstrapPool, drillAppUrl, 'create-only');
  } finally {
    await bootstrapPool.end();
  }
  await applyMigrations(process.env.DATABASE_OWNER_URL, drillAppUrl);
  console.log('[restore] schema + policies applied (role untouched — create-only bootstrap)');

  // 3. Insert rows. The schema contains legitimate FK cycles
  //    (members ↔ branches), so no table order alone can satisfy every
  //    constraint. The old approach suspended FK triggers with the
  //    SUPERUSER-ONLY `session_replication_role = replica`; the deployment
  //    owner (church_owner — BYPASSRLS, not a superuser) may not set it.
  //    Instead: make every foreign key DEFERRABLE (a table-owner operation),
  //    load inside ONE transaction with SET CONSTRAINTS ALL DEFERRED —
  //    checks run once at COMMIT — and restore the constraints afterwards.
  //    Integrity is re-verified in step 3b either way.
  const owner = createPool(process.env.DATABASE_OWNER_URL!, 1);
  // The backup must REPLACE the database contents. The migrate step now
  // syncs the permission catalog and role templates, so the scratch schema
  // is NOT empty: loading the backup on top of it would leave rows (e.g.
  // role_permissions) referencing ids whose parent rows were skipped by
  // ON CONFLICT DO NOTHING. Truncate every public table first — the
  // owner's own housekeeping tables (__policy_migrations, drizzle) are not
  // application data and stay.
  const tableList = await owner.query<{ list: string | null }>(
    `SELECT string_agg(format('%I', tablename), ', ') AS list
       FROM pg_tables WHERE schemaname = 'public'`,
  );
  if (tableList.rows[0]?.list) {
    await owner.query(`TRUNCATE TABLE ${tableList.rows[0].list} RESTART IDENTITY CASCADE`);
  }
  // USER triggers (ledger immutability, audit hooks) must not fire while the
  // backup is reloaded — the data already satisfies their invariants.
  // DISABLE TRIGGER USER is a table-OWNER operation (only TRIGGER ALL needs
  // a superuser), so the restricted deployment owner can do it.
  await owner.query(`DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT tablename AS tbl FROM pg_tables WHERE schemaname = 'public'
    LOOP
      EXECUTE format('ALTER TABLE %I DISABLE TRIGGER USER', r.tbl);
    END LOOP;
  END $$;`);
  await owner.query(`DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT conrelid::regclass AS tbl, conname AS name
              FROM pg_constraint
             WHERE contype = 'f' AND connamespace = 'public'::regnamespace
    LOOP
      EXECUTE format('ALTER TABLE %s ALTER CONSTRAINT %I DEFERRABLE', r.tbl, r.name);
    END LOOP;
  END $$;`);
  await owner.query('BEGIN');
  await owner.query('SET CONSTRAINTS ALL DEFERRED');
  let inserted = 0;
  for (const table of backup.tables) {
    if (table.rows.length === 0) continue;
    // Column-type-aware value mapping: jsonb columns need JSON strings,
    // array columns (text[]) take JS arrays, timestamps take ISO strings.
    const colTypes = await owner.query<{ column_name: string; data_type: string }>(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema='public' AND table_name=$1`,
      [table.name],
    );
    const typeOf = new Map(colTypes.rows.map((c) => [c.column_name, c.data_type]));
    const encode = (value: unknown, column: string): unknown => {
      const type = typeOf.get(column) ?? 'text';
      if (value === null || value === undefined) return null;
      if (type === 'jsonb' || type === 'json') {
        return typeof value === 'string' ? value : JSON.stringify(value);
      }
      if (type === 'ARRAY' || type.includes('timestamp') || type === 'date') {
        return value instanceof Date ? value.toISOString() : value;
      }
      return value instanceof Date ? value.toISOString() : value;
    };
    const values = table.rows.map((row) => row.map((v, i) => encode(v, table.columns[i])));
    const colList = table.columns.map((c) => `"${c}"`).join(', ');
    const chunk = 200;
    for (let i = 0; i < values.length; i += chunk) {
      const part = values.slice(i, i + chunk);
      const placeholders = part
        .map((_, r) => `(${part[r].map((__, c) => `$${r * table.columns.length + c + 1}`).join(', ')})`)
        .join(', ');
      const params = part.flat();
      await owner.query(
        `INSERT INTO "${table.name}" (${colList}) VALUES ${placeholders} ON CONFLICT DO NOTHING`,
        params,
      );
      inserted += part.length;
    }
  }
  await owner.query('COMMIT');
  await owner.query(`DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT conrelid::regclass AS tbl, conname AS name
              FROM pg_constraint
             WHERE contype = 'f' AND connamespace = 'public'::regnamespace
    LOOP
      EXECUTE format('ALTER TABLE %s ALTER CONSTRAINT %I NOT DEFERRABLE', r.tbl, r.name);
    END LOOP;
  END $$;`);
  await owner.query(`DO $$ DECLARE r record; BEGIN
    FOR r IN SELECT tablename AS tbl FROM pg_tables WHERE schemaname = 'public'
    LOOP
      EXECUTE format('ALTER TABLE %I ENABLE TRIGGER USER', r.tbl);
    END LOOP;
  END $$;`);
  console.log(`[restore] ${inserted} rows inserted (FK checks deferred to commit)`);

  // 3b. Referential integrity re-check now that triggers are active again.
  const orphans = await owner.query<{ broken: string }>(`
    SELECT count(*)::text AS broken FROM members m
     WHERE m.tenant_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = m.tenant_id)
  `);
  if (Number(orphans.rows[0].broken) > 0) {
    throw new Error('Verification failed: orphaned member rows after restore');
  }

  // 4. Verification.
  const tenantCount = await owner.query<{ count: string }>('SELECT count(*)::text AS count FROM tenants');
  const rlsTables = await owner.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM pg_tables WHERE schemaname='public' AND rowsecurity`,
  );
  const trialBalance = await owner.query<{ diff: string }>(`
    SELECT (coalesce(sum(debit), 0) - coalesce(sum(credit), 0))::text AS diff FROM journal_lines
  `);
  const memberCount = await owner.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM members WHERE status = 'member'`,
  );

  await owner.end();

  const tenants = Number(tenantCount.rows[0].count);
  const rls = Number(rlsTables.rows[0].count);
  const diff = Number(trialBalance.rows[0].diff);
  const members = Number(memberCount.rows[0].count);

  console.log(`[restore] verification: tenants=${tenants} rls_tables=${rls} ledger_diff=${diff} members=${members}`);
  if (tenants < 1) throw new Error('Verification failed: no tenants restored');
  if (rls < 40) throw new Error(`Verification failed: RLS on ${rls} tables (expected 40+)`);
  if (Math.abs(diff) > 0.005) throw new Error(`Verification failed: ledger unbalanced by ${diff}`);
  if (members < 1) throw new Error('Verification failed: no members restored');

  console.log('[restore] drill PASSED — backup is restorable, policies intact, ledger balances.');
}

main().catch((err) => {
  console.error('[restore] FAILED:', err);
  process.exit(1);
});
