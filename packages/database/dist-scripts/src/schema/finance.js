"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.bankTransactions = exports.bankAccounts = exports.expenses = exports.budgets = exports.journalLines = exports.journalEntries = exports.fiscalPeriods = exports.accounts = exports.pledges = exports.receipts = exports.paymentReversals = exports.paymentCallbacks = exports.paymentTransactions = exports.donations = exports.funds = void 0;
/**
 * Finance domain — treated as a separate high-integrity domain.
 *
 * Rules encoded here and in policy migration 0004:
 * - all money columns are numeric(14,2) (fixed precision, never floats);
 * - currency is stored explicitly per tenant and on donations;
 * - journal entries are immutable once posted (status = posted) and MUST
 *   balance — enforced by a database constraint trigger on journal_entries;
 * - payment provider references are unique (duplicate prevention) and
 *   callback processing is idempotent (unique hash per provider+ref);
 * - every table is tenant-isolated; the finance domain has NO public read.
 */
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
const people_1 = require("./people");
const operations_1 = require("./operations");
const identity_1 = require("./identity");
// ── Funds & giving ────────────────────────────────────────────────────────
exports.funds = (0, pg_core_1.pgTable)('funds', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    name: (0, pg_core_1.text)('name').notNull(),
    description: (0, pg_core_1.text)('description'),
    /** Income account that receives this fund's donations. */
    accountId: (0, pg_core_1.uuid)('account_id'),
    isRestricted: (0, pg_core_1.boolean)('is_restricted').notNull().default(false),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('funds_tenant_name_uq').on(t.tenantId, t.name),
    (0, pg_core_1.unique)('funds_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.donations = (0, pg_core_1.pgTable)('donations', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id'),
    fundId: (0, pg_core_1.uuid)('fund_id').notNull(),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    currency: (0, pg_core_1.text)('currency').notNull().default('KES'),
    /** cash | mobile_money | bank | other */
    channel: (0, pg_core_1.text)('channel').notNull().default('cash'),
    donationDate: (0, pg_core_1.date)('donation_date', { mode: 'string' }).notNull(),
    /** pending | completed | failed */
    status: (0, pg_core_1.text)('status').notNull().default('completed'),
    externalRef: (0, pg_core_1.text)('external_ref'),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.unique)('donations_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('donations_tenant_date_idx').on(t.tenantId, t.donationDate),
    (0, pg_core_1.index)('donations_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'donations_member_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.fundId, t.tenantId], foreignColumns: [exports.funds.id, exports.funds.tenantId], name: 'donations_fund_fk' }),
]);
/**
 * Provider-agnostic payment records. `providerRef` is unique per provider —
 * replayed callbacks can never create duplicates.
 */
exports.paymentTransactions = (0, pg_core_1.pgTable)('payment_transactions', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    donationId: (0, pg_core_1.uuid)('donation_id'),
    provider: (0, pg_core_1.text)('provider').notNull(),
    providerRef: (0, pg_core_1.text)('provider_ref').notNull(),
    /** initiated | completed | failed */
    status: (0, pg_core_1.text)('status').notNull().default('initiated'),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    currency: (0, pg_core_1.text)('currency').notNull().default('KES'),
    payload: (0, pg_core_1.text)('payload'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('payment_transactions_ref_uq').on(t.provider, t.providerRef),
    (0, pg_core_1.index)('payment_transactions_tenant_idx').on(t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.donationId, t.tenantId], foreignColumns: [exports.donations.id, exports.donations.tenantId], name: 'payment_transactions_donation_fk' }),
]);
/** Idempotent callback log: a hash is processed exactly once. */
exports.paymentCallbacks = (0, pg_core_1.pgTable)('payment_callbacks', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    provider: (0, pg_core_1.text)('provider').notNull(),
    externalRef: (0, pg_core_1.text)('external_ref').notNull(),
    payloadHash: (0, pg_core_1.text)('payload_hash').notNull(),
    /** processed | duplicate | ignored */
    outcome: (0, pg_core_1.text)('outcome').notNull().default('processed'),
    receivedAt: (0, pg_core_1.timestamp)('received_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.uniqueIndex)('payment_callbacks_uq').on(t.provider, t.externalRef, t.payloadHash)]);
/**
 * Provider payment reversals (M-Pesa). Full-amount reversals only; the
 * unique partial index in the SQL migration guarantees at most ONE active
 * (non-failed) reversal per payment — duplicate requests are rejected.
 */
exports.paymentReversals = (0, pg_core_1.pgTable)('payment_reversals', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    paymentId: (0, pg_core_1.uuid)('payment_id').notNull(),
    donationId: (0, pg_core_1.uuid)('donation_id'),
    provider: (0, pg_core_1.text)('provider').notNull().default('mpesa'),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    /** M-Pesa receipt number of the ORIGINAL payment (TransactionID for reversal). */
    providerTxnId: (0, pg_core_1.text)('provider_txn_id'),
    /**
     * Provider-bound result verification (audit round 2, H3): the
     * OriginatorConversationID Safaricom generated when WE requested the
     * reversal, echoed back in the RESULT callback. A forged result cannot
     * know it, so results without the binding cannot move the ledger.
     */
    originatorConversationId: (0, pg_core_1.text)('originator_conversation_id'),
    conversationId: (0, pg_core_1.text)('conversation_id'),
    requestRef: (0, pg_core_1.text)('request_ref'),
    reason: (0, pg_core_1.text)('reason').notNull(),
    /** requested | completed | failed */
    status: (0, pg_core_1.text)('status').notNull().default('requested'),
    completedAt: (0, pg_core_1.timestamp)('completed_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('payment_reversals_tenant_idx').on(t.tenantId),
    (0, pg_core_1.index)('payment_reversals_payment_idx').on(t.paymentId),
]);
exports.receipts = (0, pg_core_1.pgTable)('receipts', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    donationId: (0, pg_core_1.uuid)('donation_id').notNull(),
    receiptNumber: (0, pg_core_1.text)('receipt_number').notNull(),
    issuedAt: (0, pg_core_1.timestamp)('issued_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('receipts_tenant_number_uq').on(t.tenantId, t.receiptNumber),
    (0, pg_core_1.foreignKey)({ columns: [t.donationId, t.tenantId], foreignColumns: [exports.donations.id, exports.donations.tenantId], name: 'receipts_donation_fk' }),
]);
exports.pledges = (0, pg_core_1.pgTable)('pledges', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    fundId: (0, pg_core_1.uuid)('fund_id').notNull(),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    fulfilledAmount: (0, pg_core_1.numeric)('fulfilled_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    dueDate: (0, pg_core_1.date)('due_date', { mode: 'string' }),
    /** open | fulfilled | cancelled */
    status: (0, pg_core_1.text)('status').notNull().default('open'),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('pledges_tenant_idx').on(t.tenantId, t.status),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'pledges_member_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.fundId, t.tenantId], foreignColumns: [exports.funds.id, exports.funds.tenantId], name: 'pledges_fund_fk' }),
]);
// ── Chart of accounts & double-entry ledger ───────────────────────────────
exports.accounts = (0, pg_core_1.pgTable)('accounts', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    code: (0, pg_core_1.text)('code').notNull(),
    name: (0, pg_core_1.text)('name').notNull(),
    /** asset | liability | equity | income | expense */
    type: (0, pg_core_1.text)('type').notNull(),
    description: (0, pg_core_1.text)('description'),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('accounts_tenant_code_uq').on(t.tenantId, t.code),
    (0, pg_core_1.unique)('accounts_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.fiscalPeriods = (0, pg_core_1.pgTable)('fiscal_periods', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    name: (0, pg_core_1.text)('name').notNull(),
    startsAt: (0, pg_core_1.date)('starts_at', { mode: 'string' }).notNull(),
    endsAt: (0, pg_core_1.date)('ends_at', { mode: 'string' }).notNull(),
    /** open | closed */
    status: (0, pg_core_1.text)('status').notNull().default('open'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('fiscal_periods_tenant_name_uq').on(t.tenantId, t.name),
    (0, pg_core_1.unique)('fiscal_periods_id_tenant_uq').on(t.id, t.tenantId),
]);
/**
 * Journal entries. Posted entries are immutable: the API only ever appends
 * reversal entries, and a DB constraint trigger refuses to post an entry
 * whose lines do not balance.
 */
exports.journalEntries = (0, pg_core_1.pgTable)('journal_entries', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    fiscalPeriodId: (0, pg_core_1.uuid)('fiscal_period_id'),
    entryDate: (0, pg_core_1.date)('entry_date', { mode: 'string' }).notNull(),
    reference: (0, pg_core_1.text)('reference'),
    description: (0, pg_core_1.text)('description').notNull(),
    /** draft | posted | reversed */
    status: (0, pg_core_1.text)('status').notNull().default('draft'),
    reversedEntryId: (0, pg_core_1.uuid)('reversed_entry_id'),
    postedAt: (0, pg_core_1.timestamp)('posted_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('journal_entries_tenant_date_idx').on(t.tenantId, t.entryDate),
    (0, pg_core_1.unique)('journal_entries_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.fiscalPeriodId, t.tenantId], foreignColumns: [exports.fiscalPeriods.id, exports.fiscalPeriods.tenantId], name: 'journal_entries_period_fk' }),
]);
exports.journalLines = (0, pg_core_1.pgTable)('journal_lines', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    entryId: (0, pg_core_1.uuid)('entry_id').notNull(),
    accountId: (0, pg_core_1.uuid)('account_id').notNull(),
    debit: (0, pg_core_1.numeric)('debit', { precision: 14, scale: 2 }).notNull().default('0'),
    credit: (0, pg_core_1.numeric)('credit', { precision: 14, scale: 2 }).notNull().default('0'),
    memo: (0, pg_core_1.text)('memo'),
}, (t) => [
    (0, pg_core_1.index)('journal_lines_entry_idx').on(t.entryId),
    (0, pg_core_1.index)('journal_lines_account_idx').on(t.accountId),
    (0, pg_core_1.foreignKey)({ columns: [t.entryId, t.tenantId], foreignColumns: [exports.journalEntries.id, exports.journalEntries.tenantId], name: 'journal_lines_entry_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.accountId, t.tenantId], foreignColumns: [exports.accounts.id, exports.accounts.tenantId], name: 'journal_lines_account_fk' }),
]);
/** Budget per account (optionally per ministry) for a fiscal period. */
exports.budgets = (0, pg_core_1.pgTable)('budgets', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    fiscalPeriodId: (0, pg_core_1.uuid)('fiscal_period_id').notNull(),
    accountId: (0, pg_core_1.uuid)('account_id').notNull(),
    ministryId: (0, pg_core_1.uuid)('ministry_id'),
    plannedAmount: (0, pg_core_1.numeric)('planned_amount', { precision: 14, scale: 2 }).notNull(),
    notes: (0, pg_core_1.text)('notes'),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('budgets_uq').on(t.fiscalPeriodId, t.accountId, t.ministryId),
    (0, pg_core_1.foreignKey)({ columns: [t.fiscalPeriodId, t.tenantId], foreignColumns: [exports.fiscalPeriods.id, exports.fiscalPeriods.tenantId], name: 'budgets_period_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.accountId, t.tenantId], foreignColumns: [exports.accounts.id, exports.accounts.tenantId], name: 'budgets_account_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.ministryId, t.tenantId], foreignColumns: [operations_1.ministries.id, operations_1.ministries.tenantId], name: 'budgets_ministry_fk' }),
]);
// ── Expenses ──────────────────────────────────────────────────────────────
exports.expenses = (0, pg_core_1.pgTable)('expenses', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    requestedByMemberId: (0, pg_core_1.uuid)('requested_by_member_id'),
    requestedByUserId: (0, pg_core_1.uuid)('requested_by_user_id').references(() => identity_1.users.id, { onDelete: 'set null' }),
    title: (0, pg_core_1.text)('title').notNull(),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    category: (0, pg_core_1.text)('category').notNull().default('general'),
    /** submitted | approved | rejected | paid */
    status: (0, pg_core_1.text)('status').notNull().default('submitted'),
    decidedByMemberId: (0, pg_core_1.uuid)('decided_by_member_id'),
    decidedAt: (0, pg_core_1.timestamp)('decided_at', { withTimezone: true }),
    submittedAt: (0, pg_core_1.timestamp)('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    notes: (0, pg_core_1.text)('notes'),
}, (t) => [
    (0, pg_core_1.index)('expenses_tenant_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.index)('expenses_tenant_requester_user_idx').on(t.tenantId, t.requestedByUserId),
    (0, pg_core_1.foreignKey)({ columns: [t.requestedByMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'expenses_requester_fk' }),
]);
// ── Bank accounts & reconciliation ────────────────────────────────────────
exports.bankAccounts = (0, pg_core_1.pgTable)('bank_accounts', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    name: (0, pg_core_1.text)('name').notNull(),
    bankName: (0, pg_core_1.text)('bank_name'),
    /** masked account number — full numbers are never stored. */
    accountMask: (0, pg_core_1.text)('account_mask'),
    currency: (0, pg_core_1.text)('currency').notNull().default('KES'),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('bank_accounts_tenant_name_uq').on(t.tenantId, t.name),
    (0, pg_core_1.unique)('bank_accounts_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.bankTransactions = (0, pg_core_1.pgTable)('bank_transactions', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    bankAccountId: (0, pg_core_1.uuid)('bank_account_id').notNull(),
    transactionDate: (0, pg_core_1.date)('transaction_date', { mode: 'string' }).notNull(),
    /** in | out */
    direction: (0, pg_core_1.text)('direction').notNull(),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    reference: (0, pg_core_1.text)('reference'),
    reconciled: (0, pg_core_1.boolean)('reconciled').notNull().default(false),
    matchedDonationId: (0, pg_core_1.uuid)('matched_donation_id'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('bank_transactions_account_idx').on(t.bankAccountId, t.transactionDate),
    (0, pg_core_1.foreignKey)({ columns: [t.bankAccountId, t.tenantId], foreignColumns: [exports.bankAccounts.id, exports.bankAccounts.tenantId], name: 'bank_transactions_account_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.matchedDonationId, t.tenantId], foreignColumns: [exports.donations.id, exports.donations.tenantId], name: 'bank_transactions_donation_fk' }),
]);
