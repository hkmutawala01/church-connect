/**
 * Identity & access domain.
 *
 * Identity is GLOBAL (a person is one `users` row) while membership, roles
 * and permissions are TENANT-scoped. `users`, `user_profiles`, `sessions`
 * and `permissions` are global infrastructure tables without row-level
 * security (they contain no tenant-owned data and are filtered at the
 * application layer); every tenant-scoped table below is protected by RLS.
 */
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './platform';

// ── Global identity ───────────────────────────────────────────────────────

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  phone: text('phone').unique(),
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  passwordHash: text('password_hash').notNull(),
  /**
   * TOTP secret, AES-256-GCM encrypted (ENCRYPTION_KEY). Null when MFA is
   * off; a pending enrollment is signalled by a non-null secret with a null
   * mfa_enabled_at. A database dump alone cannot mint codes.
   */
  mfaSecret: text('mfa_secret'),
  mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
  /** active | deactivated | deletion_requested */
  status: text('status').notNull().default('active'),
  isPlatformUser: boolean('is_platform_user').notNull().default(false),
  /** Marks seeded demonstration accounts (dev/demo only). */
  isDemo: boolean('is_demo').notNull().default(false),
  /**
   * Audit round 3, H6: per-ACCOUNT login lockout (complements the per-IP
   * rate limit). Five consecutive failures lock the account for 15 minutes.
   */
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  /** Audit round 3, H6: when the current password was set (rotation policy). */
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
  /**
   * Audit round 3, M2: last accepted TOTP timestep — a code from the same
   * (or older) 30-second window is a replay and is rejected.
   */
  totpLastStep: text('totp_last_step'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userProfiles = pgTable('user_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  displayName: text('display_name'),
  avatarUrl: text('avatar_url'),
  dateOfBirth: date('date_of_birth', { mode: 'string' }),
  gender: text('gender'),
  addressLine: text('address_line'),
  city: text('city'),
  country: text('country'),
  bio: text('bio'),
});

/** Refresh-token sessions; only sha256 hashes are stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    refreshTokenHash: text('refresh_token_hash').notNull().unique(),
    /**
     * Audit round 3, M1: the hash of the PREVIOUS refresh token. Rotation
     * stores the superseded hash here, so a replayed old token identifies
     * its session — which is then revoked entirely (token theft response).
     */
    prevRefreshTokenHash: text('prev_refresh_token_hash'),
    /**
     * Audit round 5, R1: MFA completion is recorded ON THE SESSION when the
     * TOTP code is verified. Refresh and tenant-select copy this value —
     * enrolment alone never grants it in a token.
     */
    mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    userAgent: text('user_agent'),
    ip: text('ip'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/**
 * Single-use action tokens for email verification and password resets
 * (audit round 3, H6); only sha256 hashes are stored. Global identity
 * infrastructure (like `sessions`) — no RLS, filtered at the application
 * layer, reachable only by exact token-hash lookup.
 */
export const authActionTokens = pgTable(
  'auth_action_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** email_verify | password_reset | invite (invite rows keep their own token). */
    purpose: text('purpose').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('auth_action_tokens_user_idx').on(t.userId)],
);

/**
 * Single-use TOTP recovery codes; only sha256 hashes are stored, consumed
 * atomically (used_at) at first successful redemption. Global table (no
 * tenant data) filtered at the application layer, like `sessions`.
 */
export const mfaBackupCodes = pgTable(
  'mfa_backup_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('mfa_backup_codes_user_idx').on(t.userId)],
);

// ── Roles & permissions (tenant-scoped with global catalog) ──────────────

/** Global permission catalog (seeded from @church-connect/permissions). */
export const permissions = pgTable('permissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  resource: text('resource').notNull(),
  action: text('action').notNull(),
  description: text('description').notNull(),
});

/** A role belongs to one tenant (null = platform-scope role). */
export const roles = pgTable(
  'roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('roles_tenant_key_uq').on(t.tenantId, t.key)],
);

/** tenant_id is denormalized so RLS can scope reads without joins. */
export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id'),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

/** A user's roles; branch_id scopes the role to one branch when set (ABAC). */
export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id'),
    /** FK to branches(id) is added by the policy migration (avoids a module
     * cycle); tenant consistency is enforced by the composite FK there. */
    branchId: uuid('branch_id'),
    grantedBy: uuid('granted_by'),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('user_roles_user_role_branch_uq').on(t.userId, t.roleId, t.branchId),
    index('user_roles_tenant_idx').on(t.tenantId),
  ],
);

// ── Tenant membership (the link between identity and church) ─────────────

export const tenantMemberships = pgTable(
  'tenant_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** pending | active | suspended */
    status: text('status').notNull().default('active'),
    isOwner: boolean('is_owner').notNull().default(false),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tenant_memberships_user_tenant_uq').on(t.userId, t.tenantId),
    index('tenant_memberships_tenant_idx').on(t.tenantId),
  ],
);

export const invitations = pgTable(
  'invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    roleId: uuid('role_id').references(() => roles.id, { onDelete: 'set null' }),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('invitations_tenant_idx').on(t.tenantId)],
);

/** Reserved for future use: device tokens for push delivery. */
export const deviceTokens = pgTable(
  'device_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    token: text('token').notNull(),
    appVersion: text('app_version'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('device_tokens_token_uq').on(t.token)],
);
