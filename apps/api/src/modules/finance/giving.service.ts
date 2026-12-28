import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, gte, lte, sql } from 'drizzle-orm';
import {
  type Db,
  accounts,
  donations,
  funds,
  journalEntries,
  journalLines,
  members,
  paymentTransactions,
  pledges,
  receipts,
  runAsTenant,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { toMinorUnits, fromMinorUnits, pageBounds } from '@church-connect/validation';
import { generateOpaqueToken } from '@church-connect/auth';
import { completeDonationLedger } from './donation-ledger';

/**
 * Giving: funds, donations, receipts, pledges.
 *
 * `recordDonation` is the BACK-OFFICE path: a finance officer records a
 * gift whose money is already in hand (counted cash, bank slip, an M-Pesa
 * message the office verified). It completes immediately with provider
 * 'manual' — the staff member is the evidence. Member-initiated M-Pesa
 * giving goes through MpesaService instead: pending until Safaricom's
 * callback confirms, then the SAME ledger helper posts the receipt and
 * journal entry.
 */
@Injectable()
export class GivingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listFunds(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: funds.id,
          name: funds.name,
          description: funds.description,
          isRestricted: funds.isRestricted,
          isActive: funds.isActive,
          accountCode: accounts.code,
          total: sql<string>`(SELECT coalesce(sum(d.amount), 0) FROM donations d WHERE d.fund_id = funds.id AND d.status = 'completed')`,
        })
        .from(funds)
        .leftJoin(accounts, eq(accounts.id, funds.accountId))
        .where(eq(funds.tenantId, tenantId))
        .orderBy(funds.name);
      return { items: rows };
    }, userId);
  }

  async createFund(tenantId: string, userId: string, input: { name: string; description?: string; accountId?: string; isRestricted: boolean }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(funds)
        .values({ tenantId, name: input.name, description: input.description, accountId: input.accountId, isRestricted: input.isRestricted })
        .returning();
      return created;
    }, userId);
  }

  async updateFund(
    tenantId: string,
    userId: string,
    fundId: string,
    input: Partial<{ name: string; description: string; accountId: string; isRestricted: boolean; isActive: boolean }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(funds)
        .set({ ...input })
        .where(and(eq(funds.id, fundId), eq(funds.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Fund not found.');
      return updated;
    }, userId);
  }

  async listDonations(
    tenantId: string,
    userId: string,
    query: { fundId?: string; from?: string; to?: string; page: number; pageSize: number },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(donations.tenantId, tenantId)];
      if (query.fundId) filters.push(eq(donations.fundId, query.fundId));
      if (query.from) filters.push(gte(donations.donationDate, query.from));
      if (query.to) filters.push(lte(donations.donationDate, query.to));
      const where = and(...filters);
      const { limit, offset } = pageBounds(query);

      const rows = await tx
        .select({
          id: donations.id,
          amount: donations.amount,
          currency: donations.currency,
          channel: donations.channel,
          donationDate: donations.donationDate,
          status: donations.status,
          donorFirstName: members.firstName,
          donorLastName: members.lastName,
          fundName: funds.name,
          receiptNumber: receipts.receiptNumber,
        })
        .from(donations)
        .leftJoin(members, eq(members.id, donations.memberId))
        .innerJoin(funds, eq(funds.id, donations.fundId))
        .leftJoin(receipts, eq(receipts.donationId, donations.id))
        .where(where)
        .orderBy(desc(donations.donationDate), desc(donations.createdAt))
        .limit(limit)
        .offset(offset);

      const [{ value: total }] = await tx.select({ value: count() }).from(donations).where(where);
      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  /**
   * Back-office donation entry (money already received and verified by
   * staff): donation + manual payment record + receipt + balanced posted
   * journal entry, all in ONE transaction. If any step fails, nothing is
   * written. For member-initiated M-Pesa gifts use MpesaService.initiate —
   * those stay pending until Safaricom confirms.
   */
  async recordDonation(
    tenantId: string,
    userId: string,
    input: { memberId?: string; fundId: string; amount: string; channel: string; donationDate?: string; notes?: string },
  ) {
    const amountMinor = toMinorUnits(input.amount); // throws on malformed input
    const amount = fromMinorUnits(amountMinor);
    const donationDate = input.donationDate ?? new Date().toISOString().slice(0, 10);

    return runAsTenant(this.db, tenantId, async (tx) => {
      const [fund] = await tx
        .select({ id: funds.id, name: funds.name, accountId: funds.accountId })
        .from(funds)
        .where(and(eq(funds.id, input.fundId), eq(funds.tenantId, tenantId)))
        .limit(1);
      if (!fund || !fund.accountId) throw new NotFoundException('Fund not found or not linked to an income account.');

      // 1. Donation (completed — evidence is the recording staff member).
      const [donation] = await tx
        .insert(donations)
        .values({
          tenantId,
          memberId: input.memberId,
          fundId: fund.id,
          amount,
          channel: input.channel,
          donationDate,
          status: 'completed',
          notes: input.notes,
        })
        .returning();

      // 2. Manual payment record (unique reference) attributing the entry.
      await tx.insert(paymentTransactions).values({
        tenantId,
        donationId: donation.id,
        provider: 'manual',
        providerRef: `MAN-${generateOpaqueToken(12)}`,
        status: 'completed',
        amount,
        payload: JSON.stringify({ recordedBy: userId, channel: input.channel }),
      });

      // 3. Receipt + balanced posted journal entry (shared with M-Pesa path).
      const ledger = await completeDonationLedger(tx, {
        tenantId,
        donationId: donation.id,
        fundId: fund.id,
        fundName: fund.name,
        fundAccountId: fund.accountId,
        amount,
        channel: input.channel,
        donationDate,
      });

      return { donation, receipt: { id: ledger.receiptId, receiptNumber: ledger.receiptNumber }, journalEntryId: ledger.journalEntryId };
    }, userId);
  }

  /**
   * Reverse a completed donation (append-only mirror journal entry — posted
   * donations and receipts are never deleted).
   */
  async reverseDonation(tenantId: string, userId: string, donationId: string, reason: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [donation] = await tx
        .select()
        .from(donations)
        .where(and(eq(donations.id, donationId), eq(donations.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!donation) throw new NotFoundException('Donation not found.');
      if (donation.status !== 'completed') {
        throw new ConflictException(`Only completed donations can be reversed (current status: ${donation.status}).`);
      }

      // Find the receipt/payment so we can keep the audit trail consistent.
      const [payment] = await tx
        .select({ id: paymentTransactions.id, provider: paymentTransactions.provider, status: paymentTransactions.status })
        .from(paymentTransactions)
        .where(and(eq(paymentTransactions.donationId, donationId), eq(paymentTransactions.tenantId, tenantId)))
        .limit(1)
        .for('update');

      if (payment?.provider === 'mpesa') {
        throw new ConflictException('Use the M-Pesa reversal endpoint for M-Pesa payments so Safaricom stays in sync.');
      }

      // Find the original journal entry via receipt or matching reference.
      const [receipt] = await tx
        .select({ id: receipts.id, receiptNumber: receipts.receiptNumber })
        .from(receipts)
        .where(and(eq(receipts.donationId, donationId), eq(receipts.tenantId, tenantId)))
        .limit(1);

      const [origEntry] = receipt
        ? await tx
            .select()
            .from(journalEntries)
            .where(and(eq(journalEntries.tenantId, tenantId), eq(journalEntries.reference, receipt.receiptNumber)))
            .limit(1)
        : [];

      let reversalJournalId: string | null = null;
      if (origEntry && origEntry.status === 'posted' && !origEntry.reversedEntryId) {
        const lines = await tx.select().from(journalLines).where(eq(journalLines.entryId, origEntry.id));
        const [reversal] = await tx
          .insert(journalEntries)
          .values({
            tenantId,
            fiscalPeriodId: origEntry.fiscalPeriodId,
            entryDate: new Date().toISOString().slice(0, 10),
            reference: 'GIVING-REVERSAL',
            description: `Donation reversal (${reason.slice(0, 120)}) — ${origEntry.description}`,
            status: 'draft',
          })
          .returning();
        await tx.insert(journalLines).values(
          lines.map((line) => ({
            tenantId,
            entryId: reversal.id,
            accountId: line.accountId,
            debit: line.credit,
            credit: line.debit,
            memo: line.memo,
          })),
        );
        await tx.update(journalEntries).set({ status: 'posted', postedAt: new Date() }).where(eq(journalEntries.id, reversal.id));
        await tx.update(journalEntries).set({ status: 'reversed', reversedEntryId: reversal.id }).where(eq(journalEntries.id, origEntry.id));
        reversalJournalId = reversal.id;
      }

      const [updated] = await tx
        .update(donations)
        .set({
          status: 'reversed',
          notes: `${donation.notes ? `${donation.notes} | ` : ''}reversed: ${reason}`.slice(0, 500),
        })
        .where(and(eq(donations.id, donationId), eq(donations.tenantId, tenantId)))
        .returning();

      if (payment) {
        await tx
          .update(paymentTransactions)
          .set({ status: 'reversed' })
          .where(and(eq(paymentTransactions.id, payment.id), eq(paymentTransactions.tenantId, tenantId)));
      }

      return { donation: updated, reversalJournalId };
    }, userId);
  }

  /** Giving dashboard: month/year totals by fund + recent donations. */
  async summary(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const monthStart = new Date();
      monthStart.setDate(1);
      const monthStartStr = monthStart.toISOString().slice(0, 10);
      const yearStart = `${new Date().getFullYear()}-01-01`;

      const byFund = await tx
        .select({
          fundId: funds.id,
          fundName: funds.name,
          monthTotal: sql<string>`(SELECT coalesce(sum(d.amount), 0) FROM donations d WHERE d.fund_id = funds.id AND d.status = 'completed' AND d.donation_date >= ${monthStartStr})`,
          yearTotal: sql<string>`(SELECT coalesce(sum(d.amount), 0) FROM donations d WHERE d.fund_id = funds.id AND d.status = 'completed' AND d.donation_date >= ${yearStart})`,
        })
        .from(funds)
        .where(eq(funds.tenantId, tenantId))
        .orderBy(funds.name);

      const [totals] = await tx
        .select({
          monthTotal: sql<string>`coalesce(sum(case when donation_date >= ${monthStartStr} then amount else 0 end), 0)`,
          yearTotal: sql<string>`coalesce(sum(case when donation_date >= ${yearStart} then amount else 0 end), 0)`,
          donationCount: count(),
        })
        .from(donations)
        .where(eq(donations.status, 'completed'));

      const recent = await tx
        .select({
          id: donations.id,
          amount: donations.amount,
          channel: donations.channel,
          donationDate: donations.donationDate,
          donorFirstName: members.firstName,
          donorLastName: members.lastName,
          fundName: funds.name,
        })
        .from(donations)
        .leftJoin(members, eq(members.id, donations.memberId))
        .innerJoin(funds, eq(funds.id, donations.fundId))
        .where(eq(donations.status, 'completed'))
        .orderBy(desc(donations.donationDate))
        .limit(8);

      const openPledges = await tx
        .select({ value: count() })
        .from(pledges)
        .where(and(eq(pledges.tenantId, tenantId), eq(pledges.status, 'open')));

      return {
        monthTotal: totals?.monthTotal ?? '0',
        yearTotal: totals?.yearTotal ?? '0',
        donationCount: Number(totals?.donationCount ?? 0),
        openPledges: Number(openPledges[0]?.value ?? 0),
        byFund,
        recent,
      };
    }, userId);
  }

  async listPledges(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: pledges.id,
          amount: pledges.amount,
          fulfilledAmount: pledges.fulfilledAmount,
          dueDate: pledges.dueDate,
          status: pledges.status,
          memberFirstName: members.firstName,
          memberLastName: members.lastName,
          fundName: funds.name,
        })
        .from(pledges)
        .innerJoin(members, eq(members.id, pledges.memberId))
        .innerJoin(funds, eq(funds.id, pledges.fundId))
        .orderBy(desc(pledges.createdAt))
        .limit(100);
      return { items: rows };
    }, userId);
  }

  async createPledge(
    tenantId: string,
    userId: string,
    input: { memberId: string; fundId: string; amount: string; dueDate?: string; notes?: string },
  ) {
    const amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(pledges)
        .values({ tenantId, ...input, amount })
        .returning();
      return created;
    }, userId);
  }

  async updatePledge(
    tenantId: string,
    userId: string,
    pledgeId: string,
    input: { amount?: string; dueDate?: string | null; notes?: string; status?: string },
  ) {
    const patch: Record<string, unknown> = { ...input };
    if (input.amount !== undefined) patch.amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(pledges)
        .set(patch)
        .where(and(eq(pledges.id, pledgeId), eq(pledges.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Pledge not found.');
      return updated;
    }, userId);
  }

  async deletePledge(tenantId: string, userId: string, pledgeId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [pledge] = await tx
        .select({ id: pledges.id, fulfilledAmount: pledges.fulfilledAmount })
        .from(pledges)
        .where(and(eq(pledges.id, pledgeId), eq(pledges.tenantId, tenantId)))
        .limit(1);
      if (!pledge) throw new NotFoundException('Pledge not found.');
      if (toMinorUnits(pledge.fulfilledAmount ?? '0') > 0) {
        throw new BadRequestException('Cannot delete a pledge that already has recorded payments. Cancel it instead.');
      }
      await tx.delete(pledges).where(and(eq(pledges.id, pledgeId), eq(pledges.tenantId, tenantId)));
      return { ok: true };
    }, userId);
  }
}
