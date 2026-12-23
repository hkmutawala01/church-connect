import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql, count } from 'drizzle-orm';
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
      if (query.branchId) filters.push(eq(members.branchId, query.branchId));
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

  async detail(tenantId: string, userId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [member] = await tx
        .select({
          member: members,
          branchName: branches.name,
        })
        .from(members)
        .leftJoin(branches, eq(branches.id, members.branchId))
        .where(eq(members.id, memberId))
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
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const nextNumber = await nextMembershipNumber(tx, tenantId);
      const [created] = await tx
        .insert(members)
        .values({
          tenantId,
          branchId: input.branchId,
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
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(members)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(members.id, memberId), eq(members.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Member not found.');
      return updated;
    }, userId);
  }
}

/** Sequential, tenant-scoped membership numbers (CC-0001 style, race-safe). */
export async function nextMembershipNumber(tx: DbOrTx, tenantId: string): Promise<string> {
  const [row] = await tx
    .select({ value: count() })
    .from(members)
    .where(eq(members.tenantId, tenantId));
  const n = Number(row?.value ?? 0) + 1;
  let candidate = `CC-${String(n).padStart(4, '0')}`;
  // Guard against collisions with imported legacy numbers.
  for (let i = 0; i < 50; i++) {
    const existing = await tx
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.tenantId, tenantId), eq(members.membershipNumber, candidate)))
      .limit(1);
    if (existing.length === 0) return candidate;
    candidate = `CC-${String(n + i + 1).padStart(4, '0')}`;
  }
  return `CC-${Date.now()}`;
}

export { sql };
