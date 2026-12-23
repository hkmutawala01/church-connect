/**
 * Creates a dedicated, fully migrated + seeded test database
 * (`church_connect_test`) before the isolation suite runs.
 */
import { Pool } from 'pg';

async function globalSetup() {
  // Bootstrap environment the same way the scripts do.
  const { loadEnv } = await import('../scripts/env');
  loadEnv();
  process.env.NODE_ENV = 'test';

  const ownerUrl = new URL(
    process.env.DATABASE_OWNER_URL ??
      'postgres://postgres:postgres@127.0.0.1:5160/church_connect',
  );
  const TEST_DB = 'church_connect_test';
  const adminUrl = `${ownerUrl.protocol}//${ownerUrl.username}:${ownerUrl.password}@${ownerUrl.host}/postgres`;

  const admin = new Pool({ connectionString: adminUrl, max: 1 });
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const testUrl = `${ownerUrl.protocol}//${ownerUrl.username}:${ownerUrl.password}@${ownerUrl.host}/${TEST_DB}`;
  process.env.DATABASE_URL = testUrl.replace(
    '//postgres:postgres@',
    '//church_app:church_app@',
  );
  process.env.DATABASE_OWNER_URL = testUrl;

  const { applyMigrations } = await import('../scripts/migrate');
  await applyMigrations(testUrl, process.env.DATABASE_URL!);

  const { createPool, createDb } = await import('../src/client');
  const { runSeed } = await import('../scripts/seed');
  const pool = createPool(testUrl, 1);
  try {
    const result = await runSeed(createDb(pool));
    console.log(
      `[global-setup] test database ready (tenants: ${result.hkmTenantId} / ${result.lwcTenantId})`,
    );
  } finally {
    await pool.end();
  }
}

export default globalSetup;
