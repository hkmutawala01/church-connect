/**
 * Shared donation completion helper — used by BOTH the back-office donation
 * recorder and the M-Pesa callback path, so the ledger is posted through
 * exactly one code path: sequentially numbered receipt + balanced posted
 * journal entry inside the caller's transaction.
 */
import { and, count, eq } from 'drizzle-orm';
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

  // 2. Sequential receipt number.
  const [{ value: receiptCount }] = await tx
    .select({ value: count() })
    .from(receipts)
    .where(eq(receipts.tenantId, input.tenantId));
  const [receipt] = await tx
    .insert(receipts)
    .values({
      tenantId: input.tenantId,
      donationId: input.donationId,
      receiptNumber: `RCT-${new Date().getFullYear()}-${String(Number(receiptCount) + 1).padStart(5, '0')}`,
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

export { CHANNEL_ACCOUNT };
