"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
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
const node_child_process_1 = require("node:child_process");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_util_1 = require("node:util");
const pg_1 = require("pg");
const migrate_1 = require("../scripts/migrate");
const env_1 = require("../scripts/env");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const PORT = 5166;
const DATA_DIR = node_path_1.default.join(env_1.REPO_ROOT, '.data', 'pg-fresh');
const LOG_FILE = node_path_1.default.join(env_1.REPO_ROOT, '.data', 'pg-fresh.log');
function resolveBinDir() {
    const entry = require.resolve('@embedded-postgres/linux-x64');
    const pkgRoot = node_path_1.default.dirname(node_path_1.default.dirname(entry));
    const binDir = node_path_1.default.join(pkgRoot, 'native', 'bin');
    if (!node_fs_1.default.existsSync(node_path_1.default.join(binDir, 'postgres')))
        throw new Error('embedded postgres binaries missing');
    // Hydrate the package's symlink map if the installer skipped it.
    const mapPath = node_path_1.default.join(pkgRoot, 'native', 'pg-symlinks.json');
    if (node_fs_1.default.existsSync(mapPath)) {
        for (const { source, target } of JSON.parse(node_fs_1.default.readFileSync(mapPath, 'utf8'))) {
            const absTarget = node_path_1.default.join(pkgRoot, target);
            if (node_fs_1.default.existsSync(absTarget))
                continue;
            const dir = node_path_1.default.dirname(absTarget);
            try {
                node_fs_1.default.symlinkSync(node_path_1.default.relative(dir, node_path_1.default.join(pkgRoot, source)), absTarget);
            }
            catch {
                /* already exists */
            }
        }
    }
    return binDir;
}
const run = (bin, args) => execFileAsync(node_path_1.default.join(resolveBinDir(), bin), args, { cwd: env_1.REPO_ROOT });
/** Pools must not crash the process on async client errors during teardown. */
function quietPool(url) {
    const pool = new pg_1.Pool({ connectionString: url, max: 1 });
    pool.on('error', (err) => console.log(`(pool background error ignored: ${err.message})`));
    return pool;
}
async function main() {
    (0, env_1.loadEnv)();
    node_fs_1.default.rmSync(DATA_DIR, { recursive: true, force: true });
    node_fs_1.default.mkdirSync(node_path_1.default.join(env_1.REPO_ROOT, '.data'), { recursive: true });
    console.log('Initialising throwaway cluster (fresh install simulation)…');
    // SCRAM host auth so password rotation is genuinely enforced by the
    // server (trust auth would accept any password and mask the check).
    const pwFile = node_path_1.default.join(env_1.REPO_ROOT, '.data', 'pg-fresh-pw');
    node_fs_1.default.writeFileSync(pwFile, 'postgres');
    try {
        await run('initdb', ['-D', DATA_DIR, '-U', 'postgres', '--auth-host=scram-sha-256', '--auth-local=trust', '--pwfile', pwFile, '-E', 'UTF8']);
    }
    finally {
        node_fs_1.default.rmSync(pwFile, { force: true });
    }
    await run('pg_ctl', ['-D', DATA_DIR, '-o', `-p ${PORT} -c listen_addresses=127.0.0.1`, '-l', LOG_FILE, '-w', 'start']);
    try {
        const admin = quietPool(`postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`);
        await admin.query('CREATE DATABASE church_connect');
        const ownerUrl = `postgres://postgres:postgres@127.0.0.1:${PORT}/church_connect`;
        const strongPassword = 'Fr3sh-R0tate#2026';
        const appUrl = `postgres://church_app:${encodeURIComponent(strongPassword)}@127.0.0.1:${PORT}/church_connect`;
        // C1: the whole migration pass on an empty database / fresh cluster.
        await (0, migrate_1.applyMigrations)(ownerUrl, appUrl);
        console.log('✓ C1: pnpm db:migrate succeeds against a completely fresh, empty database');
        // C2: role created by the bootstrap, login works with the URL secret.
        const app = quietPool(appUrl);
        const rls = await app.query("SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('members','audit_logs','journal_entries') ORDER BY relname");
        if (rls.rows.length < 3)
            throw new Error('core tables missing after migration');
        for (const row of rls.rows) {
            if (!row.relrowsecurity || !row.relforcerowsecurity)
                throw new Error(`${row.relname} lost RLS`);
        }
        await app.end();
        console.log('✓ C2: church_app authenticates with the DATABASE_URL secret; RLS forced on core tables');
        // C2 rotation: a changed deployment secret rotates the role password.
        const secondPassword = 'S3cond-R0tation#2026';
        await (0, migrate_1.ensureRuntimeRole)(admin, `postgres://church_app:${encodeURIComponent(secondPassword)}@127.0.0.1:${PORT}/church_connect`);
        const rotated = quietPool(`postgres://church_app:${encodeURIComponent(secondPassword)}@127.0.0.1:${PORT}/church_connect`);
        await rotated.query('SELECT 1');
        await rotated.end();
        const old = quietPool(appUrl);
        try {
            await old.query('SELECT 1');
            await old.end();
            throw new Error('old password still accepted after rotation');
        }
        catch (err) {
            await old.end().catch(() => undefined);
            if (err.message.includes('still accepted'))
                throw err;
        }
        console.log('✓ C2: re-running migrate rotates church_app to the new secret; the old password is rejected');
        await admin.end();
    }
    finally {
        await run('pg_ctl', ['-D', DATA_DIR, '-m', 'immediate', 'stop']).catch(() => undefined);
        node_fs_1.default.rmSync(DATA_DIR, { recursive: true, force: true });
    }
    console.log('ALL FRESH-INSTALL CHECKS PASSED');
    process.exit(0);
}
main().catch((err) => {
    console.error('FRESH-INSTALL CHECK FAILED:', err.message);
    process.exit(1);
});
