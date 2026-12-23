/**
 * Start the embedded PostgreSQL 17 server for local development.
 *
 * The binaries ship as an npm dependency (`@embedded-postgres/linux-x64`,
 * PostgreSQL License) — no external services are required. The server is
 * started detached via `pg_ctl`, so it keeps running after this script
 * exits. Data is stored in `<repo>/.data/pg`.
 *
 * On platforms without bundled binaries, use any PostgreSQL 17 instance and
 * set DATABASE_URL / DATABASE_OWNER_URL instead.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { loadEnv, REPO_ROOT } from './env';

const execFileAsync = promisify(execFile);

const PORT = 5160;
const DATA_DIR = path.join(REPO_ROOT, '.data', 'pg');
const LOG_FILE = path.join(REPO_ROOT, '.data', 'pg.log');

function resolveBinDir(): string {
  try {
    // The package only exposes its entry point via "exports", so resolve that
    // and walk up to the package root (dist/index.js → <pkg>/native/bin).
    const entry = require.resolve('@embedded-postgres/linux-x64');
    const pkgRoot = path.dirname(path.dirname(entry));
    const binDir = path.join(pkgRoot, 'native', 'bin');
    if (!fs.existsSync(path.join(binDir, 'postgres'))) throw new Error('binaries missing');
    hydrateSymlinks(pkgRoot);
    return binDir;
  } catch {
    console.error(
      [
        'Embedded PostgreSQL binaries are not available for this platform.',
        'Options:',
        '  1. Run PostgreSQL yourself and set DATABASE_URL + DATABASE_OWNER_URL in .env',
        '  2. Use the compose stack: docker compose -f infrastructure/compose.yaml up -d db',
        '',
      ].join('\n'),
    );
    process.exit(1);
  }
}

/**
 * The binary package ships a symlink map (`native/pg-symlinks.json`) that its
 * postinstall normally hydrates. Some installers skip or defer lifecycle
 * scripts, so we (re)create any missing symlinks ourselves before launching
 * binaries — the equivalent of the package's own hydrate script.
 */
function hydrateSymlinks(pkgRoot: string): void {
  const mapPath = path.join(pkgRoot, 'native', 'pg-symlinks.json');
  if (!fs.existsSync(mapPath)) return;
  let symlinks: { source: string; target: string }[];
  try {
    symlinks = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  } catch {
    return;
  }
  for (const { source, target } of symlinks) {
    const absTarget = path.join(pkgRoot, target);
    if (fs.existsSync(absTarget)) continue;
    const dir = path.dirname(absTarget);
    const relSource = path.relative(dir, path.join(pkgRoot, source));
    try {
      fs.symlinkSync(relSource, absTarget);
    } catch {
      /* already exists or not permitted — binary will tell us if it matters */
    }
  }
}

function run(bin: string, args: string[]) {
  return execFileAsync(path.join(resolveBinDir(), bin), args, { cwd: REPO_ROOT });
}

async function main() {
  loadEnv();
  fs.mkdirSync(path.join(REPO_ROOT, '.data'), { recursive: true });

  // 1. Initialise the cluster on first run.
  if (!fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'))) {
    console.log('Initialising PostgreSQL cluster (first run)…');
    await run('initdb', [
      '-D', DATA_DIR,
      '-U', 'postgres',
      '--auth=trust', // local development only — see docs
      '-E', 'UTF8',
    ]);
  }

  // 2. Start the server if it is not already running.
  let running = false;
  try {
    const probe = new Client({ host: '127.0.0.1', port: PORT, user: 'postgres', database: 'postgres' });
    await probe.connect();
    await probe.end();
    running = true;
  } catch {
    running = false;
  }

  if (!running) {
    await run('pg_ctl', [
      '-D', DATA_DIR,
      '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`,
      '-l', LOG_FILE,
      '-w',
      'start',
    ]);
    console.log(`PostgreSQL started on 127.0.0.1:${PORT}`);
  } else {
    console.log('PostgreSQL is already running.');
  }

  // 3. Ensure the application database exists.
  const admin = new Client({ host: '127.0.0.1', port: PORT, user: 'postgres', database: 'postgres' });
  await admin.connect();
  const exists = await admin.query<{ datname: string }>(
    `SELECT datname FROM pg_database WHERE datname = 'church_connect'`,
  );
  if (exists.rowCount === 0) {
    await admin.query('CREATE DATABASE church_connect');
    console.log('Database "church_connect" created.');
  }
  await admin.end();

  console.log('');
  console.log('Application URL:   postgres://church_app:church_app@127.0.0.1:5160/church_connect');
  console.log('Migration URL:     postgres://postgres:postgres@127.0.0.1:5160/church_connect');
  console.log('');
  console.log('Next: pnpm db:migrate && pnpm db:seed');
}

main().catch((err) => {
  console.error('db:up failed:', err.message);
  if (fs.existsSync(LOG_FILE)) {
    console.error('(see .data/pg.log for server output)');
  }
  process.exit(1);
});
