import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  type Db,
  attendanceSessions,
  donations,
  members,
  runAsTenant,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/**
 * Church analytics — aggregated, non-confidential views for leadership and
 * administrators: member growth, giving trend and attendance trend. Runs in
 * the tenant context; no cross-tenant data is reachable.
 */
@Injectable()
export class AnalyticsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async overview(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const growth = await tx.execute<{ month: string; joined: number }>(sql`
        SELECT to_char(date_trunc('month', joined_at), 'YYYY-MM') AS month, count(*)::int AS joined
          FROM members
         WHERE joined_at IS NOT NULL
           AND joined_at >= date_trunc('month', now()) - interval '11 months'
         GROUP BY 1 ORDER BY 1
      `);

      const statusCounts = await tx.execute<{ status: string; count: number }>(sql`
        SELECT status, count(*)::int AS count FROM members GROUP BY status ORDER BY count DESC
      `);

      const giving = await tx.execute<{ month: string; total: string; donations: number }>(sql`
        SELECT to_char(date_trunc('month', donation_date), 'YYYY-MM') AS month,
               sum(amount)::text AS total,
               count(*)::int AS donations
          FROM donations
         WHERE donation_date >= date_trunc('month', now()) - interval '11 months'
         GROUP BY 1 ORDER BY 1
      `);

      const attendance = await tx.execute<{ month: string; sessions: number; attendees: number }>(sql`
        SELECT to_char(date_trunc('month', s.session_date), 'YYYY-MM') AS month,
               count(DISTINCT s.id)::int AS sessions,
               coalesce(sum(h.count), 0)::int AS attendees
          FROM attendance_sessions s
          LEFT JOIN attendance_headcounts h ON h.session_id = s.id
         WHERE s.session_date >= date_trunc('month', now()) - interval '11 months'
         GROUP BY 1 ORDER BY 1
      `);

      const [engagement] = (
        await tx.execute<{ group_members: number; ministry_members: number; volunteers: number }>(sql`
          SELECT
            (SELECT count(*)::int FROM group_members) AS group_members,
            (SELECT count(*)::int FROM ministry_members) AS ministry_members,
            (SELECT count(*)::int FROM volunteers) AS volunteers
        `)
      ).rows;

      return {
        memberGrowth: growth.rows,
        memberStatus: statusCounts.rows,
        givingTrend: giving.rows,
        attendanceTrend: attendance.rows,
        engagement: engagement ?? { group_members: 0, ministry_members: 0, volunteers: 0 },
      };
    }, userId);
  }
}
