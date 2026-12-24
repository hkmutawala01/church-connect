"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Re-audit drill (N1 + N2 + N3): install, backup and restore under a
 * NON-SUPERUSER database owner — the way Compose actually configures it.
 *
 * Every previous drill connected as the postgres superuser, which masked
 * three production-only failures: the compiled migrate step could not
 * find its migration files (N1), forced row-level security blocked role
 * setup for a restricted owner (N3), and a backup silently saved only
 * the platform-visible rows (N2).
 *
 * This drill:
 *   1. creates church_owner — CREATEROLE + CREATEDB + BYPASSRLS, NOT a
 *      superuser, exactly as the deployment creates it;
 *   2. runs the COMPILED dist-scripts (the container layout) with
 *      NODE_ENV=production:
 *        - without DEMO_MODE  → must FAIL on the production validation;
 *        - with DEMO_MODE=false → migrate must succeed under the
 *          restricted owner (N1 + N3);
 *   3. seeds demo data, then BACKS UP as the restricted owner and
 *      compares per-table row counts against the superuser's view — any
 *      silent truncation fails the drill (N2);
 *   4. restores into a scratch database and passes the restore
 *      verification (tenants, RLS coverage, ledger balance, members).
 *
 * Usage: npx tsx scripts/verify-restricted-owner.ts
 */
const node_child_process_1 = require("node:child_process");
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const node_zlib_1 = __importDefault(require("node:zlib"));
const pg_1 = require("pg");
const backup_crypto_1 = require("./backup-crypto");
const PG = 'postgres://postgres:postgres@127.0.0.1:5160';
const OWNER_PASSWORD = 'restricted-owner-drill-only';
const OWNER_URL = (db) => `postgres://church_owner:${OWNER_PASSWORD}@127.0.0.1:5160/${db}`;
const INSTALL_DB = 'church_connect_restricted_drill';
const RESTORE_DB = 'church_connect_restore_drill';
const DIST = node_path_1.default.resolve(__dirname, '../dist-scripts/scripts');
function runNode(script, env, args = []) {
    const res = (0, node_child_process_1.spawnSync)('node', [node_path_1.default.join(DIST, script), ...args], {
        env: { ...process.env, ...env },
        encoding: 'utf8',
    });
    return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}
async function main() {
    const admin = new pg_1.Pool({ connectionString: `${PG}/postgres`, max: 1 });
    try {
        // ── 1. The restricted owner, as the deployment creates it ───────────
        await admin.query(`DO $$ BEGIN
         IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'church_owner') THEN
           CREATE ROLE church_owner LOGIN PASSWORD '${OWNER_PASSWORD}' CREATEROLE CREATEDB BYPASSRLS;
         ELSE
           ALTER ROLE church_owner LOGIN PASSWORD '${OWNER_PASSWORD}' CREATEROLE CREATEDB BYPASSRLS NOSUPERUSER;
         END IF;
       END $$;`);
        const role = await admin.query("SELECT rolsuper AS super FROM pg_roles WHERE rolname = 'church_owner'");
        if (role.rows[0].super) {
            throw new Error('church_owner must NOT be a superuser — otherwise this drill proves nothing.');
        }
        for (const db of [INSTALL_DB, RESTORE_DB]) {
            await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
        }
        await admin.query(`CREATE DATABASE ${INSTALL_DB} OWNER church_owner`);
        // On a FRESH production cluster church_owner creates church_app itself
        // (CREATE ROLE needs only CREATEROLE). This shared dev cluster already
        // has a global church_app created by the superuser, so grant the owner
        // administration of it — otherwise ALTER ROLE church_app (the password
        // rotation in ensureRuntimeRole) is denied.
        await admin.query('GRANT church_app TO church_owner WITH ADMIN OPTION');
        console.log('[restricted-owner] church_owner ready (non-superuser, BYPASSRLS).');
        const prodEnv = {
            NODE_ENV: 'production',
            DATABASE_URL: `postgres://church_app:drill-app-password@127.0.0.1:5160/${INSTALL_DB}`,
            DATABASE_OWNER_URL: OWNER_URL(INSTALL_DB),
            JWT_SECRET: 'restricted-owner-drill-secret-0000000000000',
            ENCRYPTION_KEY: 'restricted-owner-drill-enc-key-0000',
        };
        // ── 2a. Without DEMO_MODE the shipped step must refuse (N1) ─────────
        const noDemo = runNode('migrate.js', prodEnv); // DEMO_MODE unset
        if (noDemo.status === 0 || !/DEMO_MODE/i.test(noDemo.stderr + noDemo.stdout)) {
            throw new Error('Expected the compiled migrate to REFUSE without DEMO_MODE=false in production; ' +
                `it exited ${noDemo.status}. stderr: ${noDemo.stderr.slice(0, 300)}`);
        }
        console.log('[restricted-owner] N1 part 1: without DEMO_MODE the shipped migrate refuses, as it must.');
        // ── 2b. The full production run under the restricted owner (N1 + N3) ─
        const migrate = runNode('migrate.js', { ...prodEnv, DEMO_MODE: 'false' });
        if (migrate.status !== 0) {
            throw new Error(`Compiled migrate failed under the restricted owner (N1/N3): ${migrate.stderr.slice(0, 500)}`);
        }
        console.log('[restricted-owner] N1+N3: compiled migrate succeeded under the non-superuser owner (layout + DEMO_MODE + RLS-safe role sync).');
        // ── 3. Seed, then back up as the restricted owner (N2) ─────────────
        const seed = runNode('seed.js', {
            NODE_ENV: 'development',
            DATABASE_URL: `postgres://church_app:drill-app-password@127.0.0.1:5160/${INSTALL_DB}`,
            DATABASE_OWNER_URL: OWNER_URL(INSTALL_DB),
            ENCRYPTION_KEY: prodEnv.ENCRYPTION_KEY,
            JWT_SECRET: prodEnv.JWT_SECRET,
        });
        if (seed.status !== 0) {
            throw new Error(`Seed failed under the restricted owner: ${seed.stderr.slice(0, 400)}`);
        }
        const backupFile = node_path_1.default.join(node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'cc-backup-')), 'backup.enc');
        const backup = runNode('backup.js', {
            NODE_ENV: 'production',
            DATABASE_OWNER_URL: OWNER_URL(INSTALL_DB),
            ENCRYPTION_KEY: prodEnv.ENCRYPTION_KEY,
        }, [backupFile]);
        if (backup.status !== 0) {
            throw new Error(`Backup failed under the restricted owner: ${backup.stderr.slice(0, 400)}`);
        }
        console.log(backup.stdout.trim().split('\n').slice(-1)[0]);
        // ── N2: the backup must contain EXACTLY what a superuser sees ───────
        const raw = node_fs_1.default.readFileSync(backupFile);
        if (!(0, backup_crypto_1.isEncryptedBackup)(raw))
            throw new Error('Expected an encrypted backup in production mode.');
        const backupJson = JSON.parse(node_zlib_1.default.gunzipSync(await (0, backup_crypto_1.decryptBackup)(raw, prodEnv.ENCRYPTION_KEY)).toString());
        // Truth counts need a direct connection — PostgreSQL cannot reference
        // another database's tables from this one (the superuser's view).
        const install = new pg_1.Pool({ connectionString: `${PG}/${INSTALL_DB}`, max: 1 });
        try {
            for (const table of ['tenants', 'users', 'members', 'donations', 'pastoral_cases', 'journal_lines']) {
                const real = await install.query(`SELECT count(*)::text AS n FROM ${table}`);
                const backed = backupJson.tables.find((t) => t.name === table)?.rows.length ?? -1;
                if (Number(real.rows[0].n) !== backed) {
                    throw new Error(`N2 regression: table "${table}" has ${real.rows[0].n} rows in the database ` +
                        `but ${backed} in the backup — the backup is silently incomplete.`);
                }
            }
        }
        finally {
            await install.end();
        }
        const totalBacked = backupJson.tables.reduce((acc, t) => acc + t.rows.length, 0);
        if (totalBacked < 1000)
            throw new Error(`Backup looks truncated: only ${totalBacked} rows in total.`);
        console.log(`[restricted-owner] N2: backup carries all ${totalBacked} rows — identical to the superuser's view.`);
        // ── 4. Restore into a scratch database, under the same owner ────────
        const restore = runNode('restore.js', {
            NODE_ENV: 'production',
            RESTORE_DB: RESTORE_DB,
            RESTORE_FILE: backupFile,
            DATABASE_OWNER_URL: OWNER_URL(INSTALL_DB),
            DATABASE_URL: `postgres://church_app:drill-app-password@127.0.0.1:5160/${INSTALL_DB}`,
            ENCRYPTION_KEY: prodEnv.ENCRYPTION_KEY,
            JWT_SECRET: prodEnv.JWT_SECRET,
        });
        if (restore.status !== 0)
            throw new Error(`Restore failed: ${restore.stderr.slice(0, 500)}`);
        if (!/drill PASSED/.test(restore.stdout))
            throw new Error('Restore did not report a passed verification.');
        console.log('[restricted-owner] restore drill passed under the restricted owner (encrypted backup, ledger balanced).');
        // ── cleanup ─────────────────────────────────────────────────────────
        for (const db of [INSTALL_DB, RESTORE_DB]) {
            await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
        }
        console.log('ALL RESTRICTED-OWNER CHECKS PASSED (N1, N2, N3).');
    }
    finally {
        await admin.end();
    }
}
main().catch((err) => {
    console.error('[restricted-owner] FAILED:', err instanceof Error ? err.message : err);
    process.exit(1);
});
