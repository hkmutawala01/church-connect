"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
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
const node_child_process_1 = require("node:child_process");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_util_1 = require("node:util");
const pg_1 = require("pg");
const env_1 = require("./env");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const PORT = 5160;
const DATA_DIR = node_path_1.default.join(env_1.REPO_ROOT, '.data', 'pg');
const LOG_FILE = node_path_1.default.join(env_1.REPO_ROOT, '.data', 'pg.log');
function resolveBinDir() {
    try {
        // The package only exposes its entry point via "exports", so resolve that
        // and walk up to the package root (dist/index.js → <pkg>/native/bin).
        const entry = require.resolve('@embedded-postgres/linux-x64');
        const pkgRoot = node_path_1.default.dirname(node_path_1.default.dirname(entry));
        const binDir = node_path_1.default.join(pkgRoot, 'native', 'bin');
        if (!node_fs_1.default.existsSync(node_path_1.default.join(binDir, 'postgres')))
            throw new Error('binaries missing');
        hydrateSymlinks(pkgRoot);
        return binDir;
    }
    catch {
        console.error([
            'Embedded PostgreSQL binaries are not available for this platform.',
            'Options:',
            '  1. Run PostgreSQL yourself and set DATABASE_URL + DATABASE_OWNER_URL in .env',
            '  2. Use the compose stack: docker compose -f infrastructure/compose.yaml up -d db',
            '',
        ].join('\n'));
        process.exit(1);
    }
}
/**
 * The binary package ships a symlink map (`native/pg-symlinks.json`) that its
 * postinstall normally hydrates. Some installers skip or defer lifecycle
 * scripts, so we (re)create any missing symlinks ourselves before launching
 * binaries — the equivalent of the package's own hydrate script.
 */
function hydrateSymlinks(pkgRoot) {
    const mapPath = node_path_1.default.join(pkgRoot, 'native', 'pg-symlinks.json');
    if (!node_fs_1.default.existsSync(mapPath))
        return;
    let symlinks;
    try {
        symlinks = JSON.parse(node_fs_1.default.readFileSync(mapPath, 'utf8'));
    }
    catch {
        return;
    }
    for (const { source, target } of symlinks) {
        const absTarget = node_path_1.default.join(pkgRoot, target);
        if (node_fs_1.default.existsSync(absTarget))
            continue;
        const dir = node_path_1.default.dirname(absTarget);
        const relSource = node_path_1.default.relative(dir, node_path_1.default.join(pkgRoot, source));
        try {
            node_fs_1.default.symlinkSync(relSource, absTarget);
        }
        catch {
            /* already exists or not permitted — binary will tell us if it matters */
        }
    }
}
function run(bin, args) {
    return execFileAsync(node_path_1.default.join(resolveBinDir(), bin), args, { cwd: env_1.REPO_ROOT });
}
async function main() {
    (0, env_1.loadEnv)();
    node_fs_1.default.mkdirSync(node_path_1.default.join(env_1.REPO_ROOT, '.data'), { recursive: true });
    // 1. Initialise the cluster on first run.
    if (!node_fs_1.default.existsSync(node_path_1.default.join(DATA_DIR, 'PG_VERSION'))) {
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
        const probe = new pg_1.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', database: 'postgres' });
        await probe.connect();
        await probe.end();
        running = true;
    }
    catch {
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
    }
    else {
        console.log('PostgreSQL is already running.');
    }
    // 3. Ensure the application database exists.
    const admin = new pg_1.Client({ host: '127.0.0.1', port: PORT, user: 'postgres', database: 'postgres' });
    await admin.connect();
    const exists = await admin.query(`SELECT datname FROM pg_database WHERE datname = 'church_connect'`);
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
    if (node_fs_1.default.existsSync(LOG_FILE)) {
        console.error('(see .data/pg.log for server output)');
    }
    process.exit(1);
});
