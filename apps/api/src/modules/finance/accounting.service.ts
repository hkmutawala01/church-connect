import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  accounts,
  bankAccounts,
  bankTransactions,
  expenses,
  fiscalPeriods,
  journalEntries,
  journalLines,
  members,
  runAsTenant,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { toMinorUnits, fromMinorUnits, pageBounds } from '@church-connect/validation';
import { accountByCode, firstAccountOfType, postSimpleEntry } from './donation-ledger';

/**
 * Accounting: chart of accounts, the double-entry ledger, expenses and bank
 * reconciliation. Posted entries are immutable — corrections are reversal
 * entries, never edits. The database refuses unbalanced postings.
 */
@Injectable()
export class AccountingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listAccounts(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const result = await tx.execute(sql`
        SELECT a.id, a.code, a.name, a.type, a.is_active AS "isActive",
               (SELECT coalesce(sum(jl.debit - jl.credit), 0)::numeric(14,2)
                  FROM journal_lines jl
                  JOIN journal_entries je ON je.id = jl.entry_id
                 WHERE jl.account_id = a.id AND je.status = 'posted') AS balance
          FROM accounts a
         WHERE a.tenant_id = ${tenantId}
         ORDER BY a.code
      `);
      return { items: result.rows };
    }, userId);
  }

  async createAccount(tenantId: string, userId: string, input: { code: string; name: string; type: string; description?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(accounts)
        .values({ tenantId, ...input })
        .returning();
      return created;
    }, userId);
  }

  async updateAccount(
    tenantId: string,
    userId: string,
    accountId: string,
    input: { name?: string; description?: string; isActive?: boolean },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(accounts)
        .set({ ...input })
        .where(and(eq(accounts.id, accountId), eq(accounts.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Account not found.');
      return updated;
    }, userId);
  }

  /** Trial balance: total debits MUST equal total credits (verified live). */
  async trialBalance(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const result = await tx.execute<{
        accountid: string;
        code: string;
        name: string;
        type: string;
        debit: string;
        credit: string;
      }>(sql`
        SELECT a.id AS "accountId", a.code, a.name, a.type,
               coalesce(sum(CASE WHEN je.status = 'posted' THEN jl.debit ELSE 0 END), 0)::numeric(14,2) AS debit,
               coalesce(sum(CASE WHEN je.status = 'posted' THEN jl.credit ELSE 0 END), 0)::numeric(14,2) AS credit
          FROM accounts a
          LEFT JOIN journal_lines jl ON jl.account_id = a.id
          LEFT JOIN journal_entries je ON je.id = jl.entry_id
         WHERE a.tenant_id = ${tenantId}
         GROUP BY a.id, a.code, a.name, a.type
         ORDER BY a.code
      `);
      const rows = result.rows;
      let totalDebitMinor = 0;
      let totalCreditMinor = 0;
      for (const row of rows) {
        totalDebitMinor += toMinorUnits(row.debit);
        totalCreditMinor += toMinorUnits(row.credit);
      }
      return {
        accounts: rows,
        totalDebit: fromMinorUnits(totalDebitMinor),
        totalCredit: fromMinorUnits(totalCreditMinor),
        balanced: totalDebitMinor === totalCreditMinor,
      };
    }, userId);
  }

  async listJournal(tenantId: string, userId: string, query: { page: number; pageSize: number }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const { limit, offset } = pageBounds(query);
      const rows = await tx
        .select({
          id: journalEntries.id,
          entryDate: journalEntries.entryDate,
          reference: journalEntries.reference,
          description: journalEntries.description,
          status: journalEntries.status,
          reversedEntryId: journalEntries.reversedEntryId,
          amount: sql<string>`(SELECT coalesce(sum(jl.debit), 0) FROM journal_lines jl WHERE jl.entry_id = journal_entries.id)`,
        })
        .from(journalEntries)
        .where(eq(journalEntries.tenantId, tenantId))
        .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt))
        .limit(limit)
        .offset(offset);
      const [{ value: total }] = await tx
        .select({ value: count() })
        .from(journalEntries)
        .where(eq(journalEntries.tenantId, tenantId));
      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  async journalDetail(tenantId: string, userId: string, entryId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [entry] = await tx
        .select()
        .from(journalEntries)
        .where(and(eq(journalEntries.id, entryId), eq(journalEntries.tenantId, tenantId)))
        .limit(1);
      if (!entry) throw new NotFoundException('Journal entry not found.');
      const lines = await tx
        .select({
          id: journalLines.id,
          debit: journalLines.debit,
          credit: journalLines.credit,
          memo: journalLines.memo,
          accountCode: accounts.code,
          accountName: accounts.name,
        })
        .from(journalLines)
        .innerJoin(accounts, eq(accounts.id, journalLines.accountId))
        .where(eq(journalLines.entryId, entryId));
      return { ...entry, lines };
    }, userId);
  }

  /** Create a draft entry with lines (balanced or not — posting validates). */
  async createJournalEntry(
    tenantId: string,
    userId: string,
    input: { entryDate: string; description: string; reference?: string; lines: { accountId: string; debit: string; credit: string; memo?: string }[] },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [entry] = await tx
        .insert(journalEntries)
        .values({ tenantId, entryDate: input.entryDate, description: input.description, reference: input.reference, status: 'draft' })
        .returning();
      await tx.insert(journalLines).values(
        input.lines.map((line) => ({
          tenantId,
          entryId: entry.id,
          accountId: line.accountId,
          debit: fromMinorUnits(toMinorUnits(line.debit)),
          credit: fromMinorUnits(toMinorUnits(line.credit)),
          memo: line.memo,
        })),
      );
      return entry;
    }, userId);
  }

  /** Post a draft entry — refuses unbalanced entries before touching the DB. */
  async postJournalEntry(tenantId: string, userId: string, entryId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const lines = await tx
        .select({ debit: journalLines.debit, credit: journalLines.credit })
        .from(journalLines)
        .where(eq(journalLines.entryId, entryId));
      const debit = lines.reduce((sum, l) => sum + toMinorUnits(l.debit), 0);
      const credit = lines.reduce((sum, l) => sum + toMinorUnits(l.credit), 0);
      if (debit !== credit || debit === 0) {
        throw new BadRequestException({
          code: 'UNBALANCED_ENTRY',
          message: `Entry is not balanced: debits ${fromMinorUnits(debit)} vs credits ${fromMinorUnits(credit)}.`,
        });
      }
      const [posted] = await tx
        .update(journalEntries)
        .set({ status: 'posted', postedAt: new Date() })
        .where(and(eq(journalEntries.id, entryId), eq(journalEntries.status, 'draft')))
        .returning();
      if (!posted) throw new NotFoundException('Draft entry not found (posted entries are immutable).');
      return posted;
    }, userId);
  }

  /** Reverse a posted entry by posting its mirror image (append-only). */
  async reverseJournalEntry(tenantId: string, userId: string, entryId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [entry] = await tx
        .select()
        .from(journalEntries)
        .where(and(eq(journalEntries.id, entryId), eq(journalEntries.tenantId, tenantId)))
        .limit(1);
      if (!entry || entry.status !== 'posted') throw new NotFoundException('Posted entry not found.');
      if (entry.reversedEntryId) throw new BadRequestException('Entry already reversed.');

      const lines = await tx.select().from(journalLines).where(eq(journalLines.entryId, entryId));
      const [reversal] = await tx
        .insert(journalEntries)
        .values({
          tenantId,
          fiscalPeriodId: entry.fiscalPeriodId,
          entryDate: new Date().toISOString().slice(0, 10),
          reference: 'REVERSAL',
          description: `Reversal of: ${entry.description}`,
          status: 'draft',
        })
        .returning();
      await tx.insert(journalLines).values(
        lines.map((line) => ({
          tenantId,
          entryId: reversal.id,
          accountId: line.accountId,
          debit: line.credit, // mirrored
          credit: line.debit,
          memo: line.memo,
        })),
      );
      await tx.update(journalEntries).set({ status: 'posted', postedAt: new Date() }).where(eq(journalEntries.id, reversal.id));
      await tx.update(journalEntries).set({ status: 'reversed', reversedEntryId: reversal.id }).where(eq(journalEntries.id, entryId));
      return reversal;
    }, userId);
  }

  /** Delete a DRAFT journal entry only — posted entries are immutable. */
  async deleteDraftJournalEntry(tenantId: string, userId: string, entryId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [entry] = await tx
        .select({ id: journalEntries.id, status: journalEntries.status })
        .from(journalEntries)
        .where(and(eq(journalEntries.id, entryId), eq(journalEntries.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!entry) throw new NotFoundException('Journal entry not found.');
      if (entry.status !== 'draft') {
        throw new ConflictException('Only draft journal entries can be deleted. Reverse posted entries instead.');
      }
      await tx.delete(journalLines).where(and(eq(journalLines.entryId, entryId), eq(journalLines.tenantId, tenantId)));
      await tx.delete(journalEntries).where(and(eq(journalEntries.id, entryId), eq(journalEntries.tenantId, tenantId)));
      return { ok: true };
    }, userId);
  }

  // ── Expenses ─────────────────────────────────────────────────────────────

  async listExpenses(tenantId: string, userId: string, query: { status?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const where = query.status
        ? and(eq(expenses.tenantId, tenantId), eq(expenses.status, query.status))
        : eq(expenses.tenantId, tenantId);
      const rows = await tx
        .select({
          id: expenses.id,
          title: expenses.title,
          amount: expenses.amount,
          category: expenses.category,
          status: expenses.status,
          submittedAt: expenses.submittedAt,
          decidedAt: expenses.decidedAt,
          requesterFirstName: members.firstName,
          requesterLastName: members.lastName,
        })
        .from(expenses)
        .leftJoin(members, eq(members.id, expenses.requestedByMemberId))
        .where(where)
        .orderBy(desc(expenses.submittedAt))
        .limit(100);
      return { items: rows };
    }, userId);
  }

  async createExpense(tenantId: string, userId: string, input: { title: string; amount: string; category: string; notes?: string }) {
    const amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      // H14: the requester is resolved from the signed-in user, never from
      // the request body (a client-supplied requester would bypass the
      // self-approval guard on the decision step).
      const [actorMember] = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1);
      const [created] = await tx
        .insert(expenses)
        .values({
          tenantId,
          ...input,
          amount,
          requestedByMemberId: actorMember?.id ?? null,
          requestedByUserId: userId,
          status: 'submitted',
        })
        .returning();
      return created;
    }, userId);
  }

  /**
   * H14 (audit 1): the expense decision flow is complete and safe.
   *  - approved/rejected apply to SUBMITTED requests only;
   *  - paid applies to APPROVED requests only (the old single `status =
   *    'submitted'` guard made approved → paid impossible);
   *  - paying posts the ledger entry (debit expense account, credit cash);
   *  - the decision-maker is resolved from the signed-in user, never from
   *    the request body;
   *  - nobody approves or pays out their own request.
   */
  async decideExpense(tenantId: string, userId: string, expenseId: string, decision: 'approved' | 'rejected' | 'paid') {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [actorMember] = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1);
      const [expense] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!expense) throw new NotFoundException('Expense not found.');
      if (expense.requestedByUserId === userId || (expense.requestedByMemberId && expense.requestedByMemberId === actorMember?.id)) {
        throw new ForbiddenException('You cannot approve, reject or pay out your own expense request.');
      }

      if (decision === 'paid') {
        if (expense.status !== 'approved') {
          throw new ConflictException(
            `Only APPROVED expenses can be paid (current status: ${expense.status}).`,
          );
        }
        const debit = await firstAccountOfType(tx, tenantId, 'expense', '5000');
        const credit = await accountByCode(tx, tenantId, '1000');
        if (!debit || !credit) {
          throw new BadRequestException(
            'The chart of accounts needs an expense account and the cash account (1000) before expenses can be paid.',
          );
        }
        const ledger = await postSimpleEntry(tx, {
          tenantId,
          reference: 'EXPENSE',
          description: `Expense payment — ${expense.title}`,
          entryDate: new Date().toISOString().slice(0, 10),
          debitAccountId: debit.id,
          creditAccountId: credit.id,
          amount: expense.amount,
          debitMemo: expense.category,
          creditMemo: 'Cash payment',
        });
        const [updated] = await tx
          .update(expenses)
          .set({ status: 'paid', decidedAt: new Date(), decidedByMemberId: actorMember?.id ?? null, notes: `${expense.notes ?? ''}${expense.notes ? ' | ' : ''}ledger:${ledger.journalEntryId}`.slice(0, 500) })
          .where(and(eq(expenses.id, expenseId), eq(expenses.status, 'approved')))
          .returning();
        if (!updated) throw new ConflictException('Expense was no longer approved.');
        return updated;
      }

      if (expense.status !== 'submitted') {
        throw new ConflictException(
          `Only SUBMITTED expenses can be ${decision === 'approved' ? 'approved' : 'rejected'} (current status: ${expense.status}).`,
        );
      }
      const [updated] = await tx
        .update(expenses)
        .set({ status: decision, decidedAt: new Date(), decidedByMemberId: actorMember?.id ?? null })
        .where(and(eq(expenses.id, expenseId), eq(expenses.status, 'submitted')))
        .returning();
      if (!updated) throw new NotFoundException('Submitted expense not found.');
      return updated;
    }, userId);
  }

  /** Edit a SUBMITTED expense request only (approved/paid are immutable). */
  async updateExpense(
    tenantId: string,
    userId: string,
    expenseId: string,
    input: { title?: string; amount?: string; category?: string; notes?: string },
  ) {
    const patch: Record<string, unknown> = { ...input };
    if (input.amount !== undefined) patch.amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: expenses.id, status: expenses.status })
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!existing) throw new NotFoundException('Expense not found.');
      if (existing.status !== 'submitted') {
        throw new ConflictException(`Only submitted expenses can be edited (current status: ${existing.status}).`);
      }
      const [updated] = await tx
        .update(expenses)
        .set(patch)
        .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantId)))
        .returning();
      return updated;
    }, userId);
  }

  /** Delete a SUBMITTED expense request only. */
  async deleteExpense(tenantId: string, userId: string, expenseId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: expenses.id, status: expenses.status })
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!existing) throw new NotFoundException('Expense not found.');
      if (existing.status !== 'submitted') {
        throw new ConflictException(`Only submitted expenses can be deleted (current status: ${existing.status}).`);
      }
      await tx.delete(expenses).where(and(eq(expenses.id, expenseId), eq(expenses.tenantId, tenantId)));
      return { ok: true };
    }, userId);
  }

  // ── Bank ─────────────────────────────────────────────────────────────────

  async bankOverview(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const accountRows = await tx
        .select({
          id: bankAccounts.id,
          name: bankAccounts.name,
          bankName: bankAccounts.bankName,
          accountMask: bankAccounts.accountMask,
          currency: bankAccounts.currency,
          inflow: sql<string>`(SELECT coalesce(sum(bt.amount), 0) FROM bank_transactions bt WHERE bt.bank_account_id = ${bankAccounts.id} AND bt.direction = 'in')`,
          outflow: sql<string>`(SELECT coalesce(sum(bt.amount), 0) FROM bank_transactions bt WHERE bt.bank_account_id = ${bankAccounts.id} AND bt.direction = 'out')`,
        })
        .from(bankAccounts)
        .where(eq(bankAccounts.tenantId, tenantId));

      const unreconciled = await tx
        .select({ value: count() })
        .from(bankTransactions)
        .where(and(eq(bankTransactions.tenantId, tenantId), eq(bankTransactions.reconciled, false)));

      const recentTransactions = await tx
        .select()
        .from(bankTransactions)
        .where(eq(bankTransactions.tenantId, tenantId))
        .orderBy(desc(bankTransactions.transactionDate))
        .limit(20);

      return {
        accounts: accountRows,
        unreconciledCount: Number(unreconciled[0]?.value ?? 0),
        recentTransactions,
      };
    }, userId);
  }

  async addBankTransaction(
    tenantId: string,
    userId: string,
    input: { bankAccountId: string; transactionDate: string; direction: string; amount: string; reference?: string },
  ) {
    const amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(bankTransactions)
        .values({ tenantId, ...input, amount })
        .returning();
      return created;
    }, userId);
  }

  async reconcileTransaction(tenantId: string, userId: string, transactionId: string, reconciled: boolean) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(bankTransactions)
        .set({ reconciled })
        .where(and(eq(bankTransactions.id, transactionId), eq(bankTransactions.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Bank transaction not found.');
      return updated;
    }, userId);
  }

  async updateBankTransaction(
    tenantId: string,
    userId: string,
    transactionId: string,
    input: { transactionDate?: string; direction?: string; amount?: string; reference?: string },
  ) {
    const patch: Record<string, unknown> = { ...input };
    if (input.amount !== undefined) patch.amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: bankTransactions.id, reconciled: bankTransactions.reconciled })
        .from(bankTransactions)
        .where(and(eq(bankTransactions.id, transactionId), eq(bankTransactions.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!existing) throw new NotFoundException('Bank transaction not found.');
      if (existing.reconciled) {
        throw new ConflictException('Reconciled bank transactions cannot be edited. Unreconcile first.');
      }
      const [updated] = await tx
        .update(bankTransactions)
        .set(patch)
        .where(and(eq(bankTransactions.id, transactionId), eq(bankTransactions.tenantId, tenantId)))
        .returning();
      return updated;
    }, userId);
  }

  async deleteBankTransaction(tenantId: string, userId: string, transactionId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [existing] = await tx
        .select({ id: bankTransactions.id, reconciled: bankTransactions.reconciled })
        .from(bankTransactions)
        .where(and(eq(bankTransactions.id, transactionId), eq(bankTransactions.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!existing) throw new NotFoundException('Bank transaction not found.');
      if (existing.reconciled) {
        throw new ConflictException('Reconciled bank transactions cannot be deleted. Unreconcile first.');
      }
      await tx.delete(bankTransactions).where(and(eq(bankTransactions.id, transactionId), eq(bankTransactions.tenantId, tenantId)));
      return { ok: true };
    }, userId);
  }
}
