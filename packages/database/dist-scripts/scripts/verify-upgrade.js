"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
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
const node_child_process_1 = require("node:child_process");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const pg_1 = require("pg");
const node_postgres_1 = require("drizzle-orm/node-postgres");
const migrator_1 = require("drizzle-orm/node-postgres/migrator");
const migrate_1 = require("../scripts/migrate");
const env_1 = require("../scripts/env");
const PREV_RELEASE = '920ad45'; // round-2 release (the last before 0009/0010)
async function main() {
    (0, env_1.loadEnv)();
    const port = 5160;
    const superUser = 'postgres:postgres';
    const admin = new pg_1.Pool({ connectionString: `postgres://${superUser}@127.0.0.1:${port}/postgres`, max: 1 });
    const dbName = 'church_connect_upgrade_drill';
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin.query(`CREATE DATABASE ${dbName}`);
    const ownerUrl = `postgres://${superUser}@127.0.0.1:${port}/${dbName}`;
    const appUrl = `postgres://church_app:Drill-Upgrade-2026x@127.0.0.1:${port}/${dbName}`;
    // 1. Previous release's migration folder, straight from git history.
    const prevDir = node_fs_1.default.mkdtempSync(node_path_1.default.join('/tmp', 'cc-prev-release-'));
    const tarPath = node_path_1.default.join(prevDir, 'prev.tar');
    const tarball = (0, node_child_process_1.execFileSync)('git', ['archive', PREV_RELEASE, 'packages/database/drizzle'], {
        cwd: env_1.REPO_ROOT,
        maxBuffer: 64 * 1024 * 1024,
    });
    node_fs_1.default.writeFileSync(tarPath, tarball);
    (0, node_child_process_1.execFileSync)('tar', ['-xf', tarPath, '-C', prevDir]);
    try {
        // 2a. Apply the OLD migrations as the previous release did (the role
        // must exist first — the same C1 bootstrap).
        const oldPool = new pg_1.Pool({ connectionString: ownerUrl, max: 1 });
        const { ensureRuntimeRole } = await Promise.resolve().then(() => __importStar(require('../scripts/migrate')));
        await ensureRuntimeRole(oldPool, appUrl);
        const oldDb = (0, node_postgres_1.drizzle)(oldPool);
        await (0, migrator_1.migrate)(oldDb, { migrationsFolder: node_path_1.default.join(prevDir, 'packages/database/drizzle') });
        await oldPool.end();
        // What an upgraded database must NOT look like (guards the fix): the
        // 0009 columns do not exist at the previous release.
        const before = new pg_1.Pool({ connectionString: ownerUrl, max: 1 });
        const preCheck = await beforePoolHasColumn(before);
        if (preCheck)
            throw new Error('scratch DB unexpectedly already has failed_login_count');
        await before.end();
        // 2b. Run the CURRENT migrate entrypoint (role bootstrap + 0009/0010 +
        // policies 0001-0014) against the existing database.
        await (0, migrate_1.applyMigrations)(ownerUrl, appUrl);
        // 3. The upgrade applied the new schema: 0009 columns + 0010 no-op +
        // 0013 trigger + 0014 lookup functions.
        const after = new pg_1.Pool({ connectionString: ownerUrl, max: 1 });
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
        if (hasSessionCol.rowCount === 0)
            throw new Error('sessions.prev_refresh_token_hash missing (0009 skipped)');
        const triggers = await after.query(`
      SELECT tgname FROM pg_trigger WHERE tgname IN ('journal_entries_no_update', 'journal_lines_no_update')
    `);
        if ((triggers.rowCount ?? 0) < 2)
            throw new Error('ledger immutability triggers missing (0013 skipped)');
        const fn = await after.query(`SELECT 1 FROM pg_proc WHERE proname = 'lookup_invitation_by_token'`);
        if ((fn.rowCount ?? 0) === 0)
            throw new Error('invitation lookup function missing (0014 skipped)');
        // Re-audit of the former audits: migration 0012 (per-tenant M-Pesa
        // credentials, gap-safe numbering counters, offboarding retention).
        const c3cols = await after.query(`
      SELECT column_name FROM information_schema.columns
       WHERE table_name = 'tenants' AND column_name IN ('offboarded_at', 'purge_not_before')
    `);
        if ((c3cols.rowCount ?? 0) < 2)
            throw new Error('tenants offboarding columns missing (0012 skipped)');
        const c6table = await after.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'tenant_mpesa_settings'`);
        if ((c6table.rowCount ?? 0) === 0)
            throw new Error('tenant_mpesa_settings missing (0012 skipped)');
        const counters = await after.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'tenant_membership_counters'`);
        if ((counters.rowCount ?? 0) === 0)
            throw new Error('tenant_membership_counters missing (0012 skipped)');
        const mpesaRls = await after.query(`
      SELECT 1 FROM pg_tables WHERE tablename = 'tenant_mpesa_settings' AND rowsecurity
    `);
        if ((mpesaRls.rowCount ?? 0) === 0)
            throw new Error('tenant_mpesa_settings RLS missing (policy 0018 skipped)');
        await after.end();
        console.log('✓ N2: upgrading a previous-release database applies 0009/0010/0012 and policies 0013/0014/0018');
    }
    finally {
        await admin.query(`DROP DATABASE IF EXISTS ${dbName}`).catch(() => undefined);
        await admin.end();
        node_fs_1.default.rmSync(prevDir, { recursive: true, force: true });
    }
    process.exit(0);
}
async function beforePoolHasColumn(pool) {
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
