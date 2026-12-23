/**
 * Global setup for API integration tests.
 *
 * Creates a dedicated `church_connect_api_test` database (dropped and
 * recreated), applies schema + policy migrations, runs the standard seed
 * (HKM Ministries + Living Word Chapel), then exports the tenant ids for
 * the suites. Each test file boots the real NestJS AppModule against this
 * database — the restricted `church_app` role and RLS apply, exactly as in
 * production.
 */
import { createHash } from 'node:crypto';
import { Pool } from 'pg';

const TEST_DB = 'church_connect_api_test';

interface GlobalSetupContext {
  provide: (key: string, value: unknown) => void;
}

async function globalSetup({ provide }: GlobalSetupContext) {
  process.env.NODE_ENV = 'test';
  process.env.RATE_LIMIT_STORE = 'postgres';
  process.env.JWT_SECRET ??= 'api-test-secret-api-test-secret-api-test';
  process.env.ENCRYPTION_KEY ??= createHash('sha256')
    .update('church-connect-development-encryption-key')
    .digest('hex');

  const ownerUrl = process.env.DATABASE_OWNER_URL ?? 'postgres://postgres:postgres@127.0.0.1:5160/church_connect';
  const base = new URL(ownerUrl);
  const adminUrl = `${base.protocol}//${base.username}:${base.password}@${base.host}/postgres`;

  const admin = new Pool({ connectionString: adminUrl, max: 1 });
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const testUrl = `${base.protocol}//${base.username}:${base.password}@${base.host}/${TEST_DB}`;
  const appUrl =
    base.username === 'postgres'
      ? `${base.protocol}//church_app:church_app@${base.host}/${TEST_DB}`
      : testUrl;
  process.env.DATABASE_URL = appUrl;
  process.env.DATABASE_OWNER_URL = testUrl;

  // Same scripts the database package's own tests use (TS transpiled by
  // vitest through the aliases in vitest.config.ts). The app URL carries the
  // church_app password the runtime-role bootstrap synchronises (C1/C2).
  const { applyMigrations } = await import('@database-scripts/migrate');
  await applyMigrations(testUrl, appUrl);

  const { createPool, createDb } = await import('@database-src/client');
  const { runSeed } = await import('@database-scripts/seed');
  const pool = createPool(testUrl, 1);
  try {
    const result = await runSeed(createDb(pool));
    console.log(`[api-test setup] ${TEST_DB} ready (tenants: ${result.hkmTenantId} / ${result.lwcTenantId})`);
    // The ONLY reliable way to pass values from globalSetup to test workers.
    provide('api-test-context', {
      hkm: result.hkmTenantId,
      lwc: result.lwcTenantId,
      databaseUrl: appUrl,
    });
  } finally {
    await pool.end();
  }
}

export default globalSetup;
