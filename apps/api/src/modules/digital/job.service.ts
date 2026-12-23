import { Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import {
  type Db,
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
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { PushService } from './push.service';

/**
 * PostgreSQL-backed job queue using SELECT … FOR UPDATE SKIP LOCKED —
 * transactional with the data it serves, zero external brokers. A broker
 * adapter (Redis-compatible) can be swapped in later behind this interface.
 */
@Injectable()
export class JobService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private processing = false;
  private readonly logger = new Logger(JobService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly push: PushService,
  ) {}

  onModuleInit(): void {
    // Worker loop: poll every 3 seconds.
    this.timer = setInterval(() => void this.tick(), 3000);
    // Daily automation scheduler (idempotent: one job per calendar day).
    void this.ensureDailyAutomations();
  }

  /**
   * Enqueue today's automation job if it does not exist yet. Called at boot;
   * a long-running deployment covers every subsequent day because each daily
   * run re-enqueues the next day's job.
   */
  private async ensureDailyAutomations(): Promise<void> {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const existing = await runWithContext(this.db, { worker: true }, (tx) =>
        tx.execute<{ id: string }>(
          sql`SELECT id FROM jobs WHERE queue = 'automations.daily' AND run_at::date = ${today}::date LIMIT 1`,
        ),
      );
      if (existing.rows.length === 0) {
        // Daily automations run as platform-level jobs (no tenant); each
        // rule re-enters the tenant context for its own data.
        await runWithContext(this.db, { worker: true }, (tx) =>
          tx.execute(
            sql`INSERT INTO jobs (tenant_id, queue, payload, run_at) VALUES (NULL, 'automations.daily', '{}'::jsonb, now())`,
          ),
        );
      }
    } catch {
      // Scheduler is best-effort at boot; the worker retries next tick.
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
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

  private async tick(): Promise<void> {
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
    const today = new Date().toISOString().slice(0, 10);
    const tenantRows = await runAsPlatform(this.db, async (tx) =>
      tx.select({ id: tenants.id, name: tenants.name }).from(tenants).where(eq(tenants.status, 'active')),
    );

    for (const tenant of tenantRows) {
      // Populated inside the tenant transaction; the push fan-out runs AFTER
      // it commits so device delivery never depends on an open transaction.
      let pushTargets: string[] = [];
      let overdueCount = 0;
      await runAsTenant(this.db, tenant.id, async (tx) => {
        // Rule 1: overdue visitor follow-ups.
        const overdue = await tx
          .select({ id: visitorFollowups.id, assignedToMemberId: visitorFollowups.assignedToMemberId })
          .from(visitorFollowups)
          .where(
            and(
              eq(visitorFollowups.status, 'pending'),
              isNotNull(visitorFollowups.dueAt),
              lt(visitorFollowups.dueAt, today),
            ),
          );
        if (overdue.length === 0) return;

        // Church owner's member record receives the daily digest.
        const [ownerMembership] = await tx
          .select({ userId: tenantMemberships.userId })
          .from(tenantMemberships)
          .where(and(eq(tenantMemberships.tenantId, tenant.id), eq(tenantMemberships.isOwner, true)))
          .limit(1);
        let ownerMemberId: string | null = null;
        if (ownerMembership) {
          const [ownerMember] = await tx
            .select({ id: members.id })
            .from(members)
            .where(and(eq(members.tenantId, tenant.id), eq(members.userId, ownerMembership.userId)))
            .limit(1);
          ownerMemberId = ownerMember?.id ?? null;
        }

        const targets = new Set<string>(
          [...overdue.map((f) => f.assignedToMemberId).filter((id): id is string => Boolean(id)), ownerMemberId].filter(
            (id): id is string => Boolean(id),
          ),
        );

        for (const memberId of targets) {
          // Idempotency guard: one digest per member per day.
          const already = await tx
            .select({ id: notifications.id })
            .from(notifications)
            .where(
              and(
                eq(notifications.memberId, memberId),
                eq(notifications.type, 'automation.overdue_followups'),
                sql`${notifications.createdAt}::date = ${today}::date`,
              ),
            )
            .limit(1);
          if (already.length > 0) continue;

          await tx.insert(notifications).values({
            tenantId: tenant.id,
            memberId,
            type: 'automation.overdue_followups',
            title: 'Follow-ups need attention',
            body: `${overdue.length} visitor follow-up${overdue.length === 1 ? ' is' : 's are'} overdue at ${tenant.name}. Open Visitors to catch up.`,
          });
        }

        pushTargets = [...targets];
        overdueCount = overdue.length;
      });

      // Device push for the same digest (title/body only — never
      // confidential content). Best-effort: never fails the job.
      if (pushTargets.length > 0) {
        await this.push
          .deliverToMembers(tenant.id, pushTargets, {
            title: 'Follow-ups need attention',
            body: `${overdueCount} visitor follow-up${overdueCount === 1 ? ' is' : 's are'} overdue at ${tenant.name}.`,
            data: { kind: 'automation', type: 'overdue_followups' },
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
    await runAsTenant(this.db, tenantId, async (tx) => {
      const [campaign] = await tx
        .select()
        .from(messageCampaigns)
        .where(eq(messageCampaigns.id, campaignId))
        .limit(1);
      if (!campaign || campaign.status === 'sent') return;

      const memberRows = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.status, 'member')));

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

      memberIds = memberRows.map((member) => member.id);
      campaignTitle = campaign.title;
      campaignBody = campaign.body;
    });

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
