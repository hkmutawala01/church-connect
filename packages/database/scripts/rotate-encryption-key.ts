/**
 * Re-wrap every legacy v1 confidential payload with ENCRYPTION_KEY_V2.
 *
 * Deploy the API with ENCRYPTION_KEY_V2 first so new writes use v2, then run
 * this script with the current ENCRYPTION_KEY (old key) and the new V2 key.
 * It only updates rows that still have legacy ciphertext; v2 rows are safe to
 * skip and repeated runs are idempotent.
 */
import { Pool } from 'pg';
import { decryptContent, encryptContent } from '@church-connect/auth';
import { loadEnv } from './env';

const BATCH_SIZE = 250;
const ENCRYPTED_COLUMNS = [
  { table: 'users', column: 'mfa_secret' },
  { table: 'pastoral_case_notes', column: 'encrypted_content' },
  { table: 'safeguarding_incidents', column: 'encrypted_description' },
  { table: 'tenant_mpesa_settings', column: 'consumer_key_encrypted' },
  { table: 'tenant_mpesa_settings', column: 'consumer_secret_encrypted' },
  { table: 'tenant_mpesa_settings', column: 'passkey_encrypted' },
  { table: 'tenant_mpesa_settings', column: 'initiator_name_encrypted' },
  { table: 'tenant_mpesa_settings', column: 'security_credential_encrypted' },
] as const;

async function main() {
  loadEnv({ developmentDefaults: false });
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  const oldKey = process.env.ENCRYPTION_KEY;
  const newKey = process.env.ENCRYPTION_KEY_V2;
  if (!ownerUrl) throw new Error('DATABASE_OWNER_URL is required.');
  if (!oldKey) throw new Error('ENCRYPTION_KEY must contain the current key used by legacy payloads.');
  if (!newKey) throw new Error('ENCRYPTION_KEY_V2 must contain the new key.');
  if (oldKey === newKey) throw new Error('ENCRYPTION_KEY_V2 must be a distinct key value.');

  const pool = new Pool({ connectionString: ownerUrl, max: 1 });
  let totalMigrated = 0;
  let totalRemaining = 0;
  try {
    const role = await pool.query<{ bypass: boolean }>(
      'SELECT (rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname = current_user',
    );
    if (!role.rows[0]?.bypass) {
      throw new Error('DATABASE_OWNER_URL must use a role with BYPASSRLS to rotate every tenant row.');
    }

    for (const { table, column } of ENCRYPTED_COLUMNS) {
      let migrated = 0;
      while (true) {
        const rows = await pool.query<{ id: string; payload: string }>(
          `SELECT id, ${column} AS payload FROM ${table}
            WHERE ${column} IS NOT NULL AND ${column} NOT LIKE 'v2:%'
            ORDER BY id LIMIT $1`,
          [BATCH_SIZE],
        );
        if (rows.rows.length === 0) break;

        await pool.query('BEGIN');
        try {
          let batchMigrated = 0;
          for (const row of rows.rows) {
            const plaintext = decryptContent(row.payload, oldKey);
            const rotated = encryptContent(plaintext, oldKey);
            const result = await pool.query(
              `UPDATE ${table} SET ${column} = $1 WHERE id = $2 AND ${column} = $3`,
              [rotated, row.id, row.payload],
            );
            batchMigrated += result.rowCount ?? 0;
          }
          await pool.query('COMMIT');
          migrated += batchMigrated;
          if (batchMigrated === 0) break;
        } catch (error) {
          await pool.query('ROLLBACK');
          throw error;
        }
      }
      totalMigrated += migrated;
      console.log(`[key-rotation] ${table}.${column}: re-wrapped ${migrated} row(s)`);
    }

    for (const { table, column } of ENCRYPTED_COLUMNS) {
      const result = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM ${table}
          WHERE ${column} IS NOT NULL AND ${column} NOT LIKE 'v2:%'`,
      );
      totalRemaining += Number(result.rows[0]?.count ?? 0);
    }
    console.log(`[key-rotation] migrated ${totalMigrated} row(s); legacy payloads remaining: ${totalRemaining}`);
    if (totalRemaining > 0) {
      throw new Error('Legacy payloads remain. Keep ENCRYPTION_KEY and rerun after resolving the concurrent writes.');
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[key-rotation] failed:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
