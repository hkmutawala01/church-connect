import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  type Db,
  attendanceHeadcounts,
  attendanceRecords,
  attendanceSessions,
  branches,
  members,
  runAsTenant,
  services,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/** Attendance capture & reporting. */
@Injectable()
export class AttendanceService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async services(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      return tx
        .select({
          id: services.id,
          name: services.name,
          dayOfWeek: services.dayOfWeek,
          startTime: services.startTime,
          branchName: branches.name,
        })
        .from(services)
        .leftJoin(branches, eq(branches.id, services.branchId))
        .where(eq(services.isActive, true))
        .orderBy(services.dayOfWeek, services.startTime);
    }, userId);
  }

  async sessions(tenantId: string, userId: string, query: { serviceId?: string; from?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(attendanceSessions.tenantId, tenantId)];
      if (query.serviceId) filters.push(eq(attendanceSessions.serviceId, query.serviceId));
      if (query.from) filters.push(gte(attendanceSessions.sessionDate, query.from));
      const rows = await tx
        .select({
          id: attendanceSessions.id,
          sessionDate: attendanceSessions.sessionDate,
          status: attendanceSessions.status,
          serviceName: services.name,
          serviceId: services.id,
          recordedCount: sql<number>`(SELECT count(*)::int FROM attendance_records ar WHERE ar.session_id = attendance_sessions.id)`,
          headcountTotal: sql<number>`(SELECT coalesce(sum(ah.count), 0)::int FROM attendance_headcounts ah WHERE ah.session_id = attendance_sessions.id)`,
        })
        .from(attendanceSessions)
        .innerJoin(services, eq(services.id, attendanceSessions.serviceId))
        .where(and(...filters))
        .orderBy(desc(attendanceSessions.sessionDate))
        .limit(52);
      return { items: rows };
    }, userId);
  }

  /** Session detail: the member roster with present flags + headcounts. */
  async sessionDetail(tenantId: string, userId: string, sessionId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [session] = await tx
        .select({
          id: attendanceSessions.id,
          sessionDate: attendanceSessions.sessionDate,
          status: attendanceSessions.status,
          serviceName: services.name,
          serviceId: services.id,
        })
        .from(attendanceSessions)
        .innerJoin(services, eq(services.id, attendanceSessions.serviceId))
        .where(eq(attendanceSessions.id, sessionId))
        .limit(1);
      if (!session) throw new NotFoundException('Session not found.');

      const present = await tx
        .select({ memberId: attendanceRecords.memberId })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.sessionId, sessionId));
      const presentIds = new Set(present.map((p) => p.memberId));

      const roster = await tx
        .select({
          id: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          membershipNumber: members.membershipNumber,
          status: members.status,
        })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), inArray(members.status, ['member', 'regular_attender'])))
        .orderBy(asc(members.lastName), asc(members.firstName));

      const headcounts = await tx
        .select()
        .from(attendanceHeadcounts)
        .where(eq(attendanceHeadcounts.sessionId, sessionId));

      return {
        ...session,
        roster: roster.map((m) => ({ ...m, present: presentIds.has(m.id) })),
        headcounts,
      };
    }, userId);
  }

  /** Create (or return existing) session for a service + date. */
  async ensureSession(tenantId: string, userId: string, serviceId: string, sessionDate: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(attendanceSessions)
        .where(
          and(
            eq(attendanceSessions.serviceId, serviceId),
            eq(attendanceSessions.sessionDate, sessionDate),
          ),
        )
        .limit(1);
      if (existing) return existing;
      const [created] = await tx
        .insert(attendanceSessions)
        .values({ tenantId, serviceId, sessionDate, status: 'open' })
        .returning();
      return created;
    }, userId);
  }

  /** Idempotent bulk submit: replace member records + upsert headcounts. */
  async submit(
    tenantId: string,
    userId: string,
    sessionId: string,
    input: { memberIds: string[]; headcounts: { category: string; count: number }[] },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [session] = await tx
        .select()
        .from(attendanceSessions)
        .where(and(eq(attendanceSessions.id, sessionId), eq(attendanceSessions.tenantId, tenantId)))
        .limit(1);
      if (!session) throw new NotFoundException('Session not found.');

      await tx.delete(attendanceRecords).where(eq(attendanceRecords.sessionId, sessionId));
      if (input.memberIds.length > 0) {
        await tx.insert(attendanceRecords).values(
          input.memberIds.map((memberId) => ({
            tenantId,
            sessionId,
            memberId,
            checkinMethod: 'manual',
          })),
        );
      }

      for (const headcount of input.headcounts) {
        await tx
          .insert(attendanceHeadcounts)
          .values({ tenantId, sessionId, category: headcount.category, count: headcount.count })
          .onConflictDoUpdate({
            target: [attendanceHeadcounts.sessionId, attendanceHeadcounts.category],
            set: { count: headcount.count },
          });
      }

      const [recordedCount] = await tx
        .select({ value: sql<number>`count(*)::int` })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.sessionId, sessionId));

      return { sessionId, recorded: Number(recordedCount.value), headcounts: input.headcounts };
    }, userId);
  }

  /** Attendance trend: last N sessions per service with totals. */
  async trends(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          serviceName: services.name,
          sessionDate: attendanceSessions.sessionDate,
          recorded: sql<number>`(SELECT count(*)::int FROM attendance_records ar WHERE ar.session_id = attendance_sessions.id)`,
          headcount: sql<number>`(SELECT coalesce(sum(ah.count), 0)::int FROM attendance_headcounts ah WHERE ah.session_id = attendance_sessions.id)`,
        })
        .from(attendanceSessions)
        .innerJoin(services, eq(services.id, attendanceSessions.serviceId))
        .where(eq(attendanceSessions.tenantId, tenantId))
        .orderBy(asc(attendanceSessions.sessionDate))
        .limit(60);

      const byService = new Map<string, { sessionDate: string; total: number }[]>();
      for (const row of rows) {
        const list = byService.get(row.serviceName) ?? [];
        list.push({ sessionDate: row.sessionDate, total: row.recorded + row.headcount });
        byService.set(row.serviceName, list);
      }
      return { services: [...byService.entries()].map(([name, sessions]) => ({ name, sessions })) };
    }, userId);
  }

  async deleteSession(tenantId: string, userId: string, sessionId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [session] = await tx
        .select({ id: attendanceSessions.id, status: attendanceSessions.status })
        .from(attendanceSessions)
        .where(and(eq(attendanceSessions.id, sessionId), eq(attendanceSessions.tenantId, tenantId)))
        .limit(1);
      if (!session) throw new NotFoundException('Session not found.');
      await tx.delete(attendanceRecords).where(eq(attendanceRecords.sessionId, sessionId));
      await tx.delete(attendanceHeadcounts).where(eq(attendanceHeadcounts.sessionId, sessionId));
      await tx.delete(attendanceSessions).where(and(eq(attendanceSessions.id, sessionId), eq(attendanceSessions.tenantId, tenantId)));
      return { ok: true };
    }, userId);
  }
}
