import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, gte, sql } from 'drizzle-orm';
import {
  type Db,
  eventRegistrations,
  events,
  members,
  runAsTenant,
  volunteers,
  volunteerShifts,
  volunteerAssignments,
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
          registrationCount: sql<number>`(SELECT count(*)::int FROM event_registrations er WHERE er.event_id = events.id AND er.status = 'registered')`,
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

  async updateEvent(
    tenantId: string,
    userId: string,
    eventId: string,
    input: Partial<{
      title: string;
      description: string;
      category: string;
      startsAt: string;
      endsAt: string;
      location: string;
      branchId: string;
      isPublic: boolean;
      capacity: number;
      status: string;
    }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const patch: Record<string, unknown> = { ...input };
      if (input.startsAt) patch.startsAt = new Date(input.startsAt);
      if (input.endsAt) patch.endsAt = new Date(input.endsAt);
      const [updated] = await tx
        .update(events)
        .set(patch)
        .where(and(eq(events.id, eventId), eq(events.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Event not found.');
      return updated;
    }, userId);
  }

  async deleteEvent(tenantId: string, userId: string, eventId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(eventRegistrations).where(and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(events)
        .where(and(eq(events.id, eventId), eq(events.tenantId, tenantId)))
        .returning({ id: events.id });
      if (!deleted) throw new NotFoundException('Event not found.');
      return { ok: true };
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

  // ── Volunteer shift scheduling ─────────────────────────────────────────

  /** Upcoming (or recent) shifts with event title and assigned volunteers. */
  async listShifts(tenantId: string, userId: string, scope: 'upcoming' | 'past' = 'upcoming') {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: volunteerShifts.id,
          eventId: volunteerShifts.eventId,
          eventTitle: events.title,
          name: volunteerShifts.name,
          startsAt: volunteerShifts.startsAt,
          endsAt: volunteerShifts.endsAt,
          capacity: volunteerShifts.capacity,
          assigned: sql<number>`(SELECT count(*)::int FROM volunteer_assignments va WHERE va.shift_id = volunteer_shifts.id AND va.status <> 'declined')`,
          assignedVolunteers: sql<string | null>`(
            SELECT string_agg(m.first_name || ' ' || m.last_name, ', ')
              FROM volunteer_assignments va
              JOIN volunteers v ON v.id = va.volunteer_id
              JOIN members m ON m.id = v.member_id
             WHERE va.shift_id = volunteer_shifts.id AND va.status <> 'declined'
          )`,
        })
        .from(volunteerShifts)
        .leftJoin(events, eq(events.id, volunteerShifts.eventId))
        .where(
          scope === 'past'
            ? and(eq(volunteerShifts.tenantId, tenantId), sql`${volunteerShifts.startsAt} < now()`)
            : and(eq(volunteerShifts.tenantId, tenantId), gte(volunteerShifts.startsAt, new Date())),
        )
        .orderBy(scope === 'past' ? sql`${volunteerShifts.startsAt} DESC` : sql`${volunteerShifts.startsAt} ASC`)
        .limit(50);
      return { items: rows };
    }, userId);
  }

  /** Schedule a shift slot for an event. */
  async createShift(
    tenantId: string,
    userId: string,
    input: { eventId: string; name: string; startsAt: string; endsAt?: string; capacity?: number },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [event] = await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, input.eventId), eq(events.tenantId, tenantId)))
        .limit(1);
      if (!event) throw new NotFoundException('Event not found.');

      const [created] = await tx
        .insert(volunteerShifts)
        .values({
          tenantId,
          eventId: input.eventId,
          name: input.name,
          startsAt: new Date(input.startsAt),
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          capacity: input.capacity ?? null,
        })
        .returning();
      return created;
    }, userId);
  }

  /** Assign a volunteer to a shift (idempotent per shift+volunteer). */
  async assignShift(tenantId: string, userId: string, shiftId: string, volunteerId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [shift] = await tx
        .select({ id: volunteerShifts.id, capacity: volunteerShifts.capacity })
        .from(volunteerShifts)
        .where(and(eq(volunteerShifts.id, shiftId), eq(volunteerShifts.tenantId, tenantId)))
        .limit(1);
      if (!shift) throw new NotFoundException('Shift not found.');

      // Idempotent no-op first: re-assigning the same volunteer is fine even
      // when the shift is otherwise full.
      const [existing] = await tx
        .select({ id: volunteerAssignments.id })
        .from(volunteerAssignments)
        .where(and(eq(volunteerAssignments.shiftId, shiftId), eq(volunteerAssignments.volunteerId, volunteerId)))
        .limit(1);
      if (existing) return { ok: true, note: 'already assigned' };

      if (shift.capacity != null) {
        const [{ taken }] = await tx
          .select({ taken: sql<number>`count(*)::int` })
          .from(volunteerAssignments)
          .where(and(eq(volunteerAssignments.shiftId, shiftId), sql`${volunteerAssignments.status} <> 'declined'`));
        if (taken >= shift.capacity) {
          throw new ConflictException('This shift is already full.');
        }
      }

      const [created] = await tx
        .insert(volunteerAssignments)
        .values({ tenantId, shiftId, volunteerId, status: 'assigned' })
        .returning();
      return created;
    }, userId);
  }

  /** Volunteer confirms / declines their assignment. */
  async respondToAssignment(tenantId: string, userId: string, assignmentId: string, status: 'confirmed' | 'declined') {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(volunteerAssignments)
        .set({ status })
        .where(and(eq(volunteerAssignments.id, assignmentId), eq(volunteerAssignments.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Assignment not found.');
      return updated;
    }, userId);
  }

  async updateVolunteer(
    tenantId: string,
    userId: string,
    volunteerId: string,
    input: Partial<{ ministryId: string | null; skills: string[]; notes: string; status: string }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(volunteers)
        .set({ ...input })
        .where(and(eq(volunteers.id, volunteerId), eq(volunteers.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Volunteer not found.');
      return updated;
    }, userId);
  }

  async deleteVolunteer(tenantId: string, userId: string, volunteerId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(volunteerAssignments).where(and(eq(volunteerAssignments.volunteerId, volunteerId), eq(volunteerAssignments.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(volunteers)
        .where(and(eq(volunteers.id, volunteerId), eq(volunteers.tenantId, tenantId)))
        .returning({ id: volunteers.id });
      if (!deleted) throw new NotFoundException('Volunteer not found.');
      return { ok: true };
    }, userId);
  }

  async deleteShift(tenantId: string, userId: string, shiftId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(volunteerAssignments).where(and(eq(volunteerAssignments.shiftId, shiftId), eq(volunteerAssignments.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(volunteerShifts)
        .where(and(eq(volunteerShifts.id, shiftId), eq(volunteerShifts.tenantId, tenantId)))
        .returning({ id: volunteerShifts.id });
      if (!deleted) throw new NotFoundException('Shift not found.');
      return { ok: true };
    }, userId);
  }

  async deleteAssignment(tenantId: string, userId: string, assignmentId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(volunteerAssignments)
        .where(and(eq(volunteerAssignments.id, assignmentId), eq(volunteerAssignments.tenantId, tenantId)))
        .returning({ id: volunteerAssignments.id });
      if (!deleted) throw new NotFoundException('Assignment not found.');
      return { ok: true };
    }, userId);
  }
}
