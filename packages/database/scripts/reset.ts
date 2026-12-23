/** Drop & recreate the development database, then migrate and seed. */
import { Pool } from 'pg';
import { loadAppConfig } from '@church-connect/config';
import { loadEnv } from './env';
import { applyMigrations } from './migrate';

async function main() {
  loadEnv();
  const config = loadAppConfig();
  const url = new URL(config.databaseOwnerUrl);
  const dbName = url.pathname.replace(/^\//, '') || 'church_connect';

  const admin = new Pool({
    connectionString: `${url.protocol}//${url.username}:${url.password}@${url.host}/postgres`,
    max: 1,
  });
  // Terminate any lingering connections so DROP DATABASE cannot be blocked.
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [dbName],
  );
  await admin.query(`DROP DATABASE IF EXISTS ${JSON.stringify(dbName)}`);
  await admin.query(`CREATE DATABASE ${JSON.stringify(dbName)}`);
  await admin.end();
  console.log(`Database "${dbName}" recreated.`);

  await applyMigrations(config.databaseOwnerUrl, config.DATABASE_URL);
  const { runSeed } = await import('./seed');
  const { createPool, createDb } = await import('../src/client');
  const pool = createPool(config.databaseOwnerUrl, 1);
  try {
    await runSeed(createDb(pool));
    console.log('Seed complete.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Reset failed:', err.message);
  process.exit(1);
});
