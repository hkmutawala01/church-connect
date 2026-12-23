/**
 * Logical backup — dumps every table to a compressed JSON file.
 *
 * Self-contained (uses the pg driver, not pg_dump) so the drill runs
 * anywhere the platform runs. Production may substitute pg_dump; the
 * verification contract in restore.ts stays the same.
 *
 * Usage:
 *   DATABASE_OWNER_URL=… npx tsx scripts/backup.ts /var/backups/cc.json.gz
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { loadEnv } from './env';

interface BackupFile {
  format: 'church-connect/backup/1';
  createdAt: string;
  tables: { name: string; columns: string[]; rows: unknown[][] }[];
}

async function main() {
  loadEnv();
  const outPath = process.argv[2] ?? `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`;
  const { createPool } = await import('../src/client');
  const pool = createPool(process.env.DATABASE_OWNER_URL!, 2);

  // User tables in the public schema, dependency-ordered via a simple
  // topological sort over foreign keys (restores can insert in the same order).
  const graph = await pool.query<{ table_name: string; depends_on: string | null }>(`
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
  const deps = new Map<string, Set<string>>();
  for (const row of graph.rows) {
    if (!deps.has(row.table_name)) deps.set(row.table_name, new Set());
    if (row.depends_on && row.depends_on !== row.table_name) deps.get(row.table_name)!.add(row.depends_on);
  }
  const ordered: string[] = [];
  const visiting = new Set<string>();
  const visit = (name: string): void => {
    if (ordered.includes(name) || visiting.has(name)) return;
    visiting.add(name);
    for (const dep of deps.get(name) ?? []) visit(dep);
    visiting.delete(name);
    ordered.push(name);
  };
  tables.forEach(visit);

  const backup: BackupFile = { format: 'church-connect/backup/1', createdAt: new Date().toISOString(), tables: [] };
  let totalRows = 0;
  for (const table of ordered) {
    const cols = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`,
      [table],
    );
    const data = await pool.query(`SELECT * FROM "${table}"`);
    totalRows += data.rows.length;
    backup.tables.push({
      name: table,
      columns: cols.rows.map((c) => c.column_name),
      rows: data.rows.map((row: Record<string, unknown>) => cols.rows.map((c) => row[c.column_name] ?? null)),
    });
  }
  await pool.end();

  fs.writeFileSync(outPath, zlib.gzipSync(JSON.stringify(backup)));
  console.log(`[backup] ${backup.tables.length} tables, ${totalRows} rows → ${outPath}`);
}

main().catch((err) => {
  console.error('[backup] FAILED:', err);
  process.exit(1);
});
