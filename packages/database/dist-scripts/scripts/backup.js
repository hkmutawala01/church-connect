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
 * Logical backup — dumps every table to a compressed, ENCRYPTED file.
 *
 * Self-contained (uses the pg driver, not pg_dump) so the drill runs
 * anywhere the platform runs. Production may substitute pg_dump; the
 * verification contract in restore.ts stays the same.
 *
 * Audit round 3, M7: with ENCRYPTION_KEY set (always in production), the
 * gzip payload is sealed with AES-256-GCM — a stolen backup file is no
 * longer a plaintext data breach. Pass --no-encrypt to force a plaintext
 * backup in development only.
 *
 * Usage:
 *   DATABASE_OWNER_URL=… ENCRYPTION_KEY=… npx tsx scripts/backup.ts /var/backups/cc.json.gz.enc
 */
const node_fs_1 = __importDefault(require("node:fs"));
const node_zlib_1 = __importDefault(require("node:zlib"));
const env_1 = require("./env");
const backup_crypto_1 = require("./backup-crypto");
async function main() {
    (0, env_1.loadEnv)();
    const noEncrypt = process.argv.includes('--no-encrypt');
    const outPath = process.argv[2] ?? `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`;
    const encryptionKey = process.env.ENCRYPTION_KEY;
    const encrypt = !noEncrypt && Boolean(encryptionKey);
    if (noEncrypt && process.env.NODE_ENV === 'production') {
        throw new Error('Refusing to write an UNENCRYPTED backup in production (remove --no-encrypt).');
    }
    if (!encrypt) {
        console.warn('[backup] WARNING — writing an UNENCRYPTED backup (no ENCRYPTION_KEY). Never do this in production.');
    }
    const { createPool } = await Promise.resolve().then(() => __importStar(require('../src/client')));
    const pool = createPool(process.env.DATABASE_OWNER_URL, 1);
    // N2 (re-audit): with forced row-level security, an owner WITHOUT
    // BYPASSRLS silently sees only the platform-visible rows — a "successful"
    // backup of 94 of 2,620 rows. Refuse to write such a backup: the backup
    // role must be a superuser or hold BYPASSRLS (see the deployment notes —
    // church_owner is created that way).
    const me = await pool.query('SELECT (rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname = current_user');
    if (!me.rows[0]?.bypass) {
        throw new Error(`Backup role '${process.env.PGUSER ?? 'owner'}' cannot bypass row-level security — ` +
            'the backup would be silently incomplete. Use a role with BYPASSRLS (church_owner).');
    }
    // M14 (audit round 4): a single REPEATABLE READ, READ ONLY transaction
    // gives every table dump the SAME snapshot — without it, concurrent
    // writes between per-table SELECTs tear the backup (e.g. a donation row
    // whose journal entry is missing).
    await pool.query('BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    // User tables in the public schema, dependency-ordered via a simple
    // topological sort over foreign keys (restores can insert in the same order).
    const graph = await pool.query(`
    WITH fks AS (
      SELECT tc.table_name, ccu.table_name AS depends_on
        FROM information_schema.table_constraints tc
        JOIN information_schema.constraint_column_usage ccu
          ON ccu.constraint_name = tc.constraint_name
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
    )
    SELECT t.table_name, f.depends_on
      FROM information_schema.tables t
      LEFT JOIN fks f ON f.table_name = t.table_name
     WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
       AND t.table_name NOT LIKE 'pg_%' AND t.table_name NOT LIKE '__policy%'
  `);
    const tables = [...new Set(graph.rows.map((r) => r.table_name))];
    const deps = new Map();
    for (const row of graph.rows) {
        if (!deps.has(row.table_name))
            deps.set(row.table_name, new Set());
        if (row.depends_on && row.depends_on !== row.table_name)
            deps.get(row.table_name).add(row.depends_on);
    }
    const ordered = [];
    const visiting = new Set();
    const visit = (name) => {
        if (ordered.includes(name) || visiting.has(name))
            return;
        visiting.add(name);
        for (const dep of deps.get(name) ?? [])
            visit(dep);
        visiting.delete(name);
        ordered.push(name);
    };
    tables.forEach(visit);
    const backup = { format: 'church-connect/backup/1', createdAt: new Date().toISOString(), tables: [] };
    let totalRows = 0;
    for (const table of ordered) {
        const cols = await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [table]);
        const data = await pool.query(`SELECT * FROM "${table}"`);
        totalRows += data.rows.length;
        backup.tables.push({
            name: table,
            columns: cols.rows.map((c) => c.column_name),
            rows: data.rows.map((row) => cols.rows.map((c) => row[c.column_name] ?? null)),
        });
    }
    await pool.query('COMMIT');
    await pool.end();
    const gzip = node_zlib_1.default.gzipSync(JSON.stringify(backup));
    if (encrypt) {
        node_fs_1.default.writeFileSync(outPath, await (0, backup_crypto_1.encryptBackup)(gzip, encryptionKey));
        console.log(`[backup] ${backup.tables.length} tables, ${totalRows} rows → ${outPath} (AES-256-GCM encrypted)`);
    }
    else {
        node_fs_1.default.writeFileSync(outPath, gzip);
        console.log(`[backup] ${backup.tables.length} tables, ${totalRows} rows → ${outPath}`);
    }
}
main().catch((err) => {
    console.error('[backup] FAILED:', err);
    process.exit(1);
});
