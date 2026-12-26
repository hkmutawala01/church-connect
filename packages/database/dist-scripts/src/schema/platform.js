"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tenantMembershipCounters = exports.tenantMpesaSettings = exports.dataSubjectRequests = exports.auditLogs = exports.subscriptionInvoices = exports.tenantSubscriptions = exports.subscriptionPlans = exports.tenantSettings = exports.tenantBranding = exports.tenantDomains = exports.tenants = void 0;
/**
 * Platform & tenant registry domain.
 *
 * These tables describe the SaaS itself: tenants (churches), their branding
 * and settings, subscription plans and subscriptions. Row-level security
 * keeps each church to its own registry rows; the platform operator sees all.
 */
const pg_core_1 = require("drizzle-orm/pg-core");
exports.tenants = (0, pg_core_1.pgTable)('tenants', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    name: (0, pg_core_1.text)('name').notNull(),
    slug: (0, pg_core_1.text)('slug').notNull().unique(),
    /** pending | active | suspended | offboarded (C3: soft-deleted, purge after the retention window) */
    status: (0, pg_core_1.text)('status').notNull().default('pending'),
    timezone: (0, pg_core_1.text)('timezone').notNull().default('Africa/Nairobi'),
    currency: (0, pg_core_1.text)('currency').notNull().default('KES'),
    country: (0, pg_core_1.text)('country'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
    /** C3: set when the tenant is offboarded (soft delete). */
    offboardedAt: (0, pg_core_1.timestamp)('offboarded_at', { withTimezone: true }),
    /** C3: hard purge only after this retention window. */
    purgeNotBefore: (0, pg_core_1.timestamp)('purge_not_before', { withTimezone: true }),
});
exports.tenantDomains = (0, pg_core_1.pgTable)('tenant_domains', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    domain: (0, pg_core_1.text)('domain').notNull().unique(),
    isPrimary: (0, pg_core_1.boolean)('is_primary').notNull().default(false),
    verifiedAt: (0, pg_core_1.timestamp)('verified_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
});
exports.tenantBranding = (0, pg_core_1.pgTable)('tenant_branding', {
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .primaryKey()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    logoUrl: (0, pg_core_1.text)('logo_url'),
    primaryColor: (0, pg_core_1.text)('primary_color').notNull().default('#14213D'),
    secondaryColor: (0, pg_core_1.text)('secondary_color').notNull().default('#1D3557'),
    accentColor: (0, pg_core_1.text)('accent_color').notNull().default('#FCA311'),
    theme: (0, pg_core_1.jsonb)('theme').$type().notNull().default({}),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
exports.tenantSettings = (0, pg_core_1.pgTable)('tenant_settings', {
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .primaryKey()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    settings: (0, pg_core_1.jsonb)('settings').$type().notNull().default({}),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
exports.subscriptionPlans = (0, pg_core_1.pgTable)('subscription_plans', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    code: (0, pg_core_1.text)('code').notNull().unique(),
    name: (0, pg_core_1.text)('name').notNull(),
    description: (0, pg_core_1.text)('description'),
    monthlyPrice: (0, pg_core_1.numeric)('monthly_price', { precision: 10, scale: 2 }).notNull().default('0'),
    currency: (0, pg_core_1.text)('currency').notNull().default('KES'),
    maxMembers: (0, pg_core_1.integer)('max_members').notNull().default(250),
    maxBranches: (0, pg_core_1.integer)('max_branches').notNull().default(1),
    features: (0, pg_core_1.jsonb)('features').$type().notNull().default([]),
    sortOrder: (0, pg_core_1.integer)('sort_order').notNull().default(0),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
});
exports.tenantSubscriptions = (0, pg_core_1.pgTable)('tenant_subscriptions', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    planId: (0, pg_core_1.uuid)('plan_id')
        .notNull()
        .references(() => exports.subscriptionPlans.id),
    /** trialing | active | past_due | cancelled */
    status: (0, pg_core_1.text)('status').notNull().default('trialing'),
    currentPeriodStart: (0, pg_core_1.timestamp)('current_period_start', { withTimezone: true }).notNull().defaultNow(),
    currentPeriodEnd: (0, pg_core_1.timestamp)('current_period_end', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.uniqueIndex)('tenant_subscriptions_tenant_uq').on(t.tenantId)]);
/**
 * Billing records for subscriptions. One invoice per subscription per
 * billing period (unique on subscription+periodStart — issuing twice is
 * idempotent). Platform-domain data: written by the platform console /
 * billing job, readable by the platform and the subscribing tenant.
 */
exports.subscriptionInvoices = (0, pg_core_1.pgTable)('subscription_invoices', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    subscriptionId: (0, pg_core_1.uuid)('subscription_id').notNull(),
    invoiceNumber: (0, pg_core_1.text)('invoice_number').notNull(),
    periodStart: (0, pg_core_1.date)('period_start', { mode: 'string' }).notNull(),
    periodEnd: (0, pg_core_1.date)('period_end', { mode: 'string' }).notNull(),
    amount: (0, pg_core_1.numeric)('amount', { precision: 12, scale: 2 }).notNull(),
    currency: (0, pg_core_1.text)('currency').notNull().default('KES'),
    /** issued | paid | void */
    status: (0, pg_core_1.text)('status').notNull().default('issued'),
    issuedAt: (0, pg_core_1.timestamp)('issued_at', { withTimezone: true }).notNull().defaultNow(),
    paidAt: (0, pg_core_1.timestamp)('paid_at', { withTimezone: true }),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('subscription_invoices_period_uq').on(t.subscriptionId, t.periodStart),
    (0, pg_core_1.uniqueIndex)('subscription_invoices_number_uq').on(t.invoiceNumber),
    (0, pg_core_1.index)('subscription_invoices_tenant_idx').on(t.tenantId, t.status),
    (0, pg_core_1.foreignKey)({ columns: [t.subscriptionId], foreignColumns: [exports.tenantSubscriptions.id], name: 'subscription_invoices_subscription_fk' }),
]);
/**
 * Append-only audit trail. Tenant users see their church's entries; the
 * platform operator sees everything; rows are never updated or deleted by
 * the application.
 */
exports.auditLogs = (0, pg_core_1.pgTable)('audit_logs', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id').references(() => exports.tenants.id, { onDelete: 'set null' }),
    actorId: (0, pg_core_1.uuid)('actor_id'),
    actorEmail: (0, pg_core_1.text)('actor_email'),
    action: (0, pg_core_1.text)('action').notNull(),
    resourceType: (0, pg_core_1.text)('resource_type'),
    resourceId: (0, pg_core_1.text)('resource_id'),
    metadata: (0, pg_core_1.jsonb)('metadata').$type().notNull().default({}),
    ip: (0, pg_core_1.text)('ip'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('audit_logs_tenant_created_idx').on(t.tenantId, t.createdAt),
]);
/**
 * Data-subject requests (access, export, correction, deletion) — the
 * member-facing privacy workflow. Requests are queued for the church/privacy
 * officer; members can track their status from the app.
 */
exports.dataSubjectRequests = (0, pg_core_1.pgTable)('data_subject_requests', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    userId: (0, pg_core_1.uuid)('user_id').notNull(),
    /** account_deletion | data_export | data_correction */
    requestType: (0, pg_core_1.text)('request_type').notNull(),
    /** pending | in_progress | completed | rejected */
    status: (0, pg_core_1.text)('status').notNull().default('pending'),
    note: (0, pg_core_1.text)('note'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: (0, pg_core_1.timestamp)('resolved_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.unique)('data_subject_requests_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('data_subject_requests_tenant_idx').on(t.tenantId, t.status),
]);
/**
 * C6 (audit 1): per-tenant M-Pesa credentials — every church gets its own
 * paybill. Secrets are AES-256-GCM ENCRYPTED (ENCRYPTION_KEY) before they
 * reach the database; a database dump must not yield Daraja credentials.
 */
exports.tenantMpesaSettings = (0, pg_core_1.pgTable)('tenant_mpesa_settings', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .unique()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    /** sandbox | production */
    environment: (0, pg_core_1.text)('environment').notNull().default('sandbox'),
    consumerKeyEncrypted: (0, pg_core_1.text)('consumer_key_encrypted').notNull(),
    consumerSecretEncrypted: (0, pg_core_1.text)('consumer_secret_encrypted').notNull(),
    passkeyEncrypted: (0, pg_core_1.text)('passkey_encrypted').notNull(),
    initiatorNameEncrypted: (0, pg_core_1.text)('initiator_name_encrypted'),
    securityCredentialEncrypted: (0, pg_core_1.text)('security_credential_encrypted'),
    shortcode: (0, pg_core_1.text)('shortcode').notNull(),
    callbackBaseUrl: (0, pg_core_1.text)('callback_base_url').notNull(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
/**
 * H19 (audit 1): membership and visitor numbers must never be derived
 * from a COUNT of current rows — converting a visitor lowers the count
 * and the next number is reused (unique-violation loop). One atomic
 * counter row per tenant.
 */
exports.tenantMembershipCounters = (0, pg_core_1.pgTable)('tenant_membership_counters', {
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .primaryKey()
        .references(() => exports.tenants.id, { onDelete: 'cascade' }),
    lastMemberNumber: (0, pg_core_1.integer)('last_member_number').notNull().default(0),
    lastVisitorNumber: (0, pg_core_1.integer)('last_visitor_number').notNull().default(0),
});
