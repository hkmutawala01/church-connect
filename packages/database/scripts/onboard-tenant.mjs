#!/usr/bin/env node
/**
 * Onboard a new church tenant — the same steps the platform's onboarding
 * wizard performs (registry entry, role templates cloned from the template
 * tenant, owner account + membership, first branch).
 *
 * Usage:
 *   node onboard-tenant.mjs <name> <slug> <owner-email> <owner-first> <owner-last>
 * Prints the new tenant id on stdout.
 */
import { Pool } from 'pg';
import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

async function hashPassword(password) {
  // Must match @church-connect/auth exactly: scrypt$N$r$p$saltB64$hashB64
  const N = 16384, r = 8, p = 1, KEY_LEN = 64, SALT_LEN = 32;
  const salt = randomBytes(SALT_LEN);
  const key = await scryptAsync(password, salt, KEY_LEN, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

const DB_OWNER_URL =
  process.env.DATABASE_OWNER_URL ?? 'postgres://postgres:postgres@127.0.0.1:5160/church_connect';
const TEMPLATE_SLUG = process.env.TEMPLATE_TENANT_SLUG ?? 'hkm-ministries';
// Audit round 3, H7: NO default password. Without OWNER_PASSWORD a strong
// one-time password is generated, printed ONCE and must be changed at first
// sign-in — a new church owner never starts on a password everyone knows.
const PASSWORD =
  process.env.OWNER_PASSWORD ??
  `Cc-${randomBytes(9).toString('base64url')}!${Date.now().toString(36)}`;
const PASSWORD_WAS_GENERATED = !process.env.OWNER_PASSWORD;

async function main() {
  const [name, slug, ownerEmail, ownerFirst, ownerLast] = process.argv.slice(2);
  if (!name || !slug || !ownerEmail || !ownerFirst || !ownerLast) {
    console.error('Usage: onboard-tenant.mjs <name> <slug> <ownerEmail> <ownerFirst> <ownerLast>');
    process.exit(1);
  }

  const pool = new Pool({ connectionString: DB_OWNER_URL, max: 1 });
  try {
    // Audit round 4, C4: onboarding must NEVER silently delete an existing
    // church or user. Re-running for the same slug/email is an explicit,
    // logged decision (ONBOARD_OVERWRITE=<slug>), not a default.
    const existingTenant = await pool.query('SELECT id, name FROM tenants WHERE slug = $1', [slug]);
    const existingUser = await pool.query('SELECT id, email FROM users WHERE email = $1', [ownerEmail]);
    if (existingTenant.rowCount > 0 || existingUser.rowCount > 0) {
      if (process.env.ONBOARD_OVERWRITE !== slug) {
        console.error(
          existingTenant.rowCount > 0
            ? `A church with slug "${slug}" already exists (id ${existingTenant.rows[0].id}).`
            : `A user with email "${ownerEmail}" already exists (id ${existingUser.rows[0].id}).`,
        );
        console.error('Refusing to delete existing data. Re-run with ONBOARD_OVERWRITE=<slug> to replace it deliberately.');
        process.exit(1);
      }
      console.warn(`[onboard] ONBOARD_OVERWRITE set — replacing existing slug "${slug}" data.`);
      await pool.query('DELETE FROM tenants WHERE slug = $1', [slug]);
      await pool.query('DELETE FROM users WHERE email = $1', [ownerEmail]);
    }

    // 1. Registry entry (pending until the platform console approves it).
    const tenant = await pool.query(
      `INSERT INTO tenants (name, slug, status, timezone, currency, country)
       VALUES ($1, $2, 'pending', 'Africa/Nairobi', 'KES', 'Kenya') RETURNING id`,
      [name, slug],
    );
    const tenantId = tenant.rows[0].id;

    // 2. Role templates cloned from the template tenant.
    const template = await pool.query('SELECT id FROM tenants WHERE slug = $1', [TEMPLATE_SLUG]);
    if (template.rowCount === 0) throw new Error(`Template tenant ${TEMPLATE_SLUG} not found.`);
    const templateTenantId = template.rows[0].id;

    const roles = await pool.query(
      'SELECT id, key, name, description FROM roles WHERE tenant_id = $1 AND is_system = true',
      [templateTenantId],
    );
    for (const role of roles.rows) {
      const created = await pool.query(
        'INSERT INTO roles (tenant_id, key, name, description, is_system) VALUES ($1, $2, $3, $4, true) RETURNING id',
        [tenantId, role.key, role.name, role.description],
      );
      const perms = await pool.query(
        'SELECT rp.permission_id FROM role_permissions rp WHERE rp.role_id = $1',
        [role.id],
      );
      for (const perm of perms.rows) {
        await pool.query(
          'INSERT INTO role_permissions (role_id, permission_id, tenant_id) VALUES ($1, $2, $3)',
          [created.rows[0].id, perm.permission_id, tenantId],
        );
      }
    }

    // 3. Owner account + membership.
    const passwordHash = await hashPassword(PASSWORD);
    const user = await pool.query(
      `INSERT INTO users (email, password_hash, status, is_platform_user, is_demo, email_verified_at)
       VALUES ($1, $2, 'active', false, true, now()) RETURNING id`,
      [ownerEmail, passwordHash],
    );
    await pool.query('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, $2, $3)', [
      user.rows[0].id,
      ownerFirst,
      ownerLast,
    ]);
    const ownerRole = await pool.query(
      'SELECT id FROM roles WHERE tenant_id = $1 AND key = $2',
      [tenantId, 'church_owner'],
    );
    await pool.query(
      'INSERT INTO tenant_memberships (user_id, tenant_id, status, is_owner) VALUES ($1, $2, $3, true)',
      [user.rows[0].id, tenantId, 'active'],
    );
    await pool.query(
      'INSERT INTO user_roles (user_id, role_id, tenant_id) VALUES ($1, $2, $3)',
      [user.rows[0].id, ownerRole.rows[0].id, tenantId],
    );

    // 4. First branch placeholder (configurable by the church afterwards).
    await pool.query(
      'INSERT INTO branches (tenant_id, name, code, location, is_main) VALUES ($1, $2, $3, $4, true)',
      [tenantId, 'Main Campus', slug.slice(0, 3).toUpperCase(), 'Configure me'],
    );

    console.log(tenantId);
    if (PASSWORD_WAS_GENERATED) {
      console.error('');
      console.error('──────────────────────────────────────────────────────────────');
      console.error(' ONE-TIME OWNER PASSWORD (not stored — copy it NOW):');
      console.error(`   ${PASSWORD}`);
      console.error(' The owner must change it at first sign-in.');
      console.error('──────────────────────────────────────────────────────────────');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Onboarding failed:', err.message);
  process.exit(1);
});
