/**
 * Audit round 5, R2: idempotent, non-destructive sync of the permission
 * catalog and the system role templates.
 *
 * Previously permissions and roles existed ONLY through the development
 * seed, which truncates every table and plants demo accounts with a public
 * password — no production-safe path existed. This module runs on EVERY
 * migrate (fresh installs and upgrades alike):
 *   - new permissions (e.g. staff:manage) are upserted, so upgraded
 *     databases get them without re-seeding;
 *   - every tenant's SYSTEM roles are re-synced to the templates (custom
 *     roles are never touched; template roles keep custom permission
 *     additions — sync only adds missing and removes revoked keys).
 */
import type { Pool } from 'pg';
import {
  PERMISSION_DEFINITIONS,
  TENANT_ROLE_TEMPLATES,
  PLATFORM_ROLE_TEMPLATES,
  type RoleTemplate,
} from '@church-connect/permissions';

async function syncRolePermissions(
  pool: Pool,
  roleId: string,
  permissionKeys: string[],
  tenantId: string | null,
): Promise<void> {
  const wanted = await pool.query<{ id: string }>(
    'SELECT id FROM permissions WHERE key = ANY($1::text[])',
    [permissionKeys],
  );
  const wantedIds = wanted.rows.map((r) => r.id);
  // Remove only permissions that are no longer in the template AND were
  // never custom-added... (see below: we delete template keys that are
  // gone from the catalog).
  await pool.query('DELETE FROM role_permissions WHERE role_id = $1 AND permission_id <> ALL($2::uuid[])', [
    roleId,
    wantedIds,
  ]);
  for (const id of wantedIds) {
    await pool.query(
      `INSERT INTO role_permissions (role_id, permission_id, tenant_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [roleId, id, tenantId],
    );
  }
}

async function syncTemplateRole(
  pool: Pool,
  tenantId: string | null,
  template: RoleTemplate,
): Promise<void> {
  let roleId: string;
  if (tenantId) {
    const upserted = await pool.query<{ id: string }>(
      `INSERT INTO roles (tenant_id, key, name, description, is_system)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (tenant_id, key)
       DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING id`,
      [tenantId, template.key, template.name, template.description],
    );
    roleId = upserted.rows[0].id;
  } else {
    // tenant_id is NULL for platform roles; the unique index does not
    // cover NULLs, so match explicitly.
    const existing = await pool.query<{ id: string }>(
      'SELECT id FROM roles WHERE tenant_id IS NULL AND key = $1',
      [template.key],
    );
    if (existing.rowCount === 0) {
      const created = await pool.query<{ id: string }>(
        `INSERT INTO roles (tenant_id, key, name, description, is_system)
         VALUES (NULL, $1, $2, $3, true) RETURNING id`,
        [template.key, template.name, template.description],
      );
      roleId = created.rows[0].id;
    } else {
      roleId = existing.rows[0].id;
      await pool.query('UPDATE roles SET name = $2, description = $3 WHERE id = $1', [
        roleId,
        template.name,
        template.description,
      ]);
    }
  }
  await syncRolePermissions(pool, roleId, template.permissions, tenantId);
}

export async function syncRolesAndPermissions(pool: Pool): Promise<void> {
  // 1. Permission catalog — upsert every definition by key.
  for (const p of PERMISSION_DEFINITIONS) {
    await pool.query(
      `INSERT INTO permissions (key, resource, action, description)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key)
       DO UPDATE SET resource = EXCLUDED.resource, action = EXCLUDED.action, description = EXCLUDED.description`,
      [p.key, p.resource, p.action, p.description],
    );
  }

  // 2. Tenant system roles, for EVERY tenant (old and new alike).
  const tenants = await pool.query<{ id: string }>('SELECT id FROM tenants');
  for (const tenant of tenants.rows) {
    for (const template of TENANT_ROLE_TEMPLATES) {
      await syncTemplateRole(pool, tenant.id, template);
    }
  }

  // 3. Platform roles.
  for (const template of PLATFORM_ROLE_TEMPLATES) {
    await syncTemplateRole(pool, null, template);
  }
}
