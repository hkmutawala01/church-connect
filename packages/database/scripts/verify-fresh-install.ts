/**
 * Audit round 3, C1+C2 verification: `pnpm db:migrate` must succeed against
 * a COMPLETELY FRESH PostgreSQL cluster with an empty database (the
 * auditor's fresh-install failure: migrations 0005/0006 grant to church_app
 * before the role existed), and the church_app password must come from the
 * deployment's DATABASE_URL secret, not a hardcoded default.
 *
 * 1. initdb + start a throwaway embedded cluster on port 5166 (no roles
 *    other than the bootstrap superuser — church_app never existed).
 * 2. Run applyMigrations against the empty database → must succeed (C1).
 * 3. Assert church_app was created, authenticates with the DATABASE_URL
 *    secret, RLS is forced on core tables.
 * 4. Re-run the bootstrap with a different secret → password rotates (C2).
 * 5. Stop the cluster and remove its data.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { applyMigrations, ensureRuntimeRole } from '../scripts/migrate';
import { loadEnv, REPO_ROOT } from '../scripts/env';

const execFileAsync = promisify(execFile);

const PORT = 5166;
const DATA_DIR = path.join(REPO_ROOT, '.data', 'pg-fresh');
const LOG_FILE = path.join(REPO_ROOT, '.data', 'pg-fresh.log');

function resolveBinDir(): string {
  const entry = require.resolve('@embedded-postgres/linux-x64');
  const pkgRoot = path.dirname(path.dirname(entry));
  const binDir = path.join(pkgRoot, 'native', 'bin');
  if (!fs.existsSync(path.join(binDir, 'postgres'))) throw new Error('embedded postgres binaries missing');
  // Hydrate the package's symlink map if the installer skipped it.
  const mapPath = path.join(pkgRoot, 'native', 'pg-symlinks.json');
  if (fs.existsSync(mapPath)) {
    for (const { source, target } of JSON.parse(fs.readFileSync(mapPath, 'utf8')) as {
      source: string;
      target: string;
    }[]) {
      const absTarget = path.join(pkgRoot, target);
      if (fs.existsSync(absTarget)) continue;
      const dir = path.dirname(absTarget);
      try {
        fs.symlinkSync(path.relative(dir, path.join(pkgRoot, source)), absTarget);
      } catch {
        /* already exists */
      }
    }
  }
  return binDir;
}

const run = (bin: string, args: string[]) => execFileAsync(path.join(resolveBinDir(), bin), args, { cwd: REPO_ROOT });

/** Pools must not crash the process on async client errors during teardown. */
function quietPool(url: string): Pool {
  const pool = new Pool({ connectionString: url, max: 1 });
  pool.on('error', (err) => console.log(`(pool background error ignored: ${err.message})`));
  return pool;
}

async function main() {
  loadEnv();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(REPO_ROOT, '.data'), { recursive: true });

  console.log('Initialising throwaway cluster (fresh install simulation)…');
  // SCRAM host auth so password rotation is genuinely enforced by the
  // server (trust auth would accept any password and mask the check).
  const pwFile = path.join(REPO_ROOT, '.data', 'pg-fresh-pw');
  fs.writeFileSync(pwFile, 'postgres');
  try {
    await run('initdb', ['-D', DATA_DIR, '-U', 'postgres', '--auth-host=scram-sha-256', '--auth-local=trust', '--pwfile', pwFile, '-E', 'UTF8']);
  } finally {
    fs.rmSync(pwFile, { force: true });
  }
  await run('pg_ctl', ['-D', DATA_DIR, '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`, '-l', LOG_FILE, '-w', 'start']);
  try {
    const admin = quietPool(`postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`);
    await admin.query('CREATE DATABASE church_connect');

    const ownerUrl = `postgres://postgres:postgres@127.0.0.1:${PORT}/church_connect`;
    const strongPassword = 'Fr3sh-R0tate#2026';
    const appUrl = `postgres://church_app:${encodeURIComponent(strongPassword)}@127.0.0.1:${PORT}/church_connect`;

    // C1: the whole migration pass on an empty database / fresh cluster.
    await applyMigrations(ownerUrl, appUrl);
    console.log('✓ C1: pnpm db:migrate succeeds against a completely fresh, empty database');

    // C2: role created by the bootstrap, login works with the URL secret.
    const app = quietPool(appUrl);
    const rls = await app.query(
      "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('members','audit_logs','journal_entries') ORDER BY relname",
    );
    if (rls.rows.length < 3) throw new Error('core tables missing after migration');
    for (const row of rls.rows) {
      if (!row.relrowsecurity || !row.relforcerowsecurity) throw new Error(`${row.relname} lost RLS`);
    }
    await app.end();
    console.log('✓ C2: church_app authenticates with the DATABASE_URL secret; RLS forced on core tables');

    // C2 rotation: a changed deployment secret rotates the role password.
    const secondPassword = 'S3cond-R0tation#2026';
    await ensureRuntimeRole(admin, `postgres://church_app:${encodeURIComponent(secondPassword)}@127.0.0.1:${PORT}/church_connect`);
    const rotated = quietPool(`postgres://church_app:${encodeURIComponent(secondPassword)}@127.0.0.1:${PORT}/church_connect`);
    await rotated.query('SELECT 1');
    await rotated.end();
    const old = quietPool(appUrl);
    try {
      await old.query('SELECT 1');
      await old.end();
      throw new Error('old password still accepted after rotation');
    } catch (err) {
      await old.end().catch(() => undefined);
      if ((err as Error).message.includes('still accepted')) throw err;
    }
    console.log('✓ C2: re-running migrate rotates church_app to the new secret; the old password is rejected');
    await admin.end();
  } finally {
    await run('pg_ctl', ['-D', DATA_DIR, '-m', 'immediate', 'stop']).catch(() => undefined);
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
  console.log('ALL FRESH-INSTALL CHECKS PASSED');
  process.exit(0);
}

main().catch((err) => {
  console.error('FRESH-INSTALL CHECK FAILED:', err.message);
  process.exit(1);
});
