"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Onboard a new church tenant — production-safe (audit round 5, R2).
 *
 *   npx tsx scripts/onboard-tenant.ts <name> <slug> <owner-email> <owner-first> <owner-last>
 *
 * Prints the new tenant id on stdout (and a ONE-TIME owner password on
 * stderr when OWNER_PASSWORD is not provided).
 *
 * Round 5, R2: roles now come from the shared role-template sync (same
 * code path as every migrate) — NOT from cloning a demo church, so
 * onboarding no longer depends on the development seed. The owner is a
 * real user (is_demo = false) hashed with the SAME argon2id parameters as
 * the API (the old script used the weaker scrypt format).
 */
const pg_1 = require("pg");
const node_crypto_1 = require("node:crypto");
const auth_1 = require("@church-connect/auth");
const role_sync_1 = require("../src/role-sync");
const env_1 = require("./env");
async function main() {
    // Load an operator-provided .env without inventing credentials. In
    // production, falling back to the public local postgres password could
    // target the wrong database or silently use a superuser connection.
    (0, env_1.loadEnv)({ developmentDefaults: false });
    const DB_OWNER_URL = process.env.DATABASE_OWNER_URL;
    if (!DB_OWNER_URL) {
        throw new Error('DATABASE_OWNER_URL is required. Set it to the restricted database owner connection string.');
    }
    // Audit round 3, H7: NO default password. Without OWNER_PASSWORD a strong
    // one-time password is generated, printed ONCE and must be changed at first
    // sign-in — a new church owner never starts on a password everyone knows.
    const PASSWORD = process.env.OWNER_PASSWORD ??
        `Cc-${(0, node_crypto_1.randomBytes)(9).toString('base64url')}!${Date.now().toString(36)}`;
    const PASSWORD_WAS_GENERATED = !process.env.OWNER_PASSWORD;
    const [name, slug, ownerEmail, ownerFirst, ownerLast] = process.argv.slice(2);
    if (!name || !slug || !ownerEmail || !ownerFirst || !ownerLast) {
        console.error('Usage: onboard-tenant.ts <name> <slug> <ownerEmail> <ownerFirst> <ownerLast>');
        process.exit(1);
    }
    const pool = new pg_1.Pool({ connectionString: DB_OWNER_URL, max: 1 });
    try {
        // Audit round 4, C4: onboarding must NEVER silently delete an existing
        // church or user. Re-running for the same slug/email is an explicit,
        // logged decision (ONBOARD_OVERWRITE=<slug>), not a default.
        const existingTenant = await pool.query('SELECT id, name FROM tenants WHERE slug = $1', [slug]);
        const existingUser = await pool.query('SELECT id, email FROM users WHERE email = $1', [ownerEmail]);
        if ((existingTenant.rowCount ?? 0) > 0 || (existingUser.rowCount ?? 0) > 0) {
            if (process.env.ONBOARD_OVERWRITE !== slug) {
                console.error((existingTenant.rowCount ?? 0) > 0
                    ? `A church with slug "${slug}" already exists (id ${existingTenant.rows[0].id}).`
                    : `A user with email "${ownerEmail}" already exists (id ${existingUser.rows[0].id}).`);
                console.error('Refusing to delete existing data. Re-run with ONBOARD_OVERWRITE=<slug> to replace it deliberately.');
                process.exit(1);
            }
            console.warn(`[onboard] ONBOARD_OVERWRITE set — replacing existing slug "${slug}" data.`);
            await pool.query('DELETE FROM tenants WHERE slug = $1', [slug]);
            await pool.query('DELETE FROM users WHERE email = $1', [ownerEmail]);
        }
        // 1. Registry entry (pending until the platform console approves it).
        const tenant = await pool.query(`INSERT INTO tenants (name, slug, status, timezone, currency, country)
       VALUES ($1, $2, 'pending', 'Africa/Nairobi', 'KES', 'Kenya') RETURNING id`, [name, slug]);
        const tenantId = tenant.rows[0].id;
        // 2. System roles from the shared role-template sync (audit round 5,
        //    R2) — no dependency on a demo/template tenant. The sync covers the
        //    new tenant (and is idempotent for every other one).
        await (0, role_sync_1.syncRolesAndPermissions)(pool);
        // 3. Owner account + membership — a REAL user, not a demo one.
        const passwordHash = await (0, auth_1.hashPassword)(PASSWORD);
        const user = await pool.query(`INSERT INTO users (email, password_hash, status, is_platform_user, is_demo, email_verified_at)
       VALUES ($1, $2, 'active', false, false, now()) RETURNING id`, [ownerEmail, passwordHash]);
        await pool.query('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, $2, $3)', [
            user.rows[0].id,
            ownerFirst,
            ownerLast,
        ]);
        const ownerRole = await pool.query('SELECT id FROM roles WHERE tenant_id = $1 AND key = $2', [
            tenantId,
            'church_owner',
        ]);
        await pool.query('INSERT INTO tenant_memberships (user_id, tenant_id, status, is_owner) VALUES ($1, $2, $3, true)', [user.rows[0].id, tenantId, 'active']);
        await pool.query('INSERT INTO user_roles (user_id, role_id, tenant_id) VALUES ($1, $2, $3)', [
            user.rows[0].id,
            ownerRole.rows[0].id,
            tenantId,
        ]);
        // 4. First branch placeholder (configurable by the church afterwards).
        await pool.query('INSERT INTO branches (tenant_id, name, code, location, is_main) VALUES ($1, $2, $3, $4, true)', [tenantId, 'Main Campus', slug.slice(0, 3).toUpperCase(), 'Configure me']);
        console.log(tenantId);
        if (PASSWORD_WAS_GENERATED) {
            console.error('');
            console.error('──────────────────────────────────────────────────────────────');
            console.error(' ONE-TIME OWNER PASSWORD (not stored — copy it NOW):');
            console.error(`   ${PASSWORD}`);
            console.error(' The owner must change it at first sign-in.');
            console.error('──────────────────────────────────────────────────────────────');
        }
    }
    finally {
        await pool.end();
    }
}
main().catch((err) => {
    console.error('Onboarding failed:', err.message);
    process.exit(1);
});
