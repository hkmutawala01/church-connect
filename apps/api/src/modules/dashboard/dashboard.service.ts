import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  type Db,
  branches,
  donations,
  funds,
  members,
  ministries,
  pastoralCases,
  runAsTenant,
  services,
  tenants,
  visitorFollowups,
  welfareCases,
  events,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

export interface DashboardSummary {
  members: {
    total: number;
    byStatus: Record<string, number>;
    newLast30Days: number;
    newMembersDeltaPct: number | null;
    newVisitors30Days: number;
    newVisitorsDeltaPct: number | null;
    recent: { id: string; name: string; status: string; joinedAt: string | null; branchName: string | null }[];
  };
  attendance: {
    /** Last 8 ISO weeks (week start Monday) with summed headcounts. */
    weekly: { weekStart: string; attendees: number }[];
    thisWeek: number;
    deltaPct: number | null;
    /** Average attendance over the last 4 sessions vs congregation size. */
    ratePct: number | null;
  };
  events: { id: string; title: string; startsAt: string; location: string | null; category: string }[];
  followups: {
    visitorsPending: number;
    visitorsOverdue: number;
    openPastoralCases: number;
    openWelfareCases: number;
  };
  ministryEngagement: { name: string; members: number; pct: number }[];
  churchHealth: {
    /** 0–100 composite: attendance rate, ministry engagement, follow-up completion. */
    score: number;
    components: { label: string; ok: boolean }[];
  };
  branches: { total: number };
  services: {
    total: number;
    upcoming: {
      id: string;
      name: string;
      dayOfWeek: number;
      startTime: string;
      branchName: string | null;
      /** Computed next occurrence date (YYYY-MM-DD) from the weekly schedule. */
      nextDate: string | null;
    }[];
  };
}

export interface DashboardGiving {
  currency: string;
  totalLast30Days: string;
  deltaPct: number | null;
  donationCount30Days: number;
  byFund: { fundId: string; fundName: string; total: string; pct: number }[];
}

const pctDelta = (current: number, previous: number): number | null => {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
};

/** Next calendar occurrence of a weekly service (YYYY-MM-DD), timezone-safe enough for display. */
function nextOccurrence(dayOfWeek: number): string {
  const now = new Date();
  const todayDow = now.getUTCDay();
  const daysAhead = (dayOfWeek - todayDow + 7) % 7;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysAhead));
  return d.toISOString().slice(0, 10);
}

/**
 * Tenant dashboard aggregates — one source for admin and pastor portals.
 *
 * Everything here is permission-safe for holders of members:read: it exposes
 * only people/attendance/engagement aggregates. Financial figures live in a
 * SEPARATE endpoint (`giving`) guarded by giving:read — a senior pastor
 * (no giving grant) can never receive them.
 */
@Injectable()
export class DashboardService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async summary(tenantId: string, userId: string): Promise<DashboardSummary> {
    return runAsTenant(
      this.db,
      tenantId,
      async (tx) => {
        // ── Members ─────────────────────────────────────────────────────────
        const byStatusRows = await tx
          .select({ status: members.status, count: sql<number>`count(*)::int` })
          .from(members)
          .groupBy(members.status);

        const now = new Date();
        const d30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        const d60 = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

        const [newRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(members)
          .where(
            and(
              gte(members.createdAt, d30),
              inArray(members.status, ['member', 'regular_attender']),
            ),
          );
        const [newPrevRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(members)
          .where(
            and(
              gte(members.createdAt, d60),
              sql`${members.createdAt} < ${d30}`,
              inArray(members.status, ['member', 'regular_attender']),
            ),
          );

        const [newVisitorRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(members)
          .where(and(eq(members.status, 'visitor'), gte(members.createdAt, d30)));
        const [newVisitorPrevRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(members)
          .where(and(eq(members.status, 'visitor'), gte(members.createdAt, d60), sql`${members.createdAt} < ${d30}`));

        const recentRows = await tx
          .select({
            id: members.id,
            firstName: members.firstName,
            lastName: members.lastName,
            status: members.status,
            joinedAt: members.joinedAt,
            branchName: branches.name,
          })
          .from(members)
          .leftJoin(branches, eq(branches.id, members.branchId))
          .orderBy(desc(members.createdAt))
          .limit(6);

        const byStatus: Record<string, number> = {};
        let total = 0;
        for (const row of byStatusRows) {
          byStatus[row.status] = row.count;
          total += row.count;
        }

        // ── Attendance (last 8 weeks + rate) ───────────────────────────────
        const weeklyRows = await tx.execute<{ week_start: string; attendees: number }>(sql`
          SELECT to_char(date_trunc('week', s.session_date), 'YYYY-MM-DD') AS week_start,
                 coalesce(sum(h.count), 0)::int AS attendees
            FROM attendance_sessions s
            LEFT JOIN attendance_headcounts h ON h.session_id = s.id
           WHERE s.session_date >= date_trunc('week', now()) - interval '7 weeks'
           GROUP BY 1 ORDER BY 1
        `);

        const avgRow = await tx.execute<{ avg_attendees: string | null }>(sql`
          SELECT round(avg(attendees), 0)::text AS avg_attendees FROM (
            SELECT s.id, coalesce(sum(h.count), 0) AS attendees
              FROM attendance_sessions s
              LEFT JOIN attendance_headcounts h ON h.session_id = s.id
             GROUP BY s.id
             ORDER BY s.session_date DESC
             LIMIT 4
          ) recent
        `);
        const avgAttendees = Number(avgRow.rows[0]?.avg_attendees ?? 0);
        const ratePct = total > 0 ? Math.min(100, Math.round((avgAttendees / total) * 100)) : null;

        const weekly = weeklyRows.rows.map((r) => ({ weekStart: r.week_start, attendees: Number(r.attendees) }));
        const thisWeek = weekly.length > 0 ? weekly[weekly.length - 1].attendees : 0;
        const prevWeek = weekly.length > 1 ? weekly[weekly.length - 2].attendees : 0;

        // ── Upcoming events ─────────────────────────────────────────────────
        const eventRows = await tx
          .select({
            id: events.id,
            title: events.title,
            startsAt: events.startsAt,
            location: events.location,
            category: events.category,
          })
          .from(events)
          .where(
            and(
              eq(events.tenantId, tenantId),
              eq(events.status, 'published'),
              gte(events.startsAt, new Date()),
            ),
          )
          .orderBy(events.startsAt)
          .limit(5);

        // ── Follow-up load ──────────────────────────────────────────────────
        const [visitorPendingRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(visitorFollowups)
          .where(eq(visitorFollowups.status, 'pending'));
        const [visitorOverdueRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(visitorFollowups)
          .where(and(eq(visitorFollowups.status, 'pending'), sql`${visitorFollowups.dueAt} < current_date`));
        const [openCasesRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(pastoralCases)
          .where(sql`${pastoralCases.status} <> 'closed'`);
        const [openWelfareRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(welfareCases)
          .where(eq(welfareCases.status, 'open'));

        // ── Ministry engagement ─────────────────────────────────────────────
        const ministryRows = await tx.execute<{ name: string; members: number }>(sql`
          SELECT m.name, count(mm.id)::int AS members
            FROM ministries m
            LEFT JOIN ministry_members mm ON mm.ministry_id = m.id
           WHERE m.is_active
           GROUP BY m.id, m.name
           ORDER BY members DESC, m.name
           LIMIT 5
        `);
        const ministryEngagement = ministryRows.rows.map((r) => ({
          name: r.name,
          members: Number(r.members),
          pct: total > 0 ? Math.min(100, Math.round((Number(r.members) / total) * 100)) : 0,
        }));
        const engagedRows = await tx.execute<{ total: number }>(
          sql`SELECT count(*)::int AS total FROM ministry_members`,
        );
        const engagementRate =
          total > 0
            ? Math.min(100, Math.round((Number(engagedRows.rows[0]?.total ?? 0) / total) * 100))
            : 0;

        // ── Church health (transparent composite, 0–100) ────────────────────
        // 40% attendance rate · 30% ministry engagement · 30% follow-up rhythm.
        const totalFollowups = Number(visitorPendingRow?.count ?? 0);
        const [completedRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(visitorFollowups)
          .where(eq(visitorFollowups.status, 'completed'));
        const completed = Number(completedRow?.count ?? 0);
        const allFollowups = completed + totalFollowups;
        const followupRate = allFollowups > 0 ? Math.round((completed / allFollowups) * 100) : 80;
        const attendanceScore = ratePct ?? 0;
        const healthScore = Math.round(0.4 * attendanceScore + 0.3 * engagementRate + 0.3 * followupRate);

        // ── Branches + services ─────────────────────────────────────────────
        const [branchCountRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(branches);

        const serviceRows = await tx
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

        return {
          members: {
            total,
            byStatus,
            newLast30Days: newRow?.count ?? 0,
            newMembersDeltaPct: pctDelta(newRow?.count ?? 0, newPrevRow?.count ?? 0),
            newVisitors30Days: newVisitorRow?.count ?? 0,
            newVisitorsDeltaPct: pctDelta(newVisitorRow?.count ?? 0, newVisitorPrevRow?.count ?? 0),
            recent: recentRows.map((r) => ({
              id: r.id,
              name: `${r.firstName} ${r.lastName}`,
              status: r.status,
              joinedAt: r.joinedAt,
              branchName: r.branchName,
            })),
          },
          attendance: {
            weekly,
            thisWeek,
            deltaPct: pctDelta(thisWeek, prevWeek),
            ratePct,
          },
          events: eventRows.map((e) => ({
            id: e.id,
            title: e.title,
            startsAt: e.startsAt instanceof Date ? e.startsAt.toISOString() : String(e.startsAt),
            location: e.location,
            category: e.category,
          })),
          followups: {
            visitorsPending: Number(visitorPendingRow?.count ?? 0),
            visitorsOverdue: Number(visitorOverdueRow?.count ?? 0),
            openPastoralCases: Number(openCasesRow?.count ?? 0),
            openWelfareCases: Number(openWelfareRow?.count ?? 0),
          },
          ministryEngagement,
          churchHealth: {
            score: healthScore,
            components: [
              { label: 'Growth trend', ok: (newRow?.count ?? 0) > 0 },
              { label: 'Engagement', ok: engagementRate >= 40 },
              { label: 'Follow-ups', ok: Number(visitorOverdueRow?.count ?? 0) === 0 },
            ],
          },
          branches: { total: branchCountRow?.count ?? 0 },
          services: {
            total: serviceRows.length,
            upcoming: serviceRows.map((s) => ({
              id: s.id,
              name: s.name,
              dayOfWeek: s.dayOfWeek,
              startTime: s.startTime,
              branchName: s.branchName,
              nextDate: nextOccurrence(s.dayOfWeek),
            })),
          },
        };
      },
      userId,
    );
  }

  /**
   * Financial KPIs for the admin dashboard — guarded by giving:read on the
   * route. Completed donations only; pending M-Pesa gifts are never counted.
   */
  async giving(tenantId: string, userId: string): Promise<DashboardGiving> {
    return runAsTenant(
      this.db,
      tenantId,
      async (tx) => {
        const [tenantRow] = await tx
          .select({ currency: tenants.currency })
          .from(tenants)
          .where(eq(tenants.id, tenantId))
          .limit(1);

        const totals = await tx.execute<{ period: 'current' | 'previous'; total: string; donations: number }>(sql`
          SELECT 'current' AS period, coalesce(sum(amount), 0)::text AS total, count(*)::int AS donations
            FROM donations
           WHERE status = 'completed'
             AND donation_date >= current_date - interval '30 days'
          UNION ALL
          SELECT 'previous', coalesce(sum(amount), 0)::text, count(*)::int
            FROM donations
           WHERE status = 'completed'
             AND donation_date >= current_date - interval '60 days'
             AND donation_date < current_date - interval '30 days'
        `);
        const current = totals.rows.find((r) => r.period === 'current');
        const previous = totals.rows.find((r) => r.period === 'previous');

        const byFundRows = await tx.execute<{ fund_id: string; fund_name: string; total: string }>(sql`
          SELECT f.id AS fund_id, f.name AS fund_name, coalesce(sum(d.amount), 0)::text AS total
            FROM funds f
            LEFT JOIN donations d
              ON d.fund_id = f.id AND d.status = 'completed'
             AND d.donation_date >= current_date - interval '30 days'
           GROUP BY f.id, f.name
           ORDER BY total DESC
        `);
        const fundTotal = byFundRows.rows.reduce((sum, r) => sum + Number(r.total), 0);
        const byFund = byFundRows.rows
          .filter((r) => Number(r.total) > 0)
          .map((r) => ({
            fundId: r.fund_id,
            fundName: r.fund_name,
            total: r.total,
            pct: fundTotal > 0 ? Math.round((Number(r.total) / fundTotal) * 100) : 0,
          }));

        return {
          currency: tenantRow?.currency ?? 'KES',
          totalLast30Days: current?.total ?? '0',
          deltaPct: pctDelta(Number(current?.total ?? 0), Number(previous?.total ?? 0)),
          donationCount30Days: Number(current?.donations ?? 0),
          byFund,
        };
      },
      userId,
    );
  }
}
