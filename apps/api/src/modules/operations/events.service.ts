import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, gte, sql } from 'drizzle-orm';
import {
  type Db,
  eventRegistrations,
  events,
  members,
  runAsTenant,
  volunteers,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { pageBounds } from '@church-connect/validation';

/** Events, registrations and volunteers. */
@Injectable()
export class EventsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(tenantId: string, userId: string, query: { scope?: string; page: number; pageSize: number }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const now = new Date();
      const where =
        query.scope === 'past'
          ? and(eq(events.tenantId, tenantId), sql`${events.startsAt} < now()`)
          : query.scope === 'upcoming'
            ? and(eq(events.tenantId, tenantId), gte(events.startsAt, now))
            : eq(events.tenantId, tenantId);

      const { limit, offset } = pageBounds(query);
      const rows = await tx
        .select({
          id: events.id,
          title: events.title,
          description: events.description,
          category: events.category,
          startsAt: events.startsAt,
          endsAt: events.endsAt,
          location: events.location,
          status: events.status,
          isPublic: events.isPublic,
          capacity: events.capacity,
          registrationCount: sql<number>`(SELECT count(*)::int FROM event_registrations er WHERE er.event_id = ${events.id} AND er.status = 'registered')`,
        })
        .from(events)
        .where(where)
        .orderBy(query.scope === 'past' ? sql`${events.startsAt} desc` : asc(events.startsAt))
        .limit(limit)
        .offset(offset);

      const [{ value: total }] = await tx.select({ value: count() }).from(events).where(where);
      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  async detail(tenantId: string, userId: string, eventId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [event] = await tx.select().from(events).where(eq(events.id, eventId)).limit(1);
      if (!event) throw new NotFoundException('Event not found.');
      const registrationRows = await tx
        .select({
          id: eventRegistrations.id,
          memberId: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          status: eventRegistrations.status,
          registeredAt: eventRegistrations.registeredAt,
        })
        .from(eventRegistrations)
        .innerJoin(members, eq(members.id, eventRegistrations.memberId))
        .where(eq(eventRegistrations.eventId, eventId));
      return { ...event, registrations: registrationRows };
    }, userId);
  }

  async create(
    tenantId: string,
    userId: string,
    input: {
      title: string; description?: string; category: string; startsAt: string; endsAt?: string;
      location?: string; branchId?: string; isPublic: boolean; capacity?: number;
    },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(events)
        .values({
          tenantId,
          title: input.title,
          description: input.description,
          category: input.category,
          startsAt: new Date(input.startsAt),
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          location: input.location,
          branchId: input.branchId,
          isPublic: input.isPublic,
          capacity: input.capacity,
          status: 'published',
        })
        .returning();
      return created;
    }, userId);
  }

  async updateStatus(tenantId: string, userId: string, eventId: string, status: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(events)
        .set({ status })
        .where(and(eq(events.id, eventId), eq(events.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Event not found.');
      return updated;
    }, userId);
  }

  async register(tenantId: string, userId: string, eventId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(eventRegistrations)
        .values({ tenantId, eventId, memberId })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already registered' };
    }, userId);
  }

  async cancelRegistration(tenantId: string, userId: string, eventId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx
        .update(eventRegistrations)
        .set({ status: 'cancelled' })
        .where(and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.memberId, memberId)));
      return { ok: true };
    }, userId);
  }

  // ── Volunteers ───────────────────────────────────────────────────────────

  async listVolunteers(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: volunteers.id,
          memberId: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          phone: members.phone,
          status: volunteers.status,
          skills: volunteers.skills,
          joinedAt: volunteers.joinedAt,
        })
        .from(volunteers)
        .innerJoin(members, eq(members.id, volunteers.memberId))
        .where(eq(volunteers.tenantId, tenantId))
        .orderBy(asc(members.firstName));
      return { items: rows };
    }, userId);
  }

  async createVolunteer(
    tenantId: string,
    userId: string,
    input: { memberId: string; ministryId?: string; skills?: string[]; notes?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(volunteers)
        .values({
          tenantId,
          memberId: input.memberId,
          ministryId: input.ministryId,
          skills: input.skills,
          notes: input.notes,
          joinedAt: new Date().toISOString().slice(0, 10),
        })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already a volunteer' };
    }, userId);
  }
}
