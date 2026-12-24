/**
 * Audit round 5, R2 regression: an UPGRADED (or freshly migrated) production
 * database gets its permission catalog and system role templates from the
 * migrate step alone — the development seed (which truncates everything and
 * plants demo accounts) is no longer involved.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { applyMigrations } from '../scripts/migrate';
import { syncRolesAndPermissions } from '../src/role-sync';

const ADMIN_URL = 'postgres://postgres:postgres@127.0.0.1:5160/postgres';
const SCRATCH_DB = 'church_connect_rolesync_test';
const OWNER_URL = `postgres://postgres:postgres@127.0.0.1:5160/${SCRATCH_DB}`;
const APP_URL = `postgres://church_app:church_app@127.0.0.1:5160/${SCRATCH_DB}`;

let admin: Pool;
let owner: Pool;

beforeAll(async () => {
  admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  // Pool-level error listeners: a connection terminated by the scratch-DB
  // drop below must never surface as an unhandled error.
  admin.on('error', () => undefined);
  await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
  // The production first-boot path: migrations + policies + role sync, NO seed.
  await applyMigrations(OWNER_URL, APP_URL);
  owner = new Pool({ connectionString: OWNER_URL, max: 1 });
  owner.on('error', () => undefined);
});

afterAll(async () => {
  await owner?.end();
  if (admin) {
    // Give the pool a beat to close idle scratch connections, then drop.
    await new Promise((r) => setTimeout(r, 250));
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`).catch(() => undefined);
    await admin.end();
  }
});

describe('R2: permission + role-template sync on migrate', () => {
  it('creates the FULL permission catalog without the seed (incl. staff:manage)', async () => {
    const { rows } = await owner.query('SELECT key FROM permissions ORDER BY key');
    const keys = rows.map((r) => r.key);
    expect(keys.length).toBeGreaterThanOrEqual(70);
    // The round-5 gap: staff:manage existed in the code but no migrate step
    // created it, so on upgraded databases nobody could manage staff.
    expect(keys).toContain('staff:manage');
    expect(keys).toContain('staff:read');
  });

  it('gives every tenant its system roles from the templates (onboarding-safe)', async () => {
    const tenant = await owner.query(
      `INSERT INTO tenants (name, slug, status, timezone, currency, country)
       VALUES ('Rolesync Baptist', 'rolesync-baptist', 'active', 'Africa/Nairobi', 'KES', 'Kenya')
       RETURNING id`,
    );
    const tenantId = tenant.rows[0].id;

    // The same call onboard-tenant.ts makes after creating the tenant.
    await syncRolesAndPermissions(owner);

    const roles = await owner.query<{ key: string; staff_manage: boolean; staff_read: boolean }>(`
      SELECT r.key,
             EXISTS (SELECT 1 FROM role_permissions rp
                      JOIN permissions p ON p.id = rp.permission_id
                     WHERE rp.role_id = r.id AND p.key = 'staff:manage') AS staff_manage,
             EXISTS (SELECT 1 FROM role_permissions rp
                      JOIN permissions p ON p.id = rp.permission_id
                     WHERE rp.role_id = r.id AND p.key = 'staff:read') AS staff_read
        FROM roles r WHERE r.tenant_id = $1 ORDER BY r.key
    `, [tenantId]);
    const byKey = Object.fromEntries(roles.rows.map((r) => [r.key, r]));
    expect(Object.keys(byKey).length).toBeGreaterThanOrEqual(16); // every template
    expect(byKey.church_owner.staff_manage).toBe(true);
    expect(byKey.church_owner.staff_read).toBe(true);
    expect(byKey.church_administrator.staff_manage).toBe(true);
    expect(byKey.member.staff_manage).toBe(false);
  });

  it('is idempotent — re-running the sync changes nothing', async () => {
    const before = await owner.query('SELECT count(*)::int AS n FROM role_permissions');
    await syncRolesAndPermissions(owner);
    await syncRolesAndPermissions(owner);
    const after = await owner.query('SELECT count(*)::int AS n FROM role_permissions');
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });
});
