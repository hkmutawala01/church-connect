/**
 * Platform & tenant registry domain.
 *
 * These tables describe the SaaS itself: tenants (churches), their branding
 * and settings, subscription plans and subscriptions. Row-level security
 * keeps each church to its own registry rows; the platform operator sees all.
 */
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  /** pending | active | suspended | offboarded (C3: soft-deleted, purge after the retention window) */
  status: text('status').notNull().default('pending'),
  timezone: text('timezone').notNull().default('Africa/Nairobi'),
  currency: text('currency').notNull().default('KES'),
  country: text('country'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  /** C3: set when the tenant is offboarded (soft delete). */
  offboardedAt: timestamp('offboarded_at', { withTimezone: true }),
  /** C3: hard purge only after this retention window. */
  purgeNotBefore: timestamp('purge_not_before', { withTimezone: true }),
});

export const tenantDomains = pgTable('tenant_domains', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  domain: text('domain').notNull().unique(),
  isPrimary: boolean('is_primary').notNull().default(false),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantBranding = pgTable('tenant_branding', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  logoUrl: text('logo_url'),
  primaryColor: text('primary_color').notNull().default('#14213D'),
  secondaryColor: text('secondary_color').notNull().default('#1D3557'),
  accentColor: text('accent_color').notNull().default('#FCA311'),
  theme: jsonb('theme').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Public website content and operational preferences, editable per tenant. */
export interface TenantSettingsData {
  tagline?: string;
  about?: string;
  vision?: string;
  mission?: string;
  beliefs?: string;
  leadershipIntro?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  social?: { facebook?: string; instagram?: string; youtube?: string; x?: string };
  /** Keys of features enabled beyond the subscription plan (add-ons). */
  enabledFeatures?: string[];
}

export const tenantSettings = pgTable('tenant_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  settings: jsonb('settings').$type<TenantSettingsData>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const subscriptionPlans = pgTable('subscription_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  monthlyPrice: numeric('monthly_price', { precision: 10, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull().default('KES'),
  maxMembers: integer('max_members').notNull().default(250),
  maxBranches: integer('max_branches').notNull().default(1),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantSubscriptions = pgTable(
  'tenant_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    /** trialing | active | past_due | cancelled */
    status: text('status').notNull().default('trialing'),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull().defaultNow(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('tenant_subscriptions_tenant_uq').on(t.tenantId)],
);

/**
 * Billing records for subscriptions. One invoice per subscription per
 * billing period (unique on subscription+periodStart — issuing twice is
 * idempotent). Platform-domain data: written by the platform console /
 * billing job, readable by the platform and the subscribing tenant.
 */
export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id').notNull(),
    invoiceNumber: text('invoice_number').notNull(),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('KES'),
    /** issued | paid | void */
    status: text('status').notNull().default('issued'),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('subscription_invoices_period_uq').on(t.subscriptionId, t.periodStart),
    uniqueIndex('subscription_invoices_number_uq').on(t.invoiceNumber),
    index('subscription_invoices_tenant_idx').on(t.tenantId, t.status),
    foreignKey({ columns: [t.subscriptionId], foreignColumns: [tenantSubscriptions.id], name: 'subscription_invoices_subscription_fk' }),
  ],
);

/**
 * Append-only audit trail. Tenant users see their church's entries; the
 * platform operator sees everything; rows are never updated or deleted by
 * the application.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    actorId: uuid('actor_id'),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    resourceType: text('resource_type'),
    resourceId: text('resource_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('audit_logs_tenant_created_idx').on(t.tenantId, t.createdAt),
  ],
);

/**
 * Data-subject requests (access, export, correction, deletion) — the
 * member-facing privacy workflow. Requests are queued for the church/privacy
 * officer; members can track their status from the app.
 */
export const dataSubjectRequests = pgTable(
  'data_subject_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    /** account_deletion | data_export | data_correction */
    requestType: text('request_type').notNull(),
    /** pending | in_progress | completed | rejected */
    status: text('status').notNull().default('pending'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    unique('data_subject_requests_id_tenant_uq').on(t.id, t.tenantId),
    index('data_subject_requests_tenant_idx').on(t.tenantId, t.status),
  ],
);

/**
 * C6 (audit 1): per-tenant M-Pesa credentials — every church gets its own
 * paybill. Secrets are AES-256-GCM ENCRYPTED (ENCRYPTION_KEY) before they
 * reach the database; a database dump must not yield Daraja credentials.
 */
export const tenantMpesaSettings = pgTable('tenant_mpesa_settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  /** sandbox | production */
  environment: text('environment').notNull().default('sandbox'),
  consumerKeyEncrypted: text('consumer_key_encrypted').notNull(),
  consumerSecretEncrypted: text('consumer_secret_encrypted').notNull(),
  passkeyEncrypted: text('passkey_encrypted').notNull(),
  initiatorNameEncrypted: text('initiator_name_encrypted'),
  securityCredentialEncrypted: text('security_credential_encrypted'),
  shortcode: text('shortcode').notNull(),
  callbackBaseUrl: text('callback_base_url').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * H19 (audit 1): membership and visitor numbers must never be derived
 * from a COUNT of current rows — converting a visitor lowers the count
 * and the next number is reused (unique-violation loop). One atomic
 * counter row per tenant.
 */
export const tenantMembershipCounters = pgTable('tenant_membership_counters', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  lastMemberNumber: integer('last_member_number').notNull().default(0),
  lastVisitorNumber: integer('last_visitor_number').notNull().default(0),
});
