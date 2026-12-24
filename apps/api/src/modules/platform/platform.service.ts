import { BadRequestException, Inject, Injectable, UnauthorizedException, NotFoundException } from '@nestjs/common';
import { and, isNull,
 asc, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  auditLogs,
  branches,
  donations,
  funds,
  members,
  runAsPlatform,
  runAsTenant,
  services,
  subscriptionInvoices,
  subscriptionPlans,
  tenantBranding,
  tenantDomains,
  tenantSettings,
  tenantSubscriptions,
  tenants,
  authActionTokens,
  tenantMemberships,
  userProfiles,
  users,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { DEVELOPMENT_ENCRYPTION_KEY, decryptContent, generateOpaqueToken, hashToken } from '@church-connect/auth';
import { MailService } from '../../common/mail.service';
import { AuditService } from '../../common/audit.service';
import { readMediaFile } from '../digital/storage';

/**
 * Platform console data. Everything here runs under the PLATFORM context:
 * the tenant registry, subscriptions and per-tenant usage AGGREGATES only.
 * Church-confidential records are unreachable by policy (and by test).
 */
@Injectable()
export class PlatformService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  async overview() {
    return runAsPlatform(this.db, async (tx) => {
      const tenantRows = await tx
        .select({ status: tenants.status })
        .from(tenants);
      const planRows = await tx
        .select({ id: subscriptionPlans.id, code: subscriptionPlans.code, name: subscriptionPlans.name, monthlyPrice: subscriptionPlans.monthlyPrice, currency: subscriptionPlans.currency })
        .from(subscriptionPlans)
        .orderBy(asc(subscriptionPlans.sortOrder));

      const usage = await tx.execute<{ member_count: number }>(
        sql`SELECT coalesce(sum(member_count), 0)::int AS member_count FROM platform_tenant_usage`,
      );

      // ── Commercial KPIs ─────────────────────────────────────────────────
      // MRR: sum of plan prices for live (non-cancelled) subscriptions.
      // NOTE: this is the plan-based run rate — invoice records are not yet
      // generated (see docs/production/README.md register).
      const [mrrRow] = (
        await tx.execute<{ total: string; count: number }>(sql`
          SELECT coalesce(sum(p.monthly_price), 0)::text AS total, count(*)::int AS count
            FROM tenant_subscriptions ts
            JOIN subscription_plans p ON p.id = ts.plan_id
           WHERE ts.status <> 'cancelled'
        `)
      ).rows;

      // Revenue trend (12 months): for each month, the run-rate MRR of
      // subscriptions that existed by month end (created_at <= month end).
      const revenueRows = await tx.execute<{ month: string; total: string }>(sql`
        SELECT to_char(m.month, 'YYYY-MM') AS month,
               coalesce(sum(p.monthly_price), 0)::text AS total
          FROM generate_series(
            date_trunc('month', now()) - interval '11 months',
            date_trunc('month', now()),
            interval '1 month'
          ) AS m(month)
          LEFT JOIN tenant_subscriptions ts
            ON ts.created_at <= m.month + interval '1 month' - interval '1 day'
           AND ts.status <> 'cancelled'
          LEFT JOIN subscription_plans p ON p.id = ts.plan_id
         GROUP BY m.month
         ORDER BY m.month
      `);

      // Subscription distribution across plans.
      const distributionRows = await tx.execute<{ plan_name: string; count: number }>(sql`
        SELECT p.name AS plan_name, count(ts.id)::int AS count
          FROM subscription_plans p
          LEFT JOIN tenant_subscriptions ts ON ts.plan_id = p.id AND ts.status <> 'cancelled'
         GROUP BY p.id, p.name
         ORDER BY count DESC, p.name
      `);
      const subscribedTotal = distributionRows.rows.reduce((sum, r) => sum + Number(r.count), 0);

      // ── Recent tenants with usage aggregates ────────────────────────────
      const recentTenantRows = await tx
        .select({
          id: tenants.id,
          name: tenants.name,
          status: tenants.status,
          createdAt: tenants.createdAt,
          planName: subscriptionPlans.name,
        })
        .from(tenants)
        .leftJoin(tenantSubscriptions, eq(tenantSubscriptions.tenantId, tenants.id))
        .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.planId))
        .orderBy(desc(tenants.createdAt))
        .limit(5);
      const usageRows = await tx.execute<{ tenant_id: string; member_count: number }>(
        sql`SELECT tenant_id, member_count FROM platform_tenant_usage`,
      );
      const usageByTenant = new Map(usageRows.rows.map((r) => [r.tenant_id, r]));

      return {
        tenants: {
          total: tenantRows.length,
          active: tenantRows.filter((t) => t.status === 'active').length,
          pending: tenantRows.filter((t) => t.status === 'pending').length,
          suspended: tenantRows.filter((t) => t.status === 'suspended').length,
        },
        members: { total: usage.rows[0]?.member_count ?? 0 },
        plans: planRows,
        mrr: {
          total: mrrRow?.total ?? '0',
          currency: planRows[0]?.currency ?? 'KES',
          activeSubscriptions: Number(mrrRow?.count ?? 0),
        },
        revenueTrend: revenueRows.rows.map((r) => ({ month: r.month, total: r.total })),
        plansDistribution: distributionRows.rows.map((r) => ({
          planName: r.plan_name,
          count: Number(r.count),
          pct: subscribedTotal > 0 ? Math.round((Number(r.count) / subscribedTotal) * 100) : 0,
        })),
        recentTenants: recentTenantRows.map((t) => ({
          id: t.id,
          name: t.name,
          status: t.status,
          createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
          planName: t.planName,
          memberCount: usageByTenant.get(t.id)?.member_count ?? 0,
        })),
        systemHealth: {
          status: 'operational' as const,
          database: true,
          api: true,
          apiUptimeSeconds: Math.round(process.uptime()),
        },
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

  // ── Billing: subscription invoices ──────────────────────────────────────

  /**
   * Invoice register (newest first) with tenant + plan context. Optionally
   * filtered by status.
   */
  async listInvoices(query: { status?: string; page?: number; pageSize?: number }) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 25, 100);
    const offset = (page - 1) * pageSize;
    return runAsPlatform(this.db, async (tx) => {
      const rows = await tx
        .select({
          id: subscriptionInvoices.id,
          invoiceNumber: subscriptionInvoices.invoiceNumber,
          tenantName: tenants.name,
          planName: subscriptionPlans.name,
          periodStart: subscriptionInvoices.periodStart,
          periodEnd: subscriptionInvoices.periodEnd,
          amount: subscriptionInvoices.amount,
          currency: subscriptionInvoices.currency,
          status: subscriptionInvoices.status,
          issuedAt: subscriptionInvoices.issuedAt,
          paidAt: subscriptionInvoices.paidAt,
        })
        .from(subscriptionInvoices)
        .innerJoin(tenants, eq(tenants.id, subscriptionInvoices.tenantId))
        .innerJoin(tenantSubscriptions, eq(tenantSubscriptions.id, subscriptionInvoices.subscriptionId))
        .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.planId))
        .where(query.status ? eq(subscriptionInvoices.status, query.status) : undefined)
        .orderBy(desc(subscriptionInvoices.periodStart), desc(subscriptionInvoices.issuedAt))
        .limit(pageSize)
        .offset(offset);

      const [totals] = await tx
        .select({
          count: sql<number>`count(*)::int`,
          issuedTotal: sql<string>`coalesce(sum(case when status = 'issued' then amount else 0 end), 0)::text`,
          paidTotal: sql<string>`coalesce(sum(case when status = 'paid' then amount else 0 end), 0)::text`,
        })
        .from(subscriptionInvoices);

      return { items: rows, total: totals?.count ?? 0, page, pageSize, outstanding: totals?.issuedTotal ?? '0', collected: totals?.paidTotal ?? '0' };
    });
  }

  /**
   * Issue invoices for the CURRENT calendar month for every live (non-
   * cancelled) subscription. Idempotent: a subscription already invoiced for
   * this period is skipped (unique index on subscription+period_start).
   * Returns how many invoices were created vs skipped.
   */
  async issueInvoices(actorId: string, actorEmail: string) {
    const result = await runAsPlatform(this.db, async (tx) => {
      const subs = await tx
        .select({
          subscriptionId: tenantSubscriptions.id,
          tenantId: tenantSubscriptions.tenantId,
          status: tenantSubscriptions.status,
          price: subscriptionPlans.monthlyPrice,
          currency: subscriptionPlans.currency,
        })
        .from(tenantSubscriptions)
        .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.planId))
        .where(sql`${tenantSubscriptions.status} <> 'cancelled'`);

      const now = new Date();
      const periodStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
      const periodEndDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
      const periodEnd = periodEndDate.toISOString().slice(0, 10);

      let created = 0;
      let skipped = 0;
      // H21 (audit round 5): the old loop wrapped every insert in a
      // catch inside ONE transaction. The first "already invoiced" conflict
      // aborted the transaction, so every subscription AFTER it failed
      // as 'skipped' — a church with no invoice got none. ON CONFLICT DO
      // NOTHING skips idempotently without aborting; the number is computed
      // at insert time (sequential within a run; concurrent runs collide
      // loudly on the unique index instead of silently skipping).
      for (const sub of subs) {
        const inserted = await tx
          .insert(subscriptionInvoices)
          .values({
            tenantId: sub.tenantId,
            subscriptionId: sub.subscriptionId,
            invoiceNumber: sql`(
              SELECT 'INV-' || to_char(${periodStart}::date, 'YYYYMM') || '-' || lpad(
                ((SELECT count(*) FROM subscription_invoices WHERE period_start = ${periodStart}::date) + 1)::text, 4, '0')
            )`,
            periodStart,
            periodEnd,
            amount: sub.price,
            currency: sub.currency,
            status: 'issued',
          })
          .onConflictDoNothing({ target: [subscriptionInvoices.subscriptionId, subscriptionInvoices.periodStart] })
          .returning({ id: subscriptionInvoices.id });
        if (inserted.length === 0) {
          skipped += 1; // already invoiced for this period
          continue;
        }
        created += 1;
      }
      return { created, skipped: skipped, periodStart, periodEnd };
    });

    await this.audit.record({
      action: 'platform.billing.invoices_issued',
      actorId,
      actorEmail,
      resourceType: 'subscription_invoice',
      metadata: { ...result },
    });
    return result;
  }

  /** Mark an issued invoice as paid (records the payment moment). */
  async markInvoicePaid(invoiceId: string, actorId: string, actorEmail: string) {
    const invoice = await runAsPlatform(this.db, async (tx) => {
      const [updated] = await tx
        .update(subscriptionInvoices)
        .set({ status: 'paid', paidAt: new Date() })
        .where(and(eq(subscriptionInvoices.id, invoiceId), eq(subscriptionInvoices.status, 'issued')))
        .returning();
      return updated ?? null;
    });
    if (!invoice) throw new NotFoundException('Invoice not found or already settled.');

    await this.audit.record({
      action: 'platform.billing.invoice_paid',
      actorId,
      actorEmail,
      resourceType: 'subscription_invoice',
      resourceId: invoice.id,
      metadata: { invoiceNumber: invoice.invoiceNumber, amount: invoice.amount },
    });
    return invoice;
  }

  // ── Commercial operations ────────────────────────────────────────────────

  private async getTenantOrThrow(tx: Parameters<Parameters<typeof runAsPlatform>[1]>[0], tenantId: string) {
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!tenant) throw new NotFoundException('Tenant not found.');
    return tenant;
  }

  async tenantDetail(tenantId: string) {
    return runAsPlatform(this.db, async (tx) => {
      const tenant = await this.getTenantOrThrow(tx, tenantId);
      const [subscription] = await tx
        .select({
          status: tenantSubscriptions.status,
          currentPeriodEnd: tenantSubscriptions.currentPeriodEnd,
          planName: subscriptionPlans.name,
          planCode: subscriptionPlans.code,
          planPrice: subscriptionPlans.monthlyPrice,
        })
        .from(tenantSubscriptions)
        .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.planId))
        .where(eq(tenantSubscriptions.tenantId, tenantId))
        .limit(1);
      const usage = await tx.execute<{ member_count: number; branch_count: number }>(
        sql`SELECT member_count, branch_count FROM platform_tenant_usage WHERE tenant_id = ${tenantId}`,
      );
      const domainRows = await tx
        .select({ domain: tenantDomains.domain, isPrimary: tenantDomains.isPrimary, verifiedAt: tenantDomains.verifiedAt })
        .from(tenantDomains)
        .where(eq(tenantDomains.tenantId, tenantId));
      const recentAudit = await tx
        .select({ action: auditLogs.action, createdAt: auditLogs.createdAt, actorEmail: auditLogs.actorEmail })
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, tenantId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(10);
      return {
        tenant,
        subscription: subscription?.planName
          ? { plan: subscription.planName, planCode: subscription.planCode, status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd, priceMonthly: subscription.planPrice }
          : null,
        usage: usage.rows[0] ?? { member_count: 0, branch_count: 0 },
        domains: domainRows,
        recentAudit,
      };
    });
  }

  /** Approve / suspend / reactivate a tenant. Audit-logged. */
  async setTenantStatus(tenantId: string, status: 'active' | 'suspended' | 'pending', actorId: string, actorEmail: string) {
    if (!['active', 'suspended', 'pending'].includes(status)) {
      throw new BadRequestException('Invalid status.');
    }
    const result = await runAsPlatform(this.db, async (tx) => {
      const tenant = await this.getTenantOrThrow(tx, tenantId);
      const [updated] = await tx
        .update(tenants)
        .set({ status, updatedAt: new Date() })
        .where(eq(tenants.id, tenantId))
        .returning({ id: tenants.id, name: tenants.name, slug: tenants.slug, status: tenants.status });
      return { before: tenant.status, after: updated };
    });
    await this.audit.record({
      action: `tenant.status.${status}`,
      tenantId,
      actorId,
      actorEmail,
      resourceType: 'tenant',
      resourceId: tenantId,
      metadata: { from: result.before, to: status },
    });
    return result.after;
  }

  /** Change a tenant's plan. History is preserved in the audit trail. */
  async changePlan(tenantId: string, planCode: string, actorId: string, actorEmail: string) {
    const result = await runAsPlatform(this.db, async (tx) => {
      await this.getTenantOrThrow(tx, tenantId);
      const [plan] = await tx
        .select({ id: subscriptionPlans.id, code: subscriptionPlans.code, name: subscriptionPlans.name })
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.code, planCode))
        .limit(1);
      if (!plan) throw new NotFoundException('Plan not found.');

      const [existing] = await tx
        .select({ id: tenantSubscriptions.id, planId: tenantSubscriptions.planId, status: tenantSubscriptions.status })
        .from(tenantSubscriptions)
        .where(eq(tenantSubscriptions.tenantId, tenantId))
        .limit(1);

      if (existing) {
        const [updated] = await tx
          .update(tenantSubscriptions)
          .set({ planId: plan.id, status: 'active' })
          .where(eq(tenantSubscriptions.id, existing.id))
          .returning({ id: tenantSubscriptions.id, status: tenantSubscriptions.status });
        return { plan, subscription: updated, previousPlanId: existing.planId };
      }
      const [created] = await tx
        .insert(tenantSubscriptions)
        .values({ tenantId, planId: plan.id, status: 'active' })
        .returning({ id: tenantSubscriptions.id, status: tenantSubscriptions.status });
      return { plan, subscription: created, previousPlanId: null };
    });

    await this.audit.record({
      action: 'tenant.subscription.changed',
      tenantId,
      actorId,
      actorEmail,
      resourceType: 'subscription',
      resourceId: tenantId,
      metadata: { planCode, previousPlanId: result.previousPlanId },
    });
    return { plan: result.plan.name, planCode: result.plan.code, status: result.subscription.status };
  }

  /**
   * Full tenant data export (JSON) — data portability for offboarding.
   * Runs in the tenant's own context to read tenant-owned rows; every export
   * is audit-logged. This is the tenant's data handed back to the tenant.
   */
  /**
   * C3 (audit 1): a COMPLETE, owner-authorised data export.
   *
   * Two-step, dual-control: the first call mints a one-time authorisation
   * code and EMAILS it to the church's owner — the export is only returned
   * when that code comes back (the owner shares it with platform staff
   * through their own channel). No code, no church data — platform staff
   * alone can no longer pull member/donor rows.
   *
   * The payload itself exports EVERY tenant table (introspected — members,
   * pastoral, welfare, children, giving, ledger, receipts, attendance …),
   * not just counts.
   */
  async requestTenantExport(tenantId: string, actorId: string, actorEmail: string) {
    const [owner] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .select({ userId: tenantMemberships.userId })
        .from(tenantMemberships)
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.isOwner, true)))
        .limit(1),
    );
    if (!owner) throw new BadRequestException('This church has no owner to authorise the export.');
    const token = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await runAsTenant(this.db, tenantId, async (tx) => {
      await tx.insert(authActionTokens).values({
        userId: owner.userId,
        purpose: 'tenant_export',
        tokenHash: hashToken(token),
        expiresAt,
      });
    });
    await this.mail.send({
      to: (await runAsTenant(this.db, tenantId, async (tx) => {
        const [u] = await tx
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, owner.userId))
          .limit(1);
        return u?.email ?? '';
      })),
      subject: 'Authorise your church data export',
      text:
        `A full data export of your church was requested through Church Connect support.\n\n` +
        `Share this one-time code with the operator you are speaking with — it works for 30 minutes:\n\n${token}\n\n` +
        `If you did not expect this, ignore this email; nothing is shared without the code.`,
      html: `<p>A full data export of your church was requested through Church Connect support.</p>` +
        `<p>Share this one-time code with the operator you are speaking with — it works for 30 minutes:</p>` +
        `<p><strong>${token}</strong></p><p>If you did not expect this, ignore this email; nothing is shared without the code.</p>`,
    });
    await this.audit.record({
      action: 'tenant.export_authorisation_requested',
      tenantId,
      actorId,
      actorEmail,
      resourceType: 'tenant',
      resourceId: tenantId,
      metadata: { expiresAt: expiresAt.toISOString() },
    });
    return { status: 'awaiting_owner_authorisation' as const, expiresAt: expiresAt.toISOString() };
  }

  /** C3: redeem the owner's one-time code and return the COMPLETE export. */
  async exportTenantData(tenantId: string, actorId: string, actorEmail: string, ownerCode?: string) {
    if (!ownerCode) {
      return this.requestTenantExport(tenantId, actorId, actorEmail);
    }
    // Single-use redemption of the owner's code.
    const tokenRow = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .update(authActionTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(authActionTokens.tokenHash, hashToken(ownerCode)),
            eq(authActionTokens.purpose, 'tenant_export'),
            isNull(authActionTokens.usedAt),
            sql`${authActionTokens.expiresAt} > now()`,
          ),
        )
        .returning({ userId: authActionTokens.userId });
      return row ?? null;
    });
    if (!tokenRow) {
      throw new UnauthorizedException(
        'The owner authorisation code is invalid, expired or already used. Request a new export.',
      );
    }
    const [ownerMembership] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx.select({ isOwner: tenantMemberships.isOwner })
        .from(tenantMemberships)
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.userId, tokenRow.userId)))
        .limit(1),
    tokenRow.userId);
    if (!ownerMembership?.isOwner) throw new UnauthorizedException('The export code was not issued to this church owner.');

    const registry = await runAsPlatform(this.db, async (tx) => {
      const tenant = await this.getTenantOrThrow(tx, tenantId);
      const [branding] = await tx.select().from(tenantBranding).where(eq(tenantBranding.tenantId, tenantId)).limit(1);
      const [settings] = await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1);
      const domainRows = await tx.select().from(tenantDomains).where(eq(tenantDomains.tenantId, tenantId));
      const planRows = await tx
        .select({ planCode: subscriptionPlans.code, status: tenantSubscriptions.status, periodEnd: tenantSubscriptions.currentPeriodEnd })
        .from(tenantSubscriptions)
        .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, tenantSubscriptions.planId))
        .where(eq(tenantSubscriptions.tenantId, tenantId));
      return { tenant, branding: branding ?? null, settings: settings ?? null, domains: domainRows, subscription: planRows[0] ?? null };
    });

    // C3: export every tenant table plus safe account fields and media files.
    // Login hashes, MFA secrets, sessions and provider credentials are never
    // included in the tenant portability export.
    const tables = await runAsTenant(this.db, tenantId, async (tx) => {
      const list = await tx.execute<{ table_name: string }>(sql`
        SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
           AND table_name IN (
             SELECT DISTINCT table_name FROM information_schema.columns
              WHERE table_schema = 'public' AND column_name = 'tenant_id'
           )
         ORDER BY table_name`);
      const result: Record<string, unknown[]> = {};
      for (const row of list.rows as unknown as { table_name: string }[]) {
        const data = await tx.execute(sql`SELECT * FROM ${sql.identifier(row.table_name)} WHERE tenant_id = ${tenantId}`);
        result[row.table_name] = data.rows as unknown[];
      }
      return result;
    });

    // Daraja credentials remain usable even when encrypted; portability
    // exports include account settings but never credential material.
    const darajaSecretColumns = new Set([
      'consumer_key_encrypted',
      'consumer_secret_encrypted',
      'passkey_encrypted',
      'initiator_name_encrypted',
      'security_credential_encrypted',
    ]);
    tables.tenant_mpesa_settings = (tables.tenant_mpesa_settings ?? []).map((value) =>
      Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => !darajaSecretColumns.has(key))),
    );

    const accounts = await runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .select({
          userId: users.id,
          email: users.email,
          phone: users.phone,
          status: users.status,
          emailVerifiedAt: users.emailVerifiedAt,
          createdAt: users.createdAt,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
          displayName: userProfiles.displayName,
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
        .where(eq(tenantMemberships.tenantId, tenantId)),
    tokenRow.userId);

    const encryptionKey = process.env.ENCRYPTION_KEY ?? DEVELOPMENT_ENCRYPTION_KEY;
    tables.pastoral_case_notes = (tables.pastoral_case_notes ?? []).map((value) => {
      const row = value as Record<string, unknown>;
      const { encrypted_content, ...rest } = row;
      return { ...rest, content: typeof encrypted_content === 'string' ? decryptContent(encrypted_content, encryptionKey) : null };
    });
    tables.safeguarding_incidents = (tables.safeguarding_incidents ?? []).map((value) => {
      const row = value as Record<string, unknown>;
      const { encrypted_description, ...rest } = row;
      return { ...rest, description: typeof encrypted_description === 'string' ? decryptContent(encrypted_description, encryptionKey) : null };
    });
    const files = (tables.media_assets ?? []).map((value) => {
      const row = value as Record<string, unknown>;
      try {
        return { ...row, contentBase64: readMediaFile(String(row.storage_key ?? '')).toString('base64') };
      } catch {
        return { ...row, contentBase64: null, contentUnavailable: true };
      }
    });

    await this.audit.record({
      action: 'tenant.export',
      tenantId,
      actorId,
      actorEmail,
      resourceType: 'tenant',
      resourceId: tenantId,
      metadata: { scope: 'full data export (offboarding/portability)' },
    });

    const counts = Object.fromEntries(
      Object.entries(tables).map(([name, rows]) => [name, rows.length]),
    );
    return {
      exportedAt: new Date().toISOString(),
      format: 'church-connect/tenant-export/3',
      registry: { ...registry, accounts },
      counts,
      tables,
      files,
    };
  }

  /**
   * Tenant offboarding: irreversible deletion of the tenant and all of its
   * data (cascades). Requires typing the tenant slug as confirmation.
   * The audit entry survives (tenant_id is set null by the cascade).
   */
  async offboardTenant(tenantId: string, confirmSlug: string, actorId: string, actorEmail: string) {
    const tenant = await runAsPlatform(this.db, async (tx) => this.getTenantOrThrow(tx, tenantId));
    if (confirmSlug !== tenant.slug) {
      throw new BadRequestException('Confirmation slug does not match the tenant. Offboarding aborted.');
    }
    await this.audit.record({
      action: 'tenant.offboarded',
      tenantId,
      actorId,
      actorEmail,
      resourceType: 'tenant',
      resourceId: tenantId,
      metadata: { name: tenant.name, slug: tenant.slug, confirmed: true },
    });
    // C3 (audit 1): offboarding SOFT-DELETES. The tenant and all data stay
    // for a 30-day retention window (access is cut immediately — the scope
    // guard rejects non-active tenants); the hard purge after the window is
    // a separate, audited step (see the daily automation's purge rule).
    // The old immediate cascade is what made offboarding FAIL for churches
    // with ledger entries and left no undo window at all.
    const purgeNotBefore = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    await runAsPlatform(this.db, async (tx) => {
      await tx
        .update(tenants)
        .set({ status: 'offboarded', offboardedAt: new Date(), purgeNotBefore, updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));
    });
    return { ok: true, offboarded: tenant.slug, purgeNotBefore: purgeNotBefore.toISOString() };
  }

  /** Restore access and clear the purge deadline during the 30-day window. */
  async restoreOffboardedTenant(tenantId: string, actorId: string, actorEmail: string) {
    const restored = await runAsPlatform(this.db, async (tx) => {
      const tenant = await this.getTenantOrThrow(tx, tenantId);
      if (tenant.status !== 'offboarded' || !tenant.purgeNotBefore || tenant.purgeNotBefore.getTime() <= Date.now()) {
        throw new BadRequestException('This church is outside the recovery window or is not offboarded.');
      }
      const [row] = await tx
        .update(tenants)
        .set({ status: 'active', offboardedAt: null, purgeNotBefore: null, updatedAt: new Date() })
        .where(eq(tenants.id, tenantId))
        .returning({ id: tenants.id, name: tenants.name, slug: tenants.slug, status: tenants.status });
      return row;
    });
    await this.audit.record({
      action: 'tenant.offboarding_restored',
      tenantId,
      actorId,
      actorEmail,
      resourceType: 'tenant',
      resourceId: tenantId,
      metadata: { status: 'active' },
    });
    return restored;
  }

  /** Platform-wide audit feed (append-only). */
  async auditFeed(query: { page?: number; pageSize?: number }) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 50, 200);
    return runAsPlatform(this.db, async (tx) => {
      const rows = await tx
        .select({
          id: auditLogs.id,
          tenantId: auditLogs.tenantId,
          action: auditLogs.action,
          actorEmail: auditLogs.actorEmail,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      const [total] = await tx.select({ count: sql<number>`count(*)::int` }).from(auditLogs);
      return { items: rows, total: total?.count ?? 0, page, pageSize };
    });
  }

  /** Plan catalog with subscriber counts. */
  async plans() {
    return runAsPlatform(this.db, async (tx) => {
      const rows = await tx
        .select({
          id: subscriptionPlans.id,
          code: subscriptionPlans.code,
          name: subscriptionPlans.name,
          priceMonthly: subscriptionPlans.monthlyPrice,
          currency: subscriptionPlans.currency,
          maxMembers: subscriptionPlans.maxMembers,
          features: subscriptionPlans.features,
          isActive: subscriptionPlans.isActive,
          subscribers: sql<number>`(SELECT count(*)::int FROM tenant_subscriptions ts WHERE ts.plan_id = subscription_plans.id AND ts.status = 'active')`,
        })
        .from(subscriptionPlans)
        .orderBy(asc(subscriptionPlans.sortOrder));
      return { items: rows };
    });
  }
}
