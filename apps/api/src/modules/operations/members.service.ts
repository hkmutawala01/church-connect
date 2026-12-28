import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import {
  type Db,
  type DbOrTx,
  branches,
  families,
  familyMembers,
  members,
  membershipEvents,
  ministryMembers,
  ministries,
  runAsTenant,
  tenantMembershipCounters,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { pageBounds } from '@church-connect/validation';

export interface MemberListItem {
  id: string;
  membershipNumber: string;
  firstName: string;
  lastName: string;
  status: string;
  phone: string | null;
  email: string | null;
  joinedAt: string | null;
  branchId: string | null;
  branchName: string | null;
}

/** Membership CRM service — every query runs inside the tenant context. */
@Injectable()
export class MembersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(
    tenantId: string,
    userId: string,
    query: { q?: string; status?: string; branchId?: string; page: number; pageSize: number },
    /** H5: the actor's own branch scope (from the signed-in role), when set. */
    actorBranchId?: string,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [];
      if (query.q) {
        const pattern = `%${query.q}%`;
        filters.push(
          or(
            ilike(members.firstName, pattern),
            ilike(members.lastName, pattern),
            ilike(members.membershipNumber, pattern),
            ilike(members.phone, pattern),
            ilike(members.email, pattern),
          ),
        );
      }
      if (query.status) filters.push(eq(members.status, query.status));
      // H5: a branch-scoped actor sees their own branch plus unassigned
      // members — never the other branches. The explicit filter is clamped
      // to the actor's scope (choosing another branch returns nothing).
      if (actorBranchId) {
        filters.push(or(eq(members.branchId, actorBranchId), isNull(members.branchId)));
      } else if (query.branchId) {
        filters.push(eq(members.branchId, query.branchId));
      }
      const where = filters.length > 0 ? and(...filters) : undefined;

      const { limit, offset } = pageBounds(query);
      const rows = await tx
        .select({
          id: members.id,
          membershipNumber: members.membershipNumber,
          firstName: members.firstName,
          lastName: members.lastName,
          status: members.status,
          phone: members.phone,
          email: members.email,
          joinedAt: members.joinedAt,
          photoUrl: members.photoUrl,
          branchId: members.branchId,
          branchName: branches.name,
        })
        .from(members)
        .leftJoin(branches, eq(branches.id, members.branchId))
        .where(where)
        .orderBy(asc(members.lastName), asc(members.firstName))
        .limit(limit)
        .offset(offset);

      const [{ value: total }] = await tx
        .select({ value: count() })
        .from(members)
        .where(where);

      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  async detail(tenantId: string, userId: string, memberId: string, actorBranchId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [member] = await tx
        .select({
          member: members,
          branchName: branches.name,
        })
        .from(members)
        .leftJoin(branches, eq(branches.id, members.branchId))
        .where(and(
          eq(members.id, memberId),
          eq(members.tenantId, tenantId),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ))
        .limit(1);
      if (!member) throw new NotFoundException('Member not found.');

      const familyRows = await tx
        .select({
          familyId: families.id,
          familyName: families.familyName,
          relationship: familyMembers.relationship,
        })
        .from(familyMembers)
        .innerJoin(families, eq(families.id, familyMembers.familyId))
        .where(eq(familyMembers.memberId, memberId));

      const ministryRows = await tx
        .select({
          id: ministries.id,
          name: ministries.name,
          role: ministryMembers.role,
        })
        .from(ministryMembers)
        .innerJoin(ministries, eq(ministries.id, ministryMembers.ministryId))
        .where(eq(ministryMembers.memberId, memberId));

      const timeline = await tx
        .select()
        .from(membershipEvents)
        .where(eq(membershipEvents.memberId, memberId))
        .orderBy(desc(membershipEvents.eventDate));

      return {
        ...member.member,
        branchName: member.branchName,
        families: familyRows,
        ministries: ministryRows,
        timeline,
      };
    }, userId);
  }

  async create(
    tenantId: string,
    userId: string,
    input: {
      firstName: string; lastName: string; gender?: string; phone?: string; email?: string;
      address?: string; branchId?: string; status: string; joinedAt?: string; notes?: string;
    },
    actorBranchId?: string,
  ) {
    if (actorBranchId && input.branchId && input.branchId !== actorBranchId) {
      throw new ForbiddenException('You can only add members to your assigned branch.');
    }
    return runAsTenant(this.db, tenantId, async (tx) => {
      const nextNumber = await nextMembershipNumber(tx, tenantId);
      const [created] = await tx
        .insert(members)
        .values({
          tenantId,
          branchId: actorBranchId ?? input.branchId,
          membershipNumber: nextNumber,
          firstName: input.firstName,
          lastName: input.lastName,
          gender: input.gender,
          phone: input.phone,
          email: input.email,
          address: input.address,
          status: input.status,
          joinedAt: input.joinedAt ?? new Date().toISOString().slice(0, 10),
          notes: input.notes,
        })
        .returning();

      await tx.insert(membershipEvents).values({
        tenantId,
        memberId: created.id,
        eventType: input.status === 'visitor' ? 'first_visit' : 'joined',
        eventDate: created.joinedAt ?? new Date().toISOString().slice(0, 10),
        notes: 'Created via administration portal.',
      });
      return created;
    }, userId);
  }

  async update(
    tenantId: string,
    userId: string,
    memberId: string,
    input: Partial<{ firstName: string; lastName: string; gender: string; phone: string; email: string; address: string; branchId: string; status: string; joinedAt: string; notes: string }>,
    actorBranchId?: string,
  ) {
    if (actorBranchId && input.branchId && input.branchId !== actorBranchId) {
      throw new ForbiddenException('You can only move members into your assigned branch.');
    }
    return runAsTenant(this.db, tenantId, async (tx) => {
      const branchFilter = actorBranchId
        ? and(eq(members.id, memberId), eq(members.tenantId, tenantId), or(eq(members.branchId, actorBranchId), isNull(members.branchId)))
        : and(eq(members.id, memberId), eq(members.tenantId, tenantId));
      const [updated] = await tx
        .update(members)
        .set({ ...input, ...(actorBranchId && !input.branchId ? { branchId: actorBranchId } : {}), updatedAt: new Date() })
        .where(branchFilter)
        .returning();
      if (!updated) throw new NotFoundException('Member not found.');
      return updated;
    }, userId);
  }

  /**
   * Soft-archive a member (status → 'inactive') so financial, receipt,
   * attendance and pastoral history remain intact. Hard deletion is
   * reserved for GDPR/DPA erasure workflows (staff/data-requests/:id/erase).
   */
  async archive(tenantId: string, userId: string, memberId: string, actorBranchId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const branchFilter = actorBranchId
        ? and(eq(members.id, memberId), eq(members.tenantId, tenantId), or(eq(members.branchId, actorBranchId), isNull(members.branchId)))
        : and(eq(members.id, memberId), eq(members.tenantId, tenantId));
      const [updated] = await tx
        .update(members)
        .set({ status: 'inactive', updatedAt: new Date() })
        .where(branchFilter)
        .returning();
      if (!updated) throw new NotFoundException('Member not found.');

      await tx.insert(membershipEvents).values({
        tenantId,
        memberId: updated.id,
        eventType: 'status_changed',
        eventDate: new Date().toISOString().slice(0, 10),
        notes: 'Member archived (set to inactive) via administration portal.',
      });
      return updated;
    }, userId);
  }
}

/** Sequential, tenant-scoped membership numbers (CC-0001 style, race-safe). */
export async function nextMembershipNumber(tx: Parameters<Parameters<typeof runAsTenant>[2]>[0], tenantId: string): Promise<string> {
  // H19 (audit 1): numbers must never come from a COUNT of current rows —
  // converting a visitor lowers the count and the next number is REUSED
  // (a unique-violation loop that permanently breaks registration). The
  // counter row is bumped ATOMICALLY (INSERT … ON CONFLICT UPDATE).
  const { sql } = await import('drizzle-orm');
  const [counter] = await tx
    .insert(tenantMembershipCounters)
    .values({ tenantId, lastMemberNumber: 1 })
    .onConflictDoUpdate({
      target: tenantMembershipCounters.tenantId,
      set: { lastMemberNumber: sql`${tenantMembershipCounters.lastMemberNumber} + 1` },
    })
    .returning({ n: tenantMembershipCounters.lastMemberNumber });
  const n = counter?.n ?? 1;
  return `CC-${String(n).padStart(4, '0')}`;
}

export { sql };
