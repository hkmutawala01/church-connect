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
import {
  boolean,
  date,
  foreignKey,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './platform';
import { members } from './people';
import { ministries } from './operations';
import { users } from './identity';

// ── Funds & giving ────────────────────────────────────────────────────────

export const funds = pgTable(
  'funds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    /** Income account that receives this fund's donations. */
    accountId: uuid('account_id'),
    isRestricted: boolean('is_restricted').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('funds_tenant_name_uq').on(t.tenantId, t.name),
    unique('funds_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const donations = pgTable(
  'donations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id'),
    fundId: uuid('fund_id').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('KES'),
    /** cash | mobile_money | bank | other */
    channel: text('channel').notNull().default('cash'),
    donationDate: date('donation_date', { mode: 'string' }).notNull(),
    /** pending | completed | failed */
    status: text('status').notNull().default('completed'),
    externalRef: text('external_ref'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('donations_id_tenant_uq').on(t.id, t.tenantId),
    index('donations_tenant_date_idx').on(t.tenantId, t.donationDate),
    index('donations_member_idx').on(t.memberId),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'donations_member_fk' }),
    foreignKey({ columns: [t.fundId, t.tenantId], foreignColumns: [funds.id, funds.tenantId], name: 'donations_fund_fk' }),
  ],
);

/**
 * Provider-agnostic payment records. `providerRef` is unique per provider —
 * replayed callbacks can never create duplicates.
 */
export const paymentTransactions = pgTable(
  'payment_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    donationId: uuid('donation_id'),
    provider: text('provider').notNull(),
    providerRef: text('provider_ref').notNull(),
    /** initiated | completed | failed */
    status: text('status').notNull().default('initiated'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('KES'),
    payload: text('payload'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payment_transactions_ref_uq').on(t.provider, t.providerRef),
    index('payment_transactions_tenant_idx').on(t.tenantId),
    foreignKey({ columns: [t.donationId, t.tenantId], foreignColumns: [donations.id, donations.tenantId], name: 'payment_transactions_donation_fk' }),
  ],
);

/** Idempotent callback log: a hash is processed exactly once. */
export const paymentCallbacks = pgTable(
  'payment_callbacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalRef: text('external_ref').notNull(),
    payloadHash: text('payload_hash').notNull(),
    /** processed | duplicate | ignored */
    outcome: text('outcome').notNull().default('processed'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('payment_callbacks_uq').on(t.provider, t.externalRef, t.payloadHash)],
);

/**
 * Provider payment reversals (M-Pesa). Full-amount reversals only; the
 * unique partial index in the SQL migration guarantees at most ONE active
 * (non-failed) reversal per payment — duplicate requests are rejected.
 */
export const paymentReversals = pgTable(
  'payment_reversals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    paymentId: uuid('payment_id').notNull(),
    donationId: uuid('donation_id'),
    provider: text('provider').notNull().default('mpesa'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    /** M-Pesa receipt number of the ORIGINAL payment (TransactionID for reversal). */
    providerTxnId: text('provider_txn_id'),
    /**
     * Provider-bound result verification (audit round 2, H3): the
     * OriginatorConversationID Safaricom generated when WE requested the
     * reversal, echoed back in the RESULT callback. A forged result cannot
     * know it, so results without the binding cannot move the ledger.
     */
    originatorConversationId: text('originator_conversation_id'),
    conversationId: text('conversation_id'),
    requestRef: text('request_ref'),
    reason: text('reason').notNull(),
    /** requested | completed | failed */
    status: text('status').notNull().default('requested'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('payment_reversals_tenant_idx').on(t.tenantId),
    index('payment_reversals_payment_idx').on(t.paymentId),
  ],
);

export const receipts = pgTable(
  'receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    donationId: uuid('donation_id').notNull(),
    receiptNumber: text('receipt_number').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('receipts_tenant_number_uq').on(t.tenantId, t.receiptNumber),
    foreignKey({ columns: [t.donationId, t.tenantId], foreignColumns: [donations.id, donations.tenantId], name: 'receipts_donation_fk' }),
  ],
);

export const pledges = pgTable(
  'pledges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id').notNull(),
    fundId: uuid('fund_id').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    fulfilledAmount: numeric('fulfilled_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    dueDate: date('due_date', { mode: 'string' }),
    /** open | fulfilled | cancelled */
    status: text('status').notNull().default('open'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('pledges_tenant_idx').on(t.tenantId, t.status),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'pledges_member_fk' }),
    foreignKey({ columns: [t.fundId, t.tenantId], foreignColumns: [funds.id, funds.tenantId], name: 'pledges_fund_fk' }),
  ],
);

// ── Chart of accounts & double-entry ledger ───────────────────────────────

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    /** asset | liability | equity | income | expense */
    type: text('type').notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('accounts_tenant_code_uq').on(t.tenantId, t.code),
    unique('accounts_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const fiscalPeriods = pgTable(
  'fiscal_periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    startsAt: date('starts_at', { mode: 'string' }).notNull(),
    endsAt: date('ends_at', { mode: 'string' }).notNull(),
    /** open | closed */
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('fiscal_periods_tenant_name_uq').on(t.tenantId, t.name),
    unique('fiscal_periods_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

/**
 * Journal entries. Posted entries are immutable: the API only ever appends
 * reversal entries, and a DB constraint trigger refuses to post an entry
 * whose lines do not balance.
 */
export const journalEntries = pgTable(
  'journal_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    fiscalPeriodId: uuid('fiscal_period_id'),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    reference: text('reference'),
    description: text('description').notNull(),
    /** draft | posted | reversed */
    status: text('status').notNull().default('draft'),
    reversedEntryId: uuid('reversed_entry_id'),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('journal_entries_tenant_date_idx').on(t.tenantId, t.entryDate),
    unique('journal_entries_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.fiscalPeriodId, t.tenantId], foreignColumns: [fiscalPeriods.id, fiscalPeriods.tenantId], name: 'journal_entries_period_fk' }),
  ],
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entryId: uuid('entry_id').notNull(),
    accountId: uuid('account_id').notNull(),
    debit: numeric('debit', { precision: 14, scale: 2 }).notNull().default('0'),
    credit: numeric('credit', { precision: 14, scale: 2 }).notNull().default('0'),
    memo: text('memo'),
  },
  (t) => [
    index('journal_lines_entry_idx').on(t.entryId),
    index('journal_lines_account_idx').on(t.accountId),
    foreignKey({ columns: [t.entryId, t.tenantId], foreignColumns: [journalEntries.id, journalEntries.tenantId], name: 'journal_lines_entry_fk' }),
    foreignKey({ columns: [t.accountId, t.tenantId], foreignColumns: [accounts.id, accounts.tenantId], name: 'journal_lines_account_fk' }),
  ],
);

/** Budget per account (optionally per ministry) for a fiscal period. */
export const budgets = pgTable(
  'budgets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    fiscalPeriodId: uuid('fiscal_period_id').notNull(),
    accountId: uuid('account_id').notNull(),
    ministryId: uuid('ministry_id'),
    plannedAmount: numeric('planned_amount', { precision: 14, scale: 2 }).notNull(),
    notes: text('notes'),
  },
  (t) => [
    uniqueIndex('budgets_uq').on(t.fiscalPeriodId, t.accountId, t.ministryId),
    foreignKey({ columns: [t.fiscalPeriodId, t.tenantId], foreignColumns: [fiscalPeriods.id, fiscalPeriods.tenantId], name: 'budgets_period_fk' }),
    foreignKey({ columns: [t.accountId, t.tenantId], foreignColumns: [accounts.id, accounts.tenantId], name: 'budgets_account_fk' }),
    foreignKey({ columns: [t.ministryId, t.tenantId], foreignColumns: [ministries.id, ministries.tenantId], name: 'budgets_ministry_fk' }),
  ],
);

// ── Expenses ──────────────────────────────────────────────────────────────

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    requestedByMemberId: uuid('requested_by_member_id'),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    category: text('category').notNull().default('general'),
    /** submitted | approved | rejected | paid */
    status: text('status').notNull().default('submitted'),
    decidedByMemberId: uuid('decided_by_member_id'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    notes: text('notes'),
  },
  (t) => [
    index('expenses_tenant_status_idx').on(t.tenantId, t.status),
    index('expenses_tenant_requester_user_idx').on(t.tenantId, t.requestedByUserId),
    foreignKey({ columns: [t.requestedByMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'expenses_requester_fk' }),
  ],
);

// ── Bank accounts & reconciliation ────────────────────────────────────────

export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    bankName: text('bank_name'),
    /** masked account number — full numbers are never stored. */
    accountMask: text('account_mask'),
    currency: text('currency').notNull().default('KES'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('bank_accounts_tenant_name_uq').on(t.tenantId, t.name),
    unique('bank_accounts_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const bankTransactions = pgTable(
  'bank_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    bankAccountId: uuid('bank_account_id').notNull(),
    transactionDate: date('transaction_date', { mode: 'string' }).notNull(),
    /** in | out */
    direction: text('direction').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    reference: text('reference'),
    reconciled: boolean('reconciled').notNull().default(false),
    matchedDonationId: uuid('matched_donation_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('bank_transactions_account_idx').on(t.bankAccountId, t.transactionDate),
    foreignKey({ columns: [t.bankAccountId, t.tenantId], foreignColumns: [bankAccounts.id, bankAccounts.tenantId], name: 'bank_transactions_account_fk' }),
    foreignKey({ columns: [t.matchedDonationId, t.tenantId], foreignColumns: [donations.id, donations.tenantId], name: 'bank_transactions_donation_fk' }),
  ],
);

