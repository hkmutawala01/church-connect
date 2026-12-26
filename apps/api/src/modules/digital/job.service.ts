import { Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import {
  type Db,
  automationRules,
  jobs,
  members,
  messageCampaigns,
  messageRecipients,
  notifications,
  runAsPlatform,
  runAsTenant,
  runWithContext,
  tenants,
  tenantMemberships,
  visitorFollowups,
  users,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { AutomationService } from '../automations/automations.service';
import { PushService } from './push.service';
import { MailService } from '../../common/mail.service';
import { AuditService } from '../../common/audit.service';

/**
 * PostgreSQL-backed job queue using SELECT … FOR UPDATE SKIP LOCKED —
 * transactional with the data it serves, zero external brokers. A broker
 * adapter (Redis-compatible) can be swapped in later behind this interface.
 */
@Injectable()
export class JobService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private pruneTimer: NodeJS.Timeout | null = null;
  private processing = false;
  private readonly logger = new Logger(JobService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly push: PushService,
    private readonly automations: AutomationService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    // Worker loop: poll every 3 seconds.
    this.timer = setInterval(() => void this.tick(), 3000);
    // Audit round 4, M8: expired rate-limit windows pile up forever without
    // a cleaner — prune them periodically (the table is small, the sweep is
    // cheap, and failures never break the job loop).
    this.pruneTimer = setInterval(() => {
      void this.db
        .execute(sql`DELETE FROM rate_limit_counters WHERE window_start < now() - interval '1 day'`)
        .catch((error: unknown) => this.logger?.warn?.(`rate-limit prune failed: ${String(error)}`));
    }, 60 * 60 * 1000);
    this.pruneTimer.unref?.();
    // Daily automation scheduler (idempotent: one job per calendar day).
    void this.ensureDailyAutomations();
  }

  /**
   * Enqueue today's automation job if it does not exist yet. Called at boot;
   * a long-running deployment covers every subsequent day because each daily
   * run re-enqueues the next day's job.
   */
  private async ensureDailyAutomations(daysAhead = 0): Promise<void> {
    try {
      const target = new Date(Date.now() + daysAhead * 24 * 3600 * 1000);
      const targetDate = target.toISOString().slice(0, 10);
      const existing = await runWithContext(this.db, { worker: true }, (tx) =>
        tx.execute<{ id: string }>(
          sql`SELECT id FROM jobs WHERE queue = 'automations.daily' AND run_at::date = ${targetDate}::date LIMIT 1`,
        ),
      );
      if (existing.rows.length === 0) {
        // Daily automations run as platform-level jobs (no tenant); each
        // rule re-enters the tenant context for its own data. run_at is the
        // TARGET DAY itself (today's job runs now; tomorrow's is scheduled
        // for tomorrow) — inserting with now() would make the worker claim
        // it immediately and loop.
        await runWithContext(this.db, { worker: true }, (tx) =>
          tx.execute(
            sql`INSERT INTO jobs (tenant_id, queue, payload, run_at)
                SELECT NULL, 'automations.daily', '{}'::jsonb, now() + ${daysAhead} * interval '1 day'
                 WHERE NOT EXISTS (
                   SELECT 1 FROM jobs
                    WHERE queue = 'automations.daily' AND run_at::date = ${targetDate}::date
                 )`,
          ),
        );
      }
    } catch {
      // Scheduler is best-effort at boot; the worker retries next tick.
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pruneTimer) clearInterval(this.pruneTimer);
  }

  async enqueue(tenantId: string | null, queue: string, payload: Record<string, unknown>, runAt?: Date): Promise<string> {
    // Job rows are tenant-owned: insert inside the tenant context (via the
    // transaction handle) so RLS admits them.
    const { runAsTenant } = await import('@church-connect/database');
    if (!tenantId) {
      const [job] = await this.db
        .insert(jobs)
        .values({ tenantId: null, queue, payload, runAt: runAt ?? new Date() })
        .returning({ id: jobs.id });
      return job.id;
    }
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [job] = await tx
        .insert(jobs)
        .values({ tenantId, queue, payload, runAt: runAt ?? new Date() })
        .returning({ id: jobs.id });
      return job.id;
    });
  }

  /** H18: any database error inside the tick is contained here — the worker
   * keeps serving; the error is logged, never thrown into the interval. */
  private async tick(): Promise<void> {
    try {
      await this.runTick();
    } catch (error) {
      console.error('[jobs] tick failed (worker continues):', error instanceof Error ? error.message : error);
    }
  }

  private async runTick(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      const claimed = await runWithContext(this.db, { worker: true }, (tx) =>
        tx.execute<{ id: string; tenant_id: string | null; queue: string; payload: Record<string, unknown> }>(sql`
          UPDATE jobs SET status = 'processing', locked_at = now(), attempts = attempts + 1
           WHERE id = (
             SELECT id FROM jobs
              WHERE status = 'queued' AND run_at <= now()
              ORDER BY run_at
              FOR UPDATE SKIP LOCKED
              LIMIT 1
           )
          RETURNING id, tenant_id, queue, payload
        `),
      );
      const job = claimed.rows[0];
      if (!job) return;
      try {
        await this.run(job.id, job.tenant_id, job.queue, job.payload);
        await runWithContext(this.db, { worker: true }, (tx) =>
          tx.execute(sql`UPDATE jobs SET status = 'done', finished_at = now() WHERE id = ${job.id}`),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await runWithContext(this.db, { worker: true }, (tx) =>
          tx.execute(
            sql`UPDATE jobs SET status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'queued' END, error = ${message}, locked_at = NULL WHERE id = ${job.id}`,
          ),
        );
      }
    } finally {
      this.processing = false;
    }
  }

  private async run(jobId: string, tenantId: string | null, queue: string, payload: Record<string, unknown>): Promise<void> {
    if (queue === 'campaign.dispatch') {
      await this.dispatchCampaign(String(payload.campaignId), tenantId);
      return;
    }
    if (queue === 'automations.daily') {
      await this.runDailyAutomations();
      return;
    }
    throw new Error(`Unknown queue: ${queue}`);
  }

  /**
   * Built-in daily automation rules (PART 12 of the product spec).
   * Each rule runs inside the tenant's own context; results are in-app
   * notifications only — never confidential content in pushes.
   *
   * Rules:
   *   1. Overdue visitor follow-up reminders → assigned member + church owner.
   *   2. Plan renewal watch → owner is notified when a subscription expires
   *      within 14 days.
   * Idempotency: one notification per (member, type, day).
   */
  private async runDailyAutomations(): Promise<void> {
    // H16 (audit 1): every completed daily run enqueues TOMORROW's job —
    // automations must survive the first 24 hours of a deployment instead
    // of stopping at the boot-time enqueue.
    await this.ensureDailyAutomations(1);
    // C3: purge offboarded tenants whose retention window has passed.
    const purgedTenants = await this.purgeOffboardedTenants();
    if (purgedTenants > 0) this.logger.log(`purged ${purgedTenants} offboarded tenant(s) past the retention window`);
    const today = new Date().toISOString().slice(0, 10);
    const tenantRows = await runAsPlatform(this.db, async (tx) =>
      tx.select({ id: tenants.id, name: tenants.name }).from(tenants).where(eq(tenants.status, 'active')),
    );

    for (const tenant of tenantRows) {
      // Rule-driven (R3): every enabled automation rule the tenant
      // configured, evaluated in the tenant's own context. When a church has
      // no rules yet, the built-in default (pre-R3 behaviour) still runs:
      // overdue visitor follow-ups to the church owner.
      let pushTargets: string[] = [];
      await runAsTenant(this.db, tenant.id, async (tx) => {
        const rules = await tx
          .select()
          .from(automationRules)
          .where(and(eq(automationRules.tenantId, tenant.id), eq(automationRules.enabled, true)));

        const active = rules.length > 0
          ? rules.map((rule) => ({
              id: rule.id,
              trigger: rule.trigger,
              params: rule.params,
              recipients: rule.recipients,
              title: rule.title,
              body: rule.body,
            }))
          : [
              {
                id: 'builtin-visitor-followups',
                trigger: 'visitor_followups_overdue',
                params: {},
                recipients: 'owner',
                title: 'Follow-ups need attention',
                body: '{count} visitor follow-up(s) are overdue at ' + tenant.name + '. Open Visitors to catch up.',
              },
            ];

        const notified = new Set<string>();
        for (const rule of active) {
          const result = await this.automations.evaluateRule(tx as never, tenant.id, rule);
          for (const memberId of result.notified) notified.add(memberId);
        }
        pushTargets = [...notified];
      });

      // Device push for the same digests (title/body only — never
      // confidential content). Best-effort: never fails the job.
      if (pushTargets.length > 0) {
        await this.push
          .deliverToMembers(tenant.id, pushTargets, {
            title: 'Daily digest — Church Connect',
            body: 'You have automation notifications to review.',
            data: { kind: 'automation', type: 'daily_digest' },
          })
          .catch((error) =>
            this.logger.warn(`push fan-out failed for tenant ${tenant.id}: ${String(error)}`),
          );
      }
    }
  }

  /** Fan out a campaign: recipients + in-app notifications, tenant-scoped. */
  private async dispatchCampaign(campaignId: string, tenantId: string | null): Promise<void> {
    if (!tenantId) return;
    let memberIds: string[] = [];
    let campaignTitle = '';
    let campaignBody = '';
    let channel = 'in_app';
    let emailRecipients: { memberId: string; email: string; name: string }[] = [];
    await runAsTenant(this.db, tenantId, async (tx) => {
      const [campaign] = await tx
        .select()
        .from(messageCampaigns)
        .where(eq(messageCampaigns.id, campaignId))
        .limit(1);
      if (!campaign || campaign.status === 'sent') return;
      channel = campaign.channel;

      const memberRows = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.status, 'member')));

      // H20 (audit 1): the CHANNEL decides the delivery. The old code
      // created in-app notifications for every channel and marked the
      // campaign 'sent' regardless — email and SMS campaigns never reached
      // anyone.
      // Idempotent retry: a failed earlier attempt may have left recipient
      // rows behind — clear them so counts and statuses stay exact.
      await tx.delete(messageRecipients).where(eq(messageRecipients.campaignId, campaignId));

      if (channel === 'email') {
        // Email goes to members with linked ACCOUNTS; the rest are marked
        // skipped (never silently counted as delivered).
        const withEmail = await tx
          .select({
            memberId: members.id,
            email: users.email,
            name: sql<string>`${members.firstName} || ' ' || ${members.lastName}`,
          })
          .from(members)
          .innerJoin(users, eq(members.userId, users.id))
          .where(and(eq(members.tenantId, tenantId), eq(members.status, 'member')));
        emailRecipients = withEmail;
        const emailed = new Set(withEmail.map((r) => r.memberId));
        if (memberRows.length > 0) {
          await tx.insert(messageRecipients).values(
            memberRows.map((member) => ({
              tenantId,
              campaignId,
              memberId: member.id,
              deliveryStatus: emailed.has(member.id) ? 'queued' : 'skipped_no_email_account',
            })),
          );
        }
        await tx
          .update(messageCampaigns)
          .set({
            status: 'sending',
            sentAt: new Date(),
            recipientCount: memberRows.length,
            sentCount: 0,
          })
          .where(eq(messageCampaigns.id, campaignId));
      } else {
        // in_app (default): notification rows + recipients marked sent.
        if (memberRows.length > 0) {
          await tx.insert(messageRecipients).values(
            memberRows.map((member) => ({
              tenantId,
              campaignId,
              memberId: member.id,
              deliveryStatus: 'sent',
              sentAt: new Date(),
            })),
          );
          await tx.insert(notifications).values(
            memberRows.map((member) => ({
              tenantId,
              memberId: member.id,
              type: 'campaign',
              title: campaign.title,
              body: campaign.body,
            })),
          );
        }
        await tx
          .update(messageCampaigns)
          .set({
            status: 'sent',
            sentAt: new Date(),
            recipientCount: memberRows.length,
            sentCount: memberRows.length,
          })
          .where(eq(messageCampaigns.id, campaignId));
      }

      memberIds = memberRows.map((member) => member.id);
      campaignTitle = campaign.title;
      campaignBody = campaign.body;
    });

    // H20: EMAIL campaigns are delivered through the mail adapter AFTER the
    // transaction commits (never inside it); each recipient's status is
    // recorded per address, and the campaign only reaches 'sent' when the
    // sends are done.
    if (channel === 'email') {
      let sentCount = 0;
      for (const recipient of emailRecipients) {
        try {
          await this.mail.send({
            to: recipient.email,
            subject: campaignTitle,
            text: `Hello ${recipient.name},\n\n${campaignBody}\n\n— Church Connect`,
            html: `<p>Hello ${recipient.name},</p><p>${campaignBody}</p><p style="color:#667;font-size:.85rem">— Church Connect</p>`,
          });
          sentCount += 1;
          await runAsTenant(this.db, tenantId, async (tx) => {
            await tx
              .update(messageRecipients)
              .set({ deliveryStatus: 'sent', sentAt: new Date() })
              .where(and(eq(messageRecipients.campaignId, campaignId), eq(messageRecipients.memberId, recipient.memberId)));
          });
        } catch (error) {
          this.logger.warn(`email delivery failed for campaign ${campaignId} → ${recipient.email}: ${String(error)}`);
          await runAsTenant(this.db, tenantId, async (tx) => {
            await tx
              .update(messageRecipients)
              .set({ deliveryStatus: 'failed' })
              .where(and(eq(messageRecipients.campaignId, campaignId), eq(messageRecipients.memberId, recipient.memberId)));
          }).catch(() => undefined);
        }
      }
      await runAsTenant(this.db, tenantId, async (tx) => {
        await tx
          .update(messageCampaigns)
          .set({ status: 'sent', sentCount })
          .where(eq(messageCampaigns.id, campaignId));
      });
      return;
    }

    if (channel === 'sms') {
      // Defensive: creation refuses SMS (no provider is integrated), and a
      // legacy queued SMS campaign FAILS loudly instead of being marked
      // sent without delivery.
      await runAsTenant(this.db, tenantId, async (tx) => {
        await tx.update(messageCampaigns).set({ status: 'failed' }).where(eq(messageCampaigns.id, campaignId));
      });
      throw new Error('SMS delivery is not configured on this deployment — the campaign was NOT sent.');
    }

    // Device push for the campaign (title/body only). Runs AFTER the
    // transaction commits — in-app delivery must never depend on the relay.
    if (memberIds.length > 0) {
      await this.push
        .deliverToMembers(tenantId, memberIds, {
          title: campaignTitle,
          body: campaignBody,
          data: { kind: 'campaign' },
        })
        .catch((error) =>
          this.logger.warn(`push fan-out failed for campaign ${campaignId}: ${String(error)}`),
        );
    }
  }

  /**
   * C3 (audit 1): the offboarding purge. Tenants are soft-deleted first
   * (status 'offboarded', access cut immediately); this step removes the
   * data ONLY after the 30-day retention window. The ledger's cascade-safe
   * triggers (policy 0015) allow the cascade; direct edits stay blocked.
   */
  private async purgeOffboardedTenants(): Promise<number> {
    const purged = await runAsPlatform(this.db, async (tx) => {
      const rows = await tx.execute<{ id: string; slug: string }>(sql`
        DELETE FROM tenants
         WHERE status = 'offboarded' AND purge_not_before < now()
        RETURNING id, slug`);
      return rows.rows as unknown as { id: string; slug: string }[];
    });
    for (const t of purged) {
      await this.audit.record({
        action: 'tenant.purged_after_retention',
        resourceType: 'tenant',
        resourceId: t.id,
        metadata: { slug: t.slug },
      }).catch(() => undefined);
    }
    return purged.length;
  }

  /** Queue depth for monitoring surfaces. */
  async stats(): Promise<{ queued: number; processing: number; failed: number }> {
    const rows = await this.db
      .select({ status: jobs.status, count: sql<number>`count(*)::int` })
      .from(jobs)
      .groupBy(jobs.status);
    const map = new Map(rows.map((r) => [r.status, r.count]));
    return {
      queued: map.get('queued') ?? 0,
      processing: map.get('processing') ?? 0,
      failed: map.get('failed') ?? 0,
    };
  }
}
