import { Inject, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  jobs,
  members,
  messageCampaigns,
  messageRecipients,
  notifications,
  runAsTenant,
  runWithContext,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/**
 * PostgreSQL-backed job queue using SELECT … FOR UPDATE SKIP LOCKED —
 * transactional with the data it serves, zero external brokers. A broker
 * adapter (Redis-compatible) can be swapped in later behind this interface.
 */
@Injectable()
export class JobService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(@Inject(DB) private readonly db: Db) {}

  onModuleInit(): void {
    // Worker loop: poll every 3 seconds.
    this.timer = setInterval(() => void this.tick(), 3000);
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
    throw new Error(`Unknown queue: ${queue}`);
  }

  /** Fan out a campaign: recipients + in-app notifications, tenant-scoped. */
  private async dispatchCampaign(campaignId: string, tenantId: string | null): Promise<void> {
    if (!tenantId) return;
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
    });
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
