"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncRolesAndPermissions = syncRolesAndPermissions;
const permissions_1 = require("@church-connect/permissions");
async function syncRolePermissions(pool, roleId, permissionKeys, tenantId) {
    const wanted = await pool.query('SELECT id FROM permissions WHERE key = ANY($1::text[])', [permissionKeys]);
    const wantedIds = wanted.rows.map((r) => r.id);
    // Remove only permissions that are no longer in the template AND were
    // never custom-added... (see below: we delete template keys that are
    // gone from the catalog).
    await pool.query('DELETE FROM role_permissions WHERE role_id = $1 AND permission_id <> ALL($2::uuid[])', [
        roleId,
        wantedIds,
    ]);
    for (const id of wantedIds) {
        await pool.query(`INSERT INTO role_permissions (role_id, permission_id, tenant_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [roleId, id, tenantId]);
    }
}
async function syncTemplateRole(pool, tenantId, template) {
    let roleId;
    if (tenantId) {
        const upserted = await pool.query(`INSERT INTO roles (tenant_id, key, name, description, is_system)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (tenant_id, key)
       DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING id`, [tenantId, template.key, template.name, template.description]);
        roleId = upserted.rows[0].id;
    }
    else {
        // tenant_id is NULL for platform roles; the unique index does not
        // cover NULLs, so match explicitly.
        const existing = await pool.query('SELECT id FROM roles WHERE tenant_id IS NULL AND key = $1', [template.key]);
        if (existing.rowCount === 0) {
            const created = await pool.query(`INSERT INTO roles (tenant_id, key, name, description, is_system)
         VALUES (NULL, $1, $2, $3, true) RETURNING id`, [template.key, template.name, template.description]);
            roleId = created.rows[0].id;
        }
        else {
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
async function syncRolesAndPermissions(pool) {
    // 1. Permission catalog — upsert every definition by key.
    for (const p of permissions_1.PERMISSION_DEFINITIONS) {
        await pool.query(`INSERT INTO permissions (key, resource, action, description)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key)
       DO UPDATE SET resource = EXCLUDED.resource, action = EXCLUDED.action, description = EXCLUDED.description`, [p.key, p.resource, p.action, p.description]);
    }
    // 2. Tenant system roles, for EVERY tenant (old and new alike).
    const tenants = await pool.query('SELECT id FROM tenants');
    for (const tenant of tenants.rows) {
        for (const template of permissions_1.TENANT_ROLE_TEMPLATES) {
            await syncTemplateRole(pool, tenant.id, template);
        }
    }
    // 3. Platform roles.
    for (const template of permissions_1.PLATFORM_ROLE_TEMPLATES) {
        await syncTemplateRole(pool, null, template);
    }
}
