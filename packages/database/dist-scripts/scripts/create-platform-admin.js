"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * One-time creation of the FIRST platform administrator.
 * Usage: DATABASE_OWNER_URL=... create-platform-admin.ts <email> <first> <last>
 */
const pg_1 = require("pg");
const node_crypto_1 = require("node:crypto");
const auth_1 = require("@church-connect/auth");
const role_sync_1 = require("../src/role-sync");
const env_1 = require("./env");
async function main() {
    (0, env_1.loadEnv)({ developmentDefaults: false });
    const url = process.env.DATABASE_OWNER_URL;
    const [email, first, last] = process.argv.slice(2);
    if (!url || !email || !first || !last) {
        throw new Error('Set DATABASE_OWNER_URL and pass: <email> <first> <last>');
    }
    const password = `Cc-${(0, node_crypto_1.randomBytes)(18).toString('base64url')}`;
    const pool = new pg_1.Pool({ connectionString: url, max: 1 });
    try {
        await (0, role_sync_1.syncRolesAndPermissions)(pool);
        await pool.query('BEGIN');
        await pool.query("SELECT pg_advisory_xact_lock(hashtext('first-platform-admin'))");
        const existing = await pool.query('SELECT 1 FROM users WHERE is_platform_user LIMIT 1');
        if (existing.rowCount)
            throw new Error('A platform administrator already exists.');
        const role = await pool.query("SELECT id FROM roles WHERE tenant_id IS NULL AND key = 'platform_administrator'");
        const user = await pool.query(`INSERT INTO users (email, password_hash, status, is_platform_user, is_demo, email_verified_at)
       VALUES ($1, $2, 'active', true, false, now()) RETURNING id`, [email.trim().toLowerCase(), await (0, auth_1.hashPassword)(password)]);
        await pool.query('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, $2, $3)', [
            user.rows[0].id, first, last,
        ]);
        await pool.query('INSERT INTO user_roles (user_id, role_id, tenant_id) VALUES ($1, $2, NULL)', [
            user.rows[0].id, role.rows[0].id,
        ]);
        await pool.query('COMMIT');
        console.log(`Platform administrator created: ${email}`);
        console.log(`One-time password (copy it now): ${password}`);
        console.log('Sign in, change the password and enable MFA.');
    }
    catch (error) {
        await pool.query('ROLLBACK').catch(() => undefined);
        throw error;
    }
    finally {
        await pool.end();
    }
}
main().catch((error) => {
    console.error('Failed:', error instanceof Error ? error.message : String(error));
    process.exit(1);
});
