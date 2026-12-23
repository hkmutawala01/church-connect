import { Inject, Injectable } from '@nestjs/common';
import { asc, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  runAsPlatform,
  subscriptionPlans,
  tenantSubscriptions,
  tenants,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/**
 * Platform console data. Everything here runs under the PLATFORM context:
 * the tenant registry, subscriptions and per-tenant usage AGGREGATES only.
 * Church-confidential records are unreachable by policy (and by test).
 */
@Injectable()
export class PlatformService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async overview() {
    return runAsPlatform(this.db, async (tx) => {
      const tenantRows = await tx
        .select({ status: tenants.status })
        .from(tenants);
      const planRows = await tx
        .select({ id: subscriptionPlans.id, code: subscriptionPlans.code, name: subscriptionPlans.name })
        .from(subscriptionPlans)
        .orderBy(asc(subscriptionPlans.sortOrder));

      const usage = await tx.execute<{ member_count: number }>(
        sql`SELECT coalesce(sum(member_count), 0)::int AS member_count FROM platform_tenant_usage`,
      );

      return {
        tenants: {
          total: tenantRows.length,
          active: tenantRows.filter((t) => t.status === 'active').length,
          pending: tenantRows.filter((t) => t.status === 'pending').length,
          suspended: tenantRows.filter((t) => t.status === 'suspended').length,
        },
        members: { total: usage.rows[0]?.member_count ?? 0 },
        plans: planRows,
      };
    });
  }

  async listTenants(query: { q?: string; page?: number; pageSize?: number }) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 25, 100);
    const offset = (page - 1) * pageSize;

    return runAsPlatform(this.db, async (tx) => {
      const baseQuery = tx
        .select({
          id: tenants.id,
          name: tenants.name,
          slug: tenants.slug,
          status: tenants.status,
          timezone: tenants.timezone,
          currency: tenants.currency,
          country: tenants.country,
          planName: subscriptionPlans.name,
          planCode: subscriptionPlans.code,
          subscriptionStatus: tenantSubscriptions.status,
        })
        .from(tenants)
        .leftJoin(tenantSubscriptions, eq(tenantSubscriptions.tenantId, tenants.id))
        .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.planId));

      const rows = query.q
        ? await baseQuery
            .where(sql`(${tenants.name} ILIKE ${'%' + query.q + '%'} OR ${tenants.slug} ILIKE ${'%' + query.q + '%'})`)
            .orderBy(desc(tenants.createdAt))
            .limit(pageSize)
            .offset(offset)
        : await baseQuery.orderBy(desc(tenants.createdAt)).limit(pageSize).offset(offset);

      const totalRow = await tx.select({ count: sql<number>`count(*)::int` }).from(tenants);

      // Usage aggregates come from the owned view — never from member rows.
      const usageRows = await tx.execute<{
        tenant_id: string;
        member_count: number;
        branch_count: number;
      }>(sql`SELECT tenant_id, member_count, branch_count FROM platform_tenant_usage`);
      const usageByTenant = new Map(usageRows.rows.map((r) => [r.tenant_id, r]));

      return {
        items: rows.map((r) => ({
          ...r,
          subscription: r.planName ? { plan: r.planName, status: r.subscriptionStatus ?? 'none' } : null,
          memberCount: usageByTenant.get(r.id)?.member_count ?? 0,
          branchCount: usageByTenant.get(r.id)?.branch_count ?? 0,
        })),
        total: totalRow[0]?.count ?? rows.length,
        page,
        pageSize,
      };
    });
  }
}
