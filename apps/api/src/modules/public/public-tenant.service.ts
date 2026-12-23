import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, gte, asc } from 'drizzle-orm';
import {
  type Db,
  branches,
  events,
  runAsPublic,
  services,
  tenantBranding,
  tenantSettings,
  tenants,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/**
 * Public website data — rendered pre-authentication under the restricted
 * public context (`app.public = 'on'`), which exposes ONLY curated content:
 * the active tenant registry, branding, settings, branches and schedules.
 */
@Injectable()
export class PublicTenantService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listTenants() {
    return runAsPublic(this.db, async (tx) =>
      tx
        .select({ id: tenants.id, name: tenants.name, slug: tenants.slug, status: tenants.status })
        .from(tenants),
    );
  }

  async getTenantBySlug(slug: string) {
    const info = await runAsPublic(this.db, async (tx) => {
      const tenantRows = await tx
        .select({
          id: tenants.id,
          name: tenants.name,
          slug: tenants.slug,
          status: tenants.status,
          timezone: tenants.timezone,
          currency: tenants.currency,
          country: tenants.country,
        })
        .from(tenants)
        .where(eq(tenants.slug, slug))
        .limit(1);
      const tenant = tenantRows[0];
      if (!tenant) return null;

      const [brandingRow] = await tx
        .select()
        .from(tenantBranding)
        .where(eq(tenantBranding.tenantId, tenant.id))
        .limit(1);
      const [settingsRow] = await tx
        .select()
        .from(tenantSettings)
        .where(eq(tenantSettings.tenantId, tenant.id))
        .limit(1);
      const branchRows = await tx
        .select({
          id: branches.id,
          name: branches.name,
          location: branches.location,
          isMain: branches.isMain,
        })
        .from(branches)
        .where(eq(branches.tenantId, tenant.id));
      const serviceRows = await tx
        .select({
          id: services.id,
          name: services.name,
          serviceType: services.serviceType,
          dayOfWeek: services.dayOfWeek,
          startTime: services.startTime,
          endTime: services.endTime,
          location: services.location,
          branchId: services.branchId,
        })
        .from(services)
        .where(eq(services.tenantId, tenant.id));

      return {
        tenant,
        branding: brandingRow
          ? {
              logoUrl: brandingRow.logoUrl,
              primaryColor: brandingRow.primaryColor,
              secondaryColor: brandingRow.secondaryColor,
              accentColor: brandingRow.accentColor,
            }
          : null,
        settings: settingsRow?.settings ?? {},
        branches: branchRows,
        services: serviceRows,
      };
    });

    if (!info) throw new NotFoundException('Church not found.');
    return info;
  }

  /** Upcoming published public events for the public website. */
  async listPublicEvents(slug: string) {
    return runAsPublic(this.db, async (tx) => {
      const [tenant] = await tx
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.slug, slug))
        .limit(1);
      if (!tenant) throw new NotFoundException('Church not found.');
      const rows = await tx
        .select({
          id: events.id,
          title: events.title,
          description: events.description,
          category: events.category,
          startsAt: events.startsAt,
          endsAt: events.endsAt,
          location: events.location,
        })
        .from(events)
        .where(
          and(
            eq(events.tenantId, tenant.id),
            eq(events.isPublic, true),
            eq(events.status, 'published'),
            gte(events.startsAt, new Date()),
          ),
        )
        .orderBy(asc(events.startsAt))
        .limit(20);
      return { items: rows };
    });
  }
}
