import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  members,
  pastoralCaseNotes,
  pastoralCases,
  pastoralVisits,
  prayerRequests,
  runAsTenant,
  welfareAssessments,
  welfareCases,
  welfareDisbursements,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { decryptContent, encryptContent } from '@church-connect/auth';
import { accountByCode, firstAccountOfType, postSimpleEntry } from '../finance/donation-ledger';
import { toMinorUnits, fromMinorUnits } from '@church-connect/validation';

/**
 * Pastoral care: prayer requests, confidential cases (AES-256-GCM notes),
 * visits and welfare workflows. Every read/write runs inside the tenant
 * context; confidential content is encrypted before it reaches the DB.
 */
@Injectable()
export class CareService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private get encryptionKey(): string {
    return process.env.ENCRYPTION_KEY!;
  }

  // ── Prayer ───────────────────────────────────────────────────────────────

  async listPrayers(tenantId: string, userId: string, query: { status?: string; visibility?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(prayerRequests.tenantId, tenantId)];
      if (query.status) filters.push(eq(prayerRequests.status, query.status));
      if (query.visibility) filters.push(eq(prayerRequests.visibility, query.visibility));
      const rows = await tx
        .select({
          id: prayerRequests.id,
          title: prayerRequests.title,
          content: prayerRequests.content,
          visibility: prayerRequests.visibility,
          isAnonymous: prayerRequests.isAnonymous,
          status: prayerRequests.status,
          prayedForCount: prayerRequests.prayedForCount,
          createdAt: prayerRequests.createdAt,
          submitterFirstName: members.firstName,
          submitterLastName: members.lastName,
        })
        .from(prayerRequests)
        .leftJoin(members, eq(members.id, prayerRequests.submittedByMemberId))
        .where(and(...filters))
        .orderBy(desc(prayerRequests.createdAt))
        .limit(100);
      return {
        items: rows.map((row) => ({
          ...row,
          // Anonymity is honoured even for pastoral staff in list views.
          submitterFirstName: row.isAnonymous ? null : row.submitterFirstName,
          submitterLastName: row.isAnonymous ? null : row.submitterLastName,
        })),
      };
    }, userId);
  }

  async createPrayer(
    tenantId: string,
    userId: string,
    input: { title: string; content: string; visibility?: string; isAnonymous?: boolean; submittedByMemberId?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(prayerRequests)
        .values({
          tenantId,
          title: input.title,
          content: input.content,
          visibility: input.visibility ?? 'members',
          isAnonymous: input.isAnonymous ?? false,
          submittedByMemberId: input.submittedByMemberId,
        })
        .returning();
      return created;
    }, userId);
  }

  async updatePrayer(tenantId: string, userId: string, id: string, patch: { status?: string; assignedToMemberId?: string | null; prayedFor?: boolean }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const set: Record<string, unknown> = {};
      if (patch.status) set.status = patch.status;
      if (patch.assignedToMemberId !== undefined) set.assignedToMemberId = patch.assignedToMemberId;
      if (patch.prayedFor) set.prayedForCount = sql`${prayerRequests.prayedForCount} + 1`;
      const [updated] = await tx
        .update(prayerRequests)
        .set(set)
        .where(and(eq(prayerRequests.id, id), eq(prayerRequests.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Prayer request not found.');
      return updated;
    }, userId);
  }

  async deletePrayer(tenantId: string, userId: string, id: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(prayerRequests)
        .where(and(eq(prayerRequests.id, id), eq(prayerRequests.tenantId, tenantId)))
        .returning({ id: prayerRequests.id });
      if (!deleted) throw new NotFoundException('Prayer request not found.');
      return { ok: true };
    }, userId);
  }

  // ── Pastoral cases ───────────────────────────────────────────────────────

  async listCases(tenantId: string, userId: string, query: { status?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(pastoralCases.tenantId, tenantId)];
      if (query.status) filters.push(eq(pastoralCases.status, query.status));
      const rows = await tx
        .select({
          id: pastoralCases.id,
          title: pastoralCases.title,
          category: pastoralCases.category,
          status: pastoralCases.status,
          summary: pastoralCases.summary,
          openedAt: pastoralCases.openedAt,
          closedAt: pastoralCases.closedAt,
          memberFirstName: members.firstName,
          memberLastName: members.lastName,
          pastorFirstName: sql<string | null>`(SELECT m2.first_name FROM members m2 WHERE m2.id = pastoral_cases.assigned_pastor_member_id)`,
          pastorLastName: sql<string | null>`(SELECT m2.last_name FROM members m2 WHERE m2.id = pastoral_cases.assigned_pastor_member_id)`,
          noteCount: sql<number>`(SELECT count(*)::int FROM pastoral_case_notes pcn WHERE pcn.case_id = pastoral_cases.id)`,
        })
        .from(pastoralCases)
        .innerJoin(members, eq(members.id, pastoralCases.memberMemberId))
        .where(and(...filters))
        .orderBy(desc(pastoralCases.openedAt));
      return { items: rows };
    }, userId);
  }

  async caseDetail(tenantId: string, userId: string, caseId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({
          id: pastoralCases.id,
          title: pastoralCases.title,
          category: pastoralCases.category,
          status: pastoralCases.status,
          summary: pastoralCases.summary,
          openedAt: pastoralCases.openedAt,
          closedAt: pastoralCases.closedAt,
          memberFirstName: members.firstName,
          memberLastName: members.lastName,
        })
        .from(pastoralCases)
        .innerJoin(members, eq(members.id, pastoralCases.memberMemberId))
        .where(eq(pastoralCases.id, caseId))
        .limit(1);
      if (!row) throw new NotFoundException('Case not found.');

      const noteRows = await tx
        .select({
          id: pastoralCaseNotes.id,
          encryptedContent: pastoralCaseNotes.encryptedContent,
          createdAt: pastoralCaseNotes.createdAt,
          authorFirstName: members.firstName,
          authorLastName: members.lastName,
        })
        .from(pastoralCaseNotes)
        .leftJoin(members, eq(members.id, pastoralCaseNotes.authorMemberId))
        .where(eq(pastoralCaseNotes.caseId, caseId))
        .orderBy(desc(pastoralCaseNotes.createdAt));

      const visitRows = await tx
        .select()
        .from(pastoralVisits)
        .where(eq(pastoralVisits.caseId, caseId))
        .orderBy(desc(pastoralVisits.scheduledAt));

      return {
        ...row,
        // Notes are decrypted only here, for explicitly authorised readers.
        notes: noteRows.map((note) => ({
          id: note.id,
          createdAt: note.createdAt,
          author: note.authorFirstName ? `${note.authorFirstName} ${note.authorLastName ?? ''}` : 'Unknown',
          content: decryptContent(note.encryptedContent, this.encryptionKey),
        })),
        visits: visitRows,
      };
    }, userId);
  }

  async createCase(
    tenantId: string,
    userId: string,
    input: { memberMemberId: string; assignedPastorMemberId?: string; title: string; category?: string; summary?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(pastoralCases)
        .values({ tenantId, ...input, status: 'open' })
        .returning();
      return created;
    }, userId);
  }

  async updateCase(tenantId: string, userId: string, caseId: string, patch: { status?: string; assignedPastorMemberId?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const set: Record<string, unknown> = {};
      if (patch.status) {
        set.status = patch.status;
        set.closedAt = patch.status === 'closed' ? new Date() : null;
      }
      if (patch.assignedPastorMemberId) set.assignedPastorMemberId = patch.assignedPastorMemberId;
      const [updated] = await tx
        .update(pastoralCases)
        .set(set)
        .where(and(eq(pastoralCases.id, caseId), eq(pastoralCases.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Case not found.');
      return updated;
    }, userId);
  }

  /** Add a confidential note — encrypted BEFORE it reaches the database. */
  async addCaseNote(tenantId: string, userId: string, caseId: string, content: string, authorMemberId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(pastoralCaseNotes)
        .values({
          tenantId,
          caseId,
          authorMemberId: authorMemberId ?? null,
          encryptedContent: encryptContent(content, this.encryptionKey),
        })
        .returning({ id: pastoralCaseNotes.id, createdAt: pastoralCaseNotes.createdAt });
      return { ...created, content };
    }, userId);
  }

  async scheduleVisit(
    tenantId: string,
    userId: string,
    input: { caseId?: string; memberId: string; visitType: string; scheduledAt: string; notes?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(pastoralVisits)
        .values({ tenantId, ...input, scheduledAt: new Date(input.scheduledAt) })
        .returning();
      return created;
    }, userId);
  }

  async completeVisit(tenantId: string, userId: string, visitId: string, notes?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(pastoralVisits)
        .set({ completedAt: new Date(), notes: notes ?? undefined })
        .where(and(eq(pastoralVisits.id, visitId), eq(pastoralVisits.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Visit not found.');
      return updated;
    }, userId);
  }

  async updateVisit(
    tenantId: string,
    userId: string,
    visitId: string,
    input: { visitType?: string; scheduledAt?: string; notes?: string },
  ) {
    const patch: Record<string, unknown> = {};
    if (input.visitType !== undefined) patch.visitType = input.visitType;
    if (input.scheduledAt !== undefined) patch.scheduledAt = new Date(input.scheduledAt);
    if (input.notes !== undefined) patch.notes = input.notes;
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(pastoralVisits)
        .set(patch)
        .where(and(eq(pastoralVisits.id, visitId), eq(pastoralVisits.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Visit not found.');
      return updated;
    }, userId);
  }

  async deleteVisit(tenantId: string, userId: string, visitId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(pastoralVisits)
        .where(and(eq(pastoralVisits.id, visitId), eq(pastoralVisits.tenantId, tenantId)))
        .returning({ id: pastoralVisits.id });
      if (!deleted) throw new NotFoundException('Visit not found.');
      return { ok: true };
    }, userId);
  }

  async upcomingVisits(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: pastoralVisits.id,
          visitType: pastoralVisits.visitType,
          scheduledAt: pastoralVisits.scheduledAt,
          completedAt: pastoralVisits.completedAt,
          notes: pastoralVisits.notes,
          memberFirstName: members.firstName,
          memberLastName: members.lastName,
        })
        .from(pastoralVisits)
        .innerJoin(members, eq(members.id, pastoralVisits.memberId))
        .orderBy(desc(pastoralVisits.scheduledAt))
        .limit(30);
      return { items: rows };
    }, userId);
  }

  // ── Welfare ──────────────────────────────────────────────────────────────

  async listWelfare(tenantId: string, userId: string, query: { status?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(welfareCases.tenantId, tenantId)];
      if (query.status) filters.push(eq(welfareCases.status, query.status));
      const rows = await tx
        .select({
          id: welfareCases.id,
          caseType: welfareCases.caseType,
          status: welfareCases.status,
          description: welfareCases.description,
          requestedAmount: welfareCases.requestedAmount,
          openedAt: welfareCases.openedAt,
          memberFirstName: members.firstName,
          memberLastName: members.lastName,
          needsLevel: sql<string | null>`(SELECT wa.needs_level FROM welfare_assessments wa WHERE wa.case_id = welfare_cases.id ORDER BY wa.assessed_at DESC LIMIT 1)`,
          disbursedTotal: sql<string>`(SELECT coalesce(sum(wd.amount), 0) FROM welfare_disbursements wd WHERE wd.case_id = welfare_cases.id)`,
        })
        .from(welfareCases)
        .innerJoin(members, eq(members.id, welfareCases.memberId))
        .where(and(...filters))
        .orderBy(desc(welfareCases.openedAt));
      return { items: rows };
    }, userId);
  }

  async createWelfareCase(
    tenantId: string,
    userId: string,
    input: { memberId: string; caseType: string; description?: string; requestedAmount?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(welfareCases)
        .values({
          tenantId,
          memberId: input.memberId,
          caseType: input.caseType,
          description: input.description,
          requestedAmount: input.requestedAmount,
        })
        .returning();
      return created;
    }, userId);
  }

  async updateWelfareCase(
    tenantId: string,
    userId: string,
    caseId: string,
    input: { status?: string; description?: string; requestedAmount?: string },
  ) {
    const patch: Record<string, unknown> = {};
    if (input.status !== undefined) patch.status = input.status;
    if (input.description !== undefined) patch.description = input.description;
    if (input.requestedAmount !== undefined) patch.requestedAmount = fromMinorUnits(toMinorUnits(input.requestedAmount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(welfareCases)
        .set(patch)
        .where(and(eq(welfareCases.id, caseId), eq(welfareCases.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Welfare case not found.');
      return updated;
    }, userId);
  }

  async assessWelfare(
    tenantId: string,
    userId: string,
    caseId: string,
    input: { needsLevel: string; notes?: string; assessorMemberId?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(welfareAssessments)
        .values({ tenantId, caseId, ...input })
        .returning();
      return created;
    }, userId);
  }

  /**
   * H15 (audit 1): welfare disbursements are CHECKED, LEDGERED and
   * attributable.
   *  - the case must be ACTIVE (open/in_progress) — not resolved or closed;
   *  - cumulative disbursements never exceed the case's requested amount;
   *  - the disburser is resolved from the signed-in user (the old
   *    client-supplied approvedByMemberId is gone);
   *  - every disbursement posts a balanced ledger entry (debit the welfare
   *    expense account 5020, credit cash) — the money is visible in the books.
   */
  async disburseWelfare(
    tenantId: string,
    userId: string,
    caseId: string,
    input: { amount: string; method?: string; notes?: string },
  ) {
    const amount = fromMinorUnits(toMinorUnits(input.amount));
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [actorMember] = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1);

      const [welfareCase] = await tx
        .select({ id: welfareCases.id, status: welfareCases.status, requestedAmount: welfareCases.requestedAmount })
        .from(welfareCases)
        .where(and(eq(welfareCases.id, caseId), eq(welfareCases.tenantId, tenantId)))
        .limit(1)
        .for('update');
      if (!welfareCase) throw new NotFoundException('Welfare case not found.');
      if (welfareCase.status === 'resolved' || welfareCase.status === 'closed') {
        throw new ConflictException(
          `This welfare case is ${welfareCase.status} — disbursements require an active case.`,
        );
      }

      const alreadyRow = await tx
        .select({ total: sql<string>`coalesce(sum(${welfareDisbursements.amount}), 0)` })
        .from(welfareDisbursements)
        .where(and(eq(welfareDisbursements.tenantId, tenantId), eq(welfareDisbursements.caseId, caseId)));
      const already = toMinorUnits(alreadyRow[0]?.total ?? '0');
      if (!welfareCase.requestedAmount) {
        throw new BadRequestException('Set a requested amount on this welfare case before disbursing funds.');
      }
      const limit = toMinorUnits(welfareCase.requestedAmount);
      if (already + toMinorUnits(amount) > limit) {
        throw new BadRequestException(
          `Disbursement rejected: the case requested ${fromMinorUnits(limit)}, and ${fromMinorUnits(already)} has already been disbursed.`,
        );
      }

      const debit = await firstAccountOfType(tx, tenantId, 'expense', '5020');
      const credit = await accountByCode(tx, tenantId, '1000');
      if (!debit || !credit) {
        throw new BadRequestException(
          'The chart of accounts needs the welfare expense account (5020) and cash (1000) before disbursements can be posted.',
        );
      }

      const [created] = await tx
        .insert(welfareDisbursements)
        .values({
          tenantId,
          caseId,
          amount,
          method: input.method ?? 'cash',
          approvedByMemberId: actorMember?.id ?? null,
          approvedAt: new Date(),
          notes: input.notes,
        })
        .returning();

      await postSimpleEntry(tx, {
        tenantId,
        reference: 'WELFARE',
        description: `Welfare disbursement — case ${caseId}`,
        entryDate: new Date().toISOString().slice(0, 10),
        debitAccountId: debit.id,
        creditAccountId: credit.id,
        amount,
        debitMemo: 'Welfare disbursement',
        creditMemo: input.method ?? 'cash',
      });
      await tx
        .update(welfareCases)
        .set({ status: 'assisted' })
        .where(eq(welfareCases.id, caseId));
      return created;
    }, userId);
  }
}
