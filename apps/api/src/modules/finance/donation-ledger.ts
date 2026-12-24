/**
 * Shared donation completion helper — used by BOTH the back-office donation
 * recorder and the M-Pesa callback path, so the ledger is posted through
 * exactly one code path: sequentially numbered receipt + balanced posted
 * journal entry inside the caller's transaction.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { DbOrTx } from '@church-connect/database';
import {
  accounts,
  journalEntries,
  journalLines,
  receipts,
} from '@church-connect/database';

/** Channel → debit account code (where the money lands). */
const CHANNEL_ACCOUNT: Record<string, string> = {
  cash: '1000',
  mobile_money: '1010',
  bank: '1020',
  other: '1000',
};

export interface CompleteDonationLedgerInput {
  tenantId: string;
  donationId: string;
  fundId: string;
  fundName: string;
  fundAccountId: string;
  amount: string;
  channel: string;
  donationDate: string;
}

export interface CompletedLedger {
  receiptId: string;
  receiptNumber: string;
  journalEntryId: string;
}

/**
 * Issues the sequential receipt and posts the balanced journal entry for a
 * COMPLETED donation. Must run inside the tenant transaction that just
 * marked the donation completed — the DB balance trigger verifies at commit.
 */
export async function completeDonationLedger(
  tx: DbOrTx,
  input: CompleteDonationLedgerInput,
): Promise<CompletedLedger> {
  // 1. Debit account follows the channel (cash / mobile money / bank).
  const [debitAccount] = await tx
    .select({ id: accounts.id })
    .from(accounts)
    .where(
      and(
        eq(accounts.tenantId, input.tenantId),
        eq(accounts.code, CHANNEL_ACCOUNT[input.channel] ?? '1000'),
      ),
    )
    .limit(1);
  if (!debitAccount) {
    throw new Error('Cash/bank account missing from the chart of accounts.');
  }

  // 2. Sequential receipt number (H12, audit round 5). The number is
  // computed by a scalar subquery AT INSERT TIME: read-then-insert raced
  // under concurrency (two completions counted the same rows and minted
  // the same number — the unique index then aborted one whole completion).
  // The subquery sees rows inserted earlier in THIS transaction, so a run
  // stays gap-free sequential; concurrent transactions collide on the
  // unique index and the loser fails loudly for reconciliation to retry.
  // Serialize receipt allocation per tenant. The unique index remains the
  // final guard, while this transaction lock prevents concurrent completions
  // from observing the same COUNT and selecting the same next number.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(29451, hashtext(${input.tenantId}))`);
  const year = new Date().getFullYear();
  const [receipt] = await tx
    .insert(receipts)
    .values({
      tenantId: input.tenantId,
      donationId: input.donationId,
      receiptNumber: sql`(
        SELECT 'RCT-' || ${year} || '-' || lpad(
          ((SELECT count(*) FROM receipts WHERE tenant_id = ${input.tenantId}) + 1)::text,
          5, '0')
      )`,
    })
    .returning();

  // 3. Balanced journal entry (draft → lines → post; the DB trigger
  //    verifies balance at commit).
  const [entry] = await tx
    .insert(journalEntries)
    .values({
      tenantId: input.tenantId,
      entryDate: input.donationDate,
      reference: 'GIVING',
      description: `Giving — ${input.fundName}`,
      status: 'draft',
    })
    .returning();
  await tx.insert(journalLines).values([
    {
      tenantId: input.tenantId,
      entryId: entry.id,
      accountId: debitAccount.id,
      debit: input.amount,
      credit: '0.00',
      memo: `${input.channel.replace('_', ' ')} giving`,
    },
    {
      tenantId: input.tenantId,
      entryId: entry.id,
      accountId: input.fundAccountId,
      debit: '0.00',
      credit: input.amount,
      memo: input.fundName,
    },
  ]);
  await tx.update(journalEntries).set({ status: 'posted', postedAt: new Date() }).where(eq(journalEntries.id, entry.id));

  return { receiptId: receipt.id, receiptNumber: receipt.receiptNumber, journalEntryId: entry.id };
}

/**
 * Posts the append-only MIRROR entry that reverses a completed donation's
 * journal entry (reversals never edit posted entries — accounting rule).
 * Must run inside the tenant transaction that flips the donation/payment
 * status, so the DB balance trigger verifies at commit.
 */
export async function reverseDonationLedger(
  tx: DbOrTx,
  input: { tenantId: string; journalEntryId: string },
): Promise<{ reversalEntryId: string }> {
  const [entry] = await tx
    .select()
    .from(journalEntries)
    .where(and(eq(journalEntries.id, input.journalEntryId), eq(journalEntries.tenantId, input.tenantId)))
    .limit(1);
  if (!entry || entry.status !== 'posted') {
    throw new Error('Original posted journal entry not found for reversal.');
  }
  if (entry.reversedEntryId) {
    throw new Error('This journal entry is already reversed.');
  }

  const lines = await tx.select().from(journalLines).where(eq(journalLines.entryId, input.journalEntryId));
  const [reversal] = await tx
    .insert(journalEntries)
    .values({
      tenantId: input.tenantId,
      fiscalPeriodId: entry.fiscalPeriodId,
      entryDate: new Date().toISOString().slice(0, 10),
      reference: 'GIVING-REVERSAL',
      description: `Reversal of: ${entry.description}`,
      status: 'draft',
    })
    .returning({ id: journalEntries.id });
  await tx.insert(journalLines).values(
    lines.map((line) => ({
      tenantId: input.tenantId,
      entryId: reversal.id,
      accountId: line.accountId,
      debit: line.credit, // mirrored
      credit: line.debit,
      memo: line.memo,
    })),
  );
  await tx.update(journalEntries).set({ status: 'posted', postedAt: new Date() }).where(eq(journalEntries.id, reversal.id));
  await tx.update(journalEntries).set({ status: 'reversed', reversedEntryId: reversal.id }).where(eq(journalEntries.id, input.journalEntryId));

  return { reversalEntryId: reversal.id };
}

export { CHANNEL_ACCOUNT };

/**
 * H14/H15 (audit 1): post a simple balanced two-line entry (an expense
 * payment or a welfare disbursement). Same discipline as giving:
 * draft → lines → post, so the ledger immutability trigger verifies the
 * balance at commit and posted entries can never be edited.
 */
export async function accountByCode(
  tx: DbOrTx,
  tenantId: string,
  code: string,
): Promise<{ id: string; name: string } | null> {
  const [row] = await tx
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.code, code)))
    .limit(1);
  return row ?? null;
}

/** First active account of a type (e.g. the welfare expense account). */
export async function firstAccountOfType(
  tx: DbOrTx,
  tenantId: string,
  type: string,
  preferredCode?: string,
): Promise<{ id: string; name: string } | null> {
  if (preferredCode) {
    const preferred = await accountByCode(tx, tenantId, preferredCode);
    if (preferred) return preferred;
  }
  const [row] = await tx
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.type, type), eq(accounts.isActive, true)))
    .orderBy(accounts.code)
    .limit(1);
  return row ?? null;
}

export async function postSimpleEntry(
  tx: DbOrTx,
  input: {
    tenantId: string;
    reference: string;
    description: string;
    entryDate: string;
    debitAccountId: string;
    creditAccountId: string;
    amount: string;
    debitMemo?: string;
    creditMemo?: string;
  },
): Promise<{ journalEntryId: string }> {
  const [entry] = await tx
    .insert(journalEntries)
    .values({
      tenantId: input.tenantId,
      entryDate: input.entryDate,
      reference: input.reference,
      description: input.description,
      status: 'draft',
    })
    .returning();
  await tx.insert(journalLines).values([
    {
      tenantId: input.tenantId,
      entryId: entry.id,
      accountId: input.debitAccountId,
      debit: input.amount,
      credit: '0.00',
      memo: input.debitMemo,
    },
    {
      tenantId: input.tenantId,
      entryId: entry.id,
      accountId: input.creditAccountId,
      debit: '0.00',
      credit: input.amount,
      memo: input.creditMemo,
    },
  ]);
  await tx
    .update(journalEntries)
    .set({ status: 'posted', postedAt: new Date() })
    .where(eq(journalEntries.id, entry.id));
  return { journalEntryId: entry.id };
}
