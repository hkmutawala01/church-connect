"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deviceTokens = exports.invitations = exports.tenantMemberships = exports.userRoles = exports.rolePermissions = exports.roles = exports.permissions = exports.mfaBackupCodes = exports.authActionTokens = exports.sessions = exports.userProfiles = exports.users = void 0;
/**
 * Identity & access domain.
 *
 * Identity is GLOBAL (a person is one `users` row) while membership, roles
 * and permissions are TENANT-scoped. `users`, `user_profiles`, `sessions`
 * and `permissions` are global infrastructure tables without row-level
 * security (they contain no tenant-owned data and are filtered at the
 * application layer); every tenant-scoped table below is protected by RLS.
 */
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
// ── Global identity ───────────────────────────────────────────────────────
exports.users = (0, pg_core_1.pgTable)('users', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    email: (0, pg_core_1.text)('email').notNull().unique(),
    emailVerifiedAt: (0, pg_core_1.timestamp)('email_verified_at', { withTimezone: true }),
    phone: (0, pg_core_1.text)('phone').unique(),
    phoneVerifiedAt: (0, pg_core_1.timestamp)('phone_verified_at', { withTimezone: true }),
    passwordHash: (0, pg_core_1.text)('password_hash').notNull(),
    /**
     * TOTP secret, AES-256-GCM encrypted (ENCRYPTION_KEY). Null when MFA is
     * off; a pending enrollment is signalled by a non-null secret with a null
     * mfa_enabled_at. A database dump alone cannot mint codes.
     */
    mfaSecret: (0, pg_core_1.text)('mfa_secret'),
    mfaEnabledAt: (0, pg_core_1.timestamp)('mfa_enabled_at', { withTimezone: true }),
    /** active | deactivated | deletion_requested */
    status: (0, pg_core_1.text)('status').notNull().default('active'),
    isPlatformUser: (0, pg_core_1.boolean)('is_platform_user').notNull().default(false),
    /** Marks seeded demonstration accounts (dev/demo only). */
    isDemo: (0, pg_core_1.boolean)('is_demo').notNull().default(false),
    /**
     * Audit round 3, H6: per-ACCOUNT login lockout (complements the per-IP
     * rate limit). Five consecutive failures lock the account for 15 minutes.
     */
    failedLoginCount: (0, pg_core_1.integer)('failed_login_count').notNull().default(0),
    lockedUntil: (0, pg_core_1.timestamp)('locked_until', { withTimezone: true }),
    /** Audit round 3, H6: when the current password was set (rotation policy). */
    passwordChangedAt: (0, pg_core_1.timestamp)('password_changed_at', { withTimezone: true }),
    /**
     * Audit round 3, M2: last accepted TOTP timestep — a code from the same
     * (or older) 30-second window is a replay and is rejected.
     */
    totpLastStep: (0, pg_core_1.text)('totp_last_step'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
exports.userProfiles = (0, pg_core_1.pgTable)('user_profiles', {
    userId: (0, pg_core_1.uuid)('user_id')
        .primaryKey()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    firstName: (0, pg_core_1.text)('first_name').notNull(),
    lastName: (0, pg_core_1.text)('last_name').notNull(),
    displayName: (0, pg_core_1.text)('display_name'),
    avatarUrl: (0, pg_core_1.text)('avatar_url'),
    dateOfBirth: (0, pg_core_1.date)('date_of_birth', { mode: 'string' }),
    gender: (0, pg_core_1.text)('gender'),
    addressLine: (0, pg_core_1.text)('address_line'),
    city: (0, pg_core_1.text)('city'),
    country: (0, pg_core_1.text)('country'),
    bio: (0, pg_core_1.text)('bio'),
});
/** Refresh-token sessions; only sha256 hashes are stored. */
exports.sessions = (0, pg_core_1.pgTable)('sessions', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    userId: (0, pg_core_1.uuid)('user_id')
        .notNull()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    refreshTokenHash: (0, pg_core_1.text)('refresh_token_hash').notNull().unique(),
    /**
     * Audit round 3, M1: the hash of the PREVIOUS refresh token. Rotation
     * stores the superseded hash here, so a replayed old token identifies
     * its session — which is then revoked entirely (token theft response).
     */
    prevRefreshTokenHash: (0, pg_core_1.text)('prev_refresh_token_hash'),
    /**
     * Audit round 5, R1: MFA completion is recorded ON THE SESSION when the
     * TOTP code is verified. Refresh and tenant-select copy this value —
     * enrolment alone never grants it in a token.
     */
    mfaVerifiedAt: (0, pg_core_1.timestamp)('mfa_verified_at', { withTimezone: true }),
    tenantId: (0, pg_core_1.uuid)('tenant_id').references(() => platform_1.tenants.id, { onDelete: 'set null' }),
    userAgent: (0, pg_core_1.text)('user_agent'),
    ip: (0, pg_core_1.text)('ip'),
    expiresAt: (0, pg_core_1.timestamp)('expires_at', { withTimezone: true }).notNull(),
    revokedAt: (0, pg_core_1.timestamp)('revoked_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: (0, pg_core_1.timestamp)('last_used_at', { withTimezone: true }),
}, (t) => [(0, pg_core_1.index)('sessions_user_idx').on(t.userId)]);
/**
 * Single-use action tokens for email verification and password resets
 * (audit round 3, H6); only sha256 hashes are stored. Global identity
 * infrastructure (like `sessions`) — no RLS, filtered at the application
 * layer, reachable only by exact token-hash lookup.
 */
exports.authActionTokens = (0, pg_core_1.pgTable)('auth_action_tokens', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    userId: (0, pg_core_1.uuid)('user_id')
        .notNull()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    /** email_verify | password_reset | invite (invite rows keep their own token). */
    purpose: (0, pg_core_1.text)('purpose').notNull(),
    tokenHash: (0, pg_core_1.text)('token_hash').notNull().unique(),
    expiresAt: (0, pg_core_1.timestamp)('expires_at', { withTimezone: true }).notNull(),
    usedAt: (0, pg_core_1.timestamp)('used_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.index)('auth_action_tokens_user_idx').on(t.userId)]);
/**
 * Single-use TOTP recovery codes; only sha256 hashes are stored, consumed
 * atomically (used_at) at first successful redemption. Global table (no
 * tenant data) filtered at the application layer, like `sessions`.
 */
exports.mfaBackupCodes = (0, pg_core_1.pgTable)('mfa_backup_codes', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    userId: (0, pg_core_1.uuid)('user_id')
        .notNull()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    codeHash: (0, pg_core_1.text)('code_hash').notNull(),
    usedAt: (0, pg_core_1.timestamp)('used_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.index)('mfa_backup_codes_user_idx').on(t.userId)]);
// ── Roles & permissions (tenant-scoped with global catalog) ──────────────
/** Global permission catalog (seeded from @church-connect/permissions). */
exports.permissions = (0, pg_core_1.pgTable)('permissions', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    key: (0, pg_core_1.text)('key').notNull().unique(),
    resource: (0, pg_core_1.text)('resource').notNull(),
    action: (0, pg_core_1.text)('action').notNull(),
    description: (0, pg_core_1.text)('description').notNull(),
});
/** A role belongs to one tenant (null = platform-scope role). */
exports.roles = (0, pg_core_1.pgTable)('roles', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id').references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    key: (0, pg_core_1.text)('key').notNull(),
    name: (0, pg_core_1.text)('name').notNull(),
    description: (0, pg_core_1.text)('description'),
    isSystem: (0, pg_core_1.boolean)('is_system').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.uniqueIndex)('roles_tenant_key_uq').on(t.tenantId, t.key)]);
/** tenant_id is denormalized so RLS can scope reads without joins. */
exports.rolePermissions = (0, pg_core_1.pgTable)('role_permissions', {
    roleId: (0, pg_core_1.uuid)('role_id')
        .notNull()
        .references(() => exports.roles.id, { onDelete: 'cascade' }),
    permissionId: (0, pg_core_1.uuid)('permission_id')
        .notNull()
        .references(() => exports.permissions.id, { onDelete: 'cascade' }),
    tenantId: (0, pg_core_1.uuid)('tenant_id'),
}, (t) => [(0, pg_core_1.primaryKey)({ columns: [t.roleId, t.permissionId] })]);
/** A user's roles; branch_id scopes the role to one branch when set (ABAC). */
exports.userRoles = (0, pg_core_1.pgTable)('user_roles', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    userId: (0, pg_core_1.uuid)('user_id')
        .notNull()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    roleId: (0, pg_core_1.uuid)('role_id')
        .notNull()
        .references(() => exports.roles.id, { onDelete: 'cascade' }),
    tenantId: (0, pg_core_1.uuid)('tenant_id'),
    /** FK to branches(id) is added by the policy migration (avoids a module
     * cycle); tenant consistency is enforced by the composite FK there. */
    branchId: (0, pg_core_1.uuid)('branch_id'),
    grantedBy: (0, pg_core_1.uuid)('granted_by'),
    grantedAt: (0, pg_core_1.timestamp)('granted_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('user_roles_user_role_branch_uq').on(t.userId, t.roleId, t.branchId),
    (0, pg_core_1.index)('user_roles_tenant_idx').on(t.tenantId),
]);
// ── Tenant membership (the link between identity and church) ─────────────
exports.tenantMemberships = (0, pg_core_1.pgTable)('tenant_memberships', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    userId: (0, pg_core_1.uuid)('user_id')
        .notNull()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    /** pending | active | suspended */
    status: (0, pg_core_1.text)('status').notNull().default('active'),
    isOwner: (0, pg_core_1.boolean)('is_owner').notNull().default(false),
    joinedAt: (0, pg_core_1.timestamp)('joined_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('tenant_memberships_user_tenant_uq').on(t.userId, t.tenantId),
    (0, pg_core_1.index)('tenant_memberships_tenant_idx').on(t.tenantId),
]);
exports.invitations = (0, pg_core_1.pgTable)('invitations', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    email: (0, pg_core_1.text)('email').notNull(),
    roleId: (0, pg_core_1.uuid)('role_id').references(() => exports.roles.id, { onDelete: 'set null' }),
    invitedBy: (0, pg_core_1.uuid)('invited_by').references(() => exports.users.id, { onDelete: 'set null' }),
    token: (0, pg_core_1.text)('token').notNull().unique(),
    expiresAt: (0, pg_core_1.timestamp)('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: (0, pg_core_1.timestamp)('accepted_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.index)('invitations_tenant_idx').on(t.tenantId)]);
/** Reserved for future use: device tokens for push delivery. */
exports.deviceTokens = (0, pg_core_1.pgTable)('device_tokens', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    userId: (0, pg_core_1.uuid)('user_id')
        .notNull()
        .references(() => exports.users.id, { onDelete: 'cascade' }),
    tenantId: (0, pg_core_1.uuid)('tenant_id').references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    platform: (0, pg_core_1.text)('platform').notNull(),
    token: (0, pg_core_1.text)('token').notNull(),
    appVersion: (0, pg_core_1.text)('app_version'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.uniqueIndex)('device_tokens_token_uq').on(t.token)]);
