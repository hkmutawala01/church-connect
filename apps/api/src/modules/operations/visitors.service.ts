import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, isNull, or, sql } from 'drizzle-orm';
import {
  type Db,
  followupActivities,
  members,
  membershipEvents,
  runAsTenant,
  visitorFollowups,
  visitorRecords,
  services,
  tenantMembershipCounters,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { pageBounds } from '@church-connect/validation';

/** Visitor & newcomer management: visits, follow-ups, activities. */
@Injectable()
export class VisitorsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Visitors with their latest visit and open follow-up state. */
  async list(
    tenantId: string,
    userId: string,
    query: { page: number; pageSize: number },
    /** H5: the actor's own branch scope, when their role is branch-bound. */
    actorBranchId?: string,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const { limit, offset } = pageBounds(query);
      const rows = await tx
        .select({
          memberId: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          phone: members.phone,
          email: members.email,
          status: members.status,
          lastVisit: sql<string | null>`(SELECT max(vr.visit_date)::text FROM visitor_records vr WHERE vr.member_id = members.id)`,
          visitCount: sql<number>`(SELECT count(*)::int FROM visitor_records vr WHERE vr.member_id = members.id)`,
          pendingFollowup: sql<number>`(SELECT count(*)::int FROM visitor_followups vf WHERE vf.visitor_member_id = members.id AND vf.status = 'pending')`,
        })
        .from(members)
        // H5: branch-scoped actors see their own branch plus unassigned.
        .where(
          and(
            eq(members.tenantId, tenantId),
            eq(members.status, 'visitor'),
            ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
          ),
        )
        .orderBy(desc(members.createdAt))
        .limit(limit)
        .offset(offset);

      const [{ value: total }] = await tx
        .select({ value: count() })
        .from(members)
        .where(and(
          eq(members.tenantId, tenantId),
          eq(members.status, 'visitor'),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ));

      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  /** Record a visit: creates the visitor member record (if new) + visit row. */
  async recordVisit(
    tenantId: string,
    userId: string,
    input: {
      firstName: string; lastName: string; gender?: string; phone?: string; email?: string;
      visitDate: string; serviceId?: string; source?: string; notes?: string;
    },
    actorBranchId?: string,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      if (actorBranchId && input.serviceId) {
        const [service] = await tx.select({ id: services.id }).from(services).where(and(
          eq(services.id, input.serviceId),
          eq(services.tenantId, tenantId),
          or(eq(services.branchId, actorBranchId), isNull(services.branchId)),
        )).limit(1);
        if (!service) throw new NotFoundException('Service not found in your branch.');
      }
      const nextNumber = await nextVisitorNumber(tx, tenantId);
      const [visitor] = await tx
        .insert(members)
        .values({
          tenantId,
          branchId: actorBranchId,
          membershipNumber: nextNumber,
          firstName: input.firstName,
          lastName: input.lastName,
          gender: input.gender,
          phone: input.phone,
          email: input.email,
          status: 'visitor',
          joinedAt: input.visitDate,
          notes: input.notes,
        })
        .returning();

      const [visit] = await tx
        .insert(visitorRecords)
        .values({
          tenantId,
          memberId: visitor.id,
          visitDate: input.visitDate,
          serviceId: input.serviceId,
          source: input.source,
          notes: input.notes,
        })
        .returning();

      // Default follow-up task: due within 3 days, unassigned.
      const [followup] = await tx
        .insert(visitorFollowups)
        .values({
          tenantId,
          visitorMemberId: visitor.id,
          status: 'pending',
          dueAt: addDays(input.visitDate, 3),
          notes: 'Welcome call / message within 3 days.',
        })
        .returning();

      return { visitor, visit, followup };
    }, userId);
  }

  async followups(
    tenantId: string,
    userId: string,
    query: { page: number; pageSize: number; status?: string },
    actorBranchId?: string,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const where = and(
        eq(visitorFollowups.tenantId, tenantId),
        ...(query.status ? [eq(visitorFollowups.status, query.status)] : []),
        ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
      );
      const { limit, offset } = pageBounds(query);
      const rows = await tx
        .select({
          id: visitorFollowups.id,
          status: visitorFollowups.status,
          dueAt: visitorFollowups.dueAt,
          notes: visitorFollowups.notes,
          completedAt: visitorFollowups.completedAt,
          visitorFirstName: members.firstName,
          visitorLastName: members.lastName,
          visitorPhone: members.phone,
          visitorMemberId: members.id,
        })
        .from(visitorFollowups)
        .innerJoin(members, eq(members.id, visitorFollowups.visitorMemberId))
        .where(where)
        .orderBy(visitorFollowups.status, visitorFollowups.dueAt)
        .limit(limit)
        .offset(offset);

      const [{ value: total }] = await tx
        .select({ value: count() })
        .from(visitorFollowups)
        .innerJoin(members, eq(members.id, visitorFollowups.visitorMemberId))
        .where(where);

      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  async createFollowup(
    tenantId: string,
    userId: string,
    input: { visitorMemberId: string; assignedToMemberId?: string; dueAt?: string; notes?: string },
    actorBranchId?: string,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [visitor] = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(
          eq(members.id, input.visitorMemberId),
          eq(members.tenantId, tenantId),
          eq(members.status, 'visitor'),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ))
        .limit(1);
      if (!visitor) throw new NotFoundException('Visitor not found.');
      if (actorBranchId && input.assignedToMemberId) {
        const [assignee] = await tx.select({ id: members.id }).from(members).where(and(
          eq(members.id, input.assignedToMemberId),
          eq(members.tenantId, tenantId),
          or(eq(members.branchId, actorBranchId), isNull(members.branchId)),
        )).limit(1);
        if (!assignee) throw new NotFoundException('Assignee not found in your branch.');
      }
      const [created] = await tx
        .insert(visitorFollowups)
        .values({
          tenantId,
          visitorMemberId: input.visitorMemberId,
          assignedToMemberId: input.assignedToMemberId,
          dueAt: input.dueAt ?? addDays(new Date().toISOString().slice(0, 10), 3),
          notes: input.notes,
        })
        .returning();
      return created;
    }, userId);
  }

  /** Complete a follow-up and record the activity (audit-friendly). */
  async completeFollowup(tenantId: string, userId: string, followupId: string, notes?: string, actorBranchId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [accessible] = await tx
        .select({ id: visitorFollowups.id })
        .from(visitorFollowups)
        .innerJoin(members, eq(members.id, visitorFollowups.visitorMemberId))
        .where(and(
          eq(visitorFollowups.id, followupId),
          eq(visitorFollowups.tenantId, tenantId),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ))
        .limit(1)
        .for('update');
      if (!accessible) throw new NotFoundException('Follow-up not found.');
      const [updated] = await tx
        .update(visitorFollowups)
        .set({ status: 'completed', completedAt: new Date() })
        .where(and(eq(visitorFollowups.id, followupId), eq(visitorFollowups.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Follow-up not found.');
      await tx.insert(followupActivities).values({
        tenantId,
        followupId,
        activityType: 'completion',
        notes: notes ?? 'Follow-up completed.',
      });
      return updated;
    }, userId);
  }

  async updateVisitor(
    tenantId: string,
    userId: string,
    visitorMemberId: string,
    input: Partial<{ firstName: string; lastName: string; gender: string; phone: string; email: string; notes: string }>,
    actorBranchId?: string,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(members)
        .set({ ...input, updatedAt: new Date() })
        .where(and(
          eq(members.id, visitorMemberId),
          eq(members.tenantId, tenantId),
          eq(members.status, 'visitor'),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ))
        .returning();
      if (!updated) throw new NotFoundException('Visitor not found.');
      return updated;
    }, userId);
  }

  /** Convert a visitor into a full member (preserves history & timeline). */
  async convertToMember(tenantId: string, userId: string, visitorMemberId: string, actorBranchId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(members)
        .set({ status: 'member', updatedAt: new Date() })
        .where(and(
          eq(members.id, visitorMemberId),
          eq(members.tenantId, tenantId),
          eq(members.status, 'visitor'),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ))
        .returning();
      if (!updated) throw new NotFoundException('Visitor not found.');
      await tx.insert(membershipEvents).values({
        tenantId,
        memberId: updated.id,
        eventType: 'status_changed',
        eventDate: new Date().toISOString().slice(0, 10),
        notes: 'Converted from visitor to full member.',
      });
      return updated;
    }, userId);
  }

  async deleteFollowup(tenantId: string, userId: string, followupId: string, actorBranchId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [accessible] = await tx
        .select({ id: visitorFollowups.id })
        .from(visitorFollowups)
        .innerJoin(members, eq(members.id, visitorFollowups.visitorMemberId))
        .where(and(
          eq(visitorFollowups.id, followupId),
          eq(visitorFollowups.tenantId, tenantId),
          ...(actorBranchId ? [or(eq(members.branchId, actorBranchId), isNull(members.branchId))] : []),
        ))
        .limit(1);
      if (!accessible) throw new NotFoundException('Follow-up not found.');
      await tx.delete(followupActivities).where(and(eq(followupActivities.followupId, followupId), eq(followupActivities.tenantId, tenantId)));
      await tx.delete(visitorFollowups).where(and(eq(visitorFollowups.id, followupId), eq(visitorFollowups.tenantId, tenantId)));
      return { ok: true };
    }, userId);
  }

  async services(tenantId: string, userId: string, actorBranchId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      return tx
        .select({ id: services.id, name: services.name })
        .from(services)
        .where(and(
          eq(services.isActive, true),
          ...(actorBranchId ? [or(eq(services.branchId, actorBranchId), isNull(services.branchId))] : []),
        ));
    }, userId);
  }
}

export async function nextVisitorNumber(tx: Parameters<Parameters<typeof runAsTenant>[2]>[0], tenantId: string): Promise<string> {
  // H19 (audit 1): numbers must never come from a COUNT of current rows —
  // converting a visitor lowers the count and the next number is REUSED
  // (a unique-violation loop that permanently breaks registration). The
  // counter row is bumped ATOMICALLY (INSERT … ON CONFLICT UPDATE).
  const { sql } = await import('drizzle-orm');
  const [counter] = await tx
    .insert(tenantMembershipCounters)
    .values({ tenantId, lastVisitorNumber: 1 })
    .onConflictDoUpdate({
      target: tenantMembershipCounters.tenantId,
      set: { lastVisitorNumber: sql`${tenantMembershipCounters.lastVisitorNumber} + 1` },
    })
    .returning({ n: tenantMembershipCounters.lastVisitorNumber });
  const n = counter?.n ?? 1;
  return `CC-V${String(n).padStart(4, '0')}`;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
