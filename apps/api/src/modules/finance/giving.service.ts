import { Inject, Injectable, NotFoundException } from '@nestjs/common';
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

/** Channel → debit account code (where the money lands). */
const CHANNEL_ACCOUNT: Record<string, string> = {
  cash: '1000',
  mobile_money: '1010',
  bank: '1020',
  other: '1000',
};

/**
 * Giving: funds, donations, receipts, pledges.
 *
 * Recording a donation is a single transaction that creates the donation,
 * a simulated provider payment record, a sequentially numbered receipt and
 * a BALANCED posted journal entry — the ledger and giving never disagree.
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
   * Record a donation end-to-end: donation + simulated payment + receipt +
   * balanced posted journal entry, all in ONE transaction. If any step
   * fails, nothing is written.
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

      // Debit account follows the channel (cash / mobile money / bank).
      const [debitAccount] = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.tenantId, tenantId), eq(accounts.code, CHANNEL_ACCOUNT[input.channel] ?? '1000')))
        .limit(1);
      if (!debitAccount) throw new NotFoundException('Cash/bank account missing from the chart of accounts.');

      // 1. Donation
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

      // 2. Simulated provider transaction (unique reference).
      await tx.insert(paymentTransactions).values({
        tenantId,
        donationId: donation.id,
        provider: 'simulated',
        providerRef: `SIM-${generateOpaqueToken(12)}`,
        status: 'completed',
        amount,
        payload: JSON.stringify({ simulated: true, channel: input.channel }),
      });

      // 3. Sequential receipt number.
      const [{ value: receiptCount }] = await tx
        .select({ value: count() })
        .from(receipts)
        .where(eq(receipts.tenantId, tenantId));
      const [receipt] = await tx
        .insert(receipts)
        .values({
          tenantId,
          donationId: donation.id,
          receiptNumber: `RCT-${new Date().getFullYear()}-${String(Number(receiptCount) + 1).padStart(5, '0')}`,
        })
        .returning();

      // 4. Balanced journal entry (draft → lines → post; the DB trigger
      //    verifies balance at commit).
      const [entry] = await tx
        .insert(journalEntries)
        .values({ tenantId, entryDate: donationDate, reference: 'GIVING', description: `Giving — ${fund.name}`, status: 'draft' })
        .returning();
      await tx.insert(journalLines).values([
        { tenantId, entryId: entry.id, accountId: debitAccount.id, debit: amount, credit: '0.00', memo: `${input.channel.replace('_', ' ')} giving` },
        { tenantId, entryId: entry.id, accountId: fund.accountId, debit: '0.00', credit: amount, memo: fund.name },
      ]);
      await tx.update(journalEntries).set({ status: 'posted', postedAt: new Date() }).where(eq(journalEntries.id, entry.id));

      return { donation, receipt, journalEntryId: entry.id };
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
}
