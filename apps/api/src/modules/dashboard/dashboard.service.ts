import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import {
  type Db,
  branches,
  members,
  runAsTenant,
  services,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

export interface DashboardSummary {
  members: {
    total: number;
    byStatus: Record<string, number>;
    newLast30Days: number;
    recent: { id: string; name: string; status: string; joinedAt: string | null; branchName: string | null }[];
  };
  branches: { total: number };
  services: {
    total: number;
    upcoming: { id: string; name: string; dayOfWeek: number; startTime: string; branchName: string | null }[];
  };
}

/** Tenant dashboard aggregates — one source for admin and pastor portals. */
@Injectable()
export class DashboardService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async summary(tenantId: string, userId: string): Promise<DashboardSummary> {
    return runAsTenant(
      this.db,
      tenantId,
      async (tx) => {
        const byStatusRows = await tx
          .select({ status: members.status, count: sql<number>`count(*)::int` })
          .from(members)
          .groupBy(members.status);

        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const [newRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(members)
          .where(and(gte(members.createdAt, thirtyDaysAgo)));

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

        const byStatus: Record<string, number> = {};
        let total = 0;
        for (const row of byStatusRows) {
          byStatus[row.status] = row.count;
          total += row.count;
        }

        return {
          members: {
            total,
            byStatus,
            newLast30Days: newRow?.count ?? 0,
            recent: recentRows.map((r) => ({
              id: r.id,
              name: `${r.firstName} ${r.lastName}`,
              status: r.status,
              joinedAt: r.joinedAt,
              branchName: r.branchName,
            })),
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
            })),
          },
        };
      },
      userId,
    );
  }
}
