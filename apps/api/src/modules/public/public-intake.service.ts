import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  members,
  ministries,
  prayerRequests,
  runAsPublic,
  runAsTenant,
  tenants,
  visitorFollowups,
  visitorRecords,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/**
 * Public intake — anonymous website form submissions.
 *
 * Security model:
 *   1. The target tenant is resolved server-side from its slug through the
 *      public read context (only ACTIVE tenants are visible there) — a slug
 *      for a suspended/unknown church simply returns 404.
 *   2. Writes then run inside the tenant's own context, but ONLY through
 *      these curated code paths with strictly whitelisted fields: a visitor
 *      profile + visit record + pending follow-up, or a prayer request
 *      visible to the pastoral team only. No privileged field of any table
 *      is reachable from request input.
 *   3. The controller applies a per-IP rate limit before calling these.
 */
@Injectable()
export class PublicIntakeService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Resolve an ACTIVE tenant id from its public slug. */
  private async resolveActiveTenantId(slug: string): Promise<string> {
    return runAsPublic(this.db, async (tx) => {
      const [row] = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(and(eq(tenants.slug, slug), eq(tenants.status, 'active')))
        .limit(1);
      if (!row) throw new NotFoundException('Church not found.');
      return row.id;
    });
  }

  /** Public visitor registration form → visitor profile + follow-up task. */
  async registerVisitor(
    slug: string,
    input: { fullName: string; phone?: string; email?: string; note?: string },
  ): Promise<{ reference: string }> {
    const tenantId = await this.resolveActiveTenantId(slug);
    const today = new Date().toISOString().slice(0, 10);
    const [firstName, ...rest] = input.fullName.trim().split(/\s+/);
    const lastName = rest.join(' ') || ' ';

    return runAsTenant(this.db, tenantId, async (tx) => {
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.status, 'visitor')));
      const membershipNumber = `VIS-${String(count + 1).padStart(5, '0')}`;

      const [visitor] = await tx
        .insert(members)
        .values({
          tenantId,
          membershipNumber,
          firstName,
          lastName,
          phone: input.phone,
          email: input.email,
          status: 'visitor',
          joinedAt: today,
          notes: input.note,
        })
        .returning({ id: members.id, membershipNumber: members.membershipNumber });

      await tx.insert(visitorRecords).values({
        tenantId,
        memberId: visitor.id,
        visitDate: today,
        source: 'website',
        notes: input.note,
      });

      const due = new Date();
      due.setDate(due.getDate() + 3);
      await tx.insert(visitorFollowups).values({
        tenantId,
        visitorMemberId: visitor.id,
        status: 'pending',
        dueAt: due.toISOString().slice(0, 10),
        notes: 'Website registration — welcome call / message within 3 days.',
      });

      return { reference: visitor.membershipNumber };
    });
  }

  /** Public prayer request form → pastoral-team-only prayer request. */
  async submitPrayerRequest(
    slug: string,
    input: { title?: string; content: string; isAnonymous?: boolean },
  ): Promise<{ reference: string }> {
    const tenantId = await this.resolveActiveTenantId(slug);

    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(prayerRequests)
        .values({
          tenantId,
          title: input.title?.trim() || 'Prayer request from the website',
          content: input.content,
          visibility: 'pastoral_team',
          isAnonymous: input.isAnonymous ?? true,
          status: 'open',
        })
        .returning({ id: prayerRequests.id });

      return { reference: `PRY-${created.id.slice(0, 8).toUpperCase()}` };
    });
  }

  /** Public ministries list (active ministries, no member/leader data). */
  async listPublicMinistries(slug: string) {
    return runAsPublic(this.db, async (tx) => {
      const [tenant] = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(and(eq(tenants.slug, slug), eq(tenants.status, 'active')))
        .limit(1);
      if (!tenant) throw new NotFoundException('Church not found.');
      const rows = await tx
        .select({
          id: ministries.id,
          name: ministries.name,
          description: ministries.description,
          category: ministries.category,
        })
        .from(ministries)
        .where(and(eq(ministries.tenantId, tenant.id), eq(ministries.isActive, true)))
        .orderBy(asc(ministries.name))
        .limit(50);
      return { items: rows };
    });
  }
}
