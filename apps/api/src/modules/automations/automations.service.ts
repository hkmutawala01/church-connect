import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  type Db,
  automationRules,
  AUTOMATION_RECIPIENTS,
  AUTOMATION_TRIGGERS,
  runAsTenant,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';

export interface AutomationRuleInput {
  name: string;
  trigger: string;
  params?: Record<string, unknown>;
  recipients?: string;
  title: string;
  body: string;
  enabled?: boolean;
}

export interface AutomationRuleView {
  id: string;
  name: string;
  trigger: string;
  params: Record<string, unknown>;
  recipients: string;
  title: string;
  body: string;
  enabled: boolean;
  lastRunAt: string | null;
  notificationsCreated: number;
  createdAt: string;
}

export type DbOrTx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Automations (R3): a deliberately small, honest rules engine.
 *
 * A rule = TRIGGER (a condition the tenant's own data can answer) + ACTION
 * (an in-app notification, plus device push for the same title/body). The
 * daily runner in JobService evaluates enabled rules per tenant. Idempotency:
 * one notification per (member, `automation.<trigger>`, calendar day).
 *
 * What this engine deliberately does NOT do: no free-form cron, no
 * arbitrary SQL from users, no confidential content in notifications.
 */
@Injectable()
export class AutomationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  // ── CRUD (staff-facing) ───────────────────────────────────────────────

  async listRules(tenantId: string): Promise<AutomationRuleView[]> {
    const rows = await runAsTenant(this.db, tenantId, (tx) =>
      tx.select().from(automationRules).where(eq(automationRules.tenantId, tenantId)),
    );
    return rows.map((rule) => this.toView(rule));
  }

  async createRule(tenantId: string, userId: string, input: AutomationRuleInput): Promise<AutomationRuleView> {
    if (!AUTOMATION_TRIGGERS.includes(input.trigger as never)) {
      throw new NotFoundException(`Unknown trigger. Supported: ${AUTOMATION_TRIGGERS.join(', ')}`);
    }
    if (!AUTOMATION_RECIPIENTS.includes(input.recipients as never)) {
      input.recipients = 'owner';
    }
    const [rule] = await runAsTenant(this.db, tenantId, (tx) =>
      tx
      .insert(automationRules)
      .values({
        tenantId,
        name: input.name,
        trigger: input.trigger,
        params: this.sanitizeParams(input.trigger, input.params),
        recipients: input.recipients ?? 'owner',
        title: input.title,
        body: input.body,
        enabled: input.enabled ?? true,
      })
      .returning(),
    );
    await this.audit.record({
      action: 'automations.rule_create',
      tenantId,
      actorId: userId,
      resourceType: 'automation_rule',
      resourceId: rule.id,
    });
    return this.toView(rule);
  }

  async updateRule(
    tenantId: string,
    userId: string,
    ruleId: string,
    patch: Partial<AutomationRuleInput>,
  ): Promise<AutomationRuleView> {
    const [existing] = await runAsTenant(this.db, tenantId, (tx) =>
      tx
        .select()
        .from(automationRules)
        .where(and(eq(automationRules.id, ruleId), eq(automationRules.tenantId, tenantId)))
        .limit(1),
    );
    if (!existing) throw new NotFoundException('Rule not found.');

    const [rule] = await runAsTenant(this.db, tenantId, (tx) =>
      tx
      .update(automationRules)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.recipients !== undefined ? { recipients: patch.recipients } : {}),
        ...(patch.params !== undefined ? { params: this.sanitizeParams(existing.trigger, patch.params) } : {}),
        updatedAt: new Date(),
      })
        .where(and(eq(automationRules.id, ruleId), eq(automationRules.tenantId, tenantId)))
        .returning(),
    );
    await this.audit.record({
      action: 'automations.rule_update',
      tenantId,
      actorId: userId,
      resourceType: 'automation_rule',
      resourceId: ruleId,
    });
    return this.toView(rule);
  }

  async deleteRule(tenantId: string, userId: string, ruleId: string): Promise<void> {
    const deleted = await runAsTenant(this.db, tenantId, (tx) =>
      tx
        .delete(automationRules)
        .where(and(eq(automationRules.id, ruleId), eq(automationRules.tenantId, tenantId)))
        .returning({ id: automationRules.id }),
    );
    if (deleted.length === 0) throw new NotFoundException('Rule not found.');
    await this.audit.record({
      action: 'automations.rule_delete',
      tenantId,
      actorId: userId,
      resourceType: 'automation_rule',
      resourceId: ruleId,
    });
  }

  // ── Evaluation (called by the job worker) ─────────────────────────────

  /**
   * Evaluates one rule inside the tenant context and inserts idempotent
   * notifications. Returns the member ids that were notified (the caller
   * fans out device push) and how many notifications were created.
   */
  async evaluateRule(tx: DbOrTx, tenantId: string, rule: {
    id: string;
    trigger: string;
    params: unknown;
    recipients: string;
    title: string;
    body: string;
  }): Promise<{ notified: string[]; created: number }> {
    const today = new Date().toISOString().slice(0, 10);
    const notificationType = `automation.${rule.trigger}`;

    const findings = await this.findTriggerMatches(tx, tenantId, rule.trigger, rule.params);
    if (findings.count === 0) return { notified: [], created: 0 };

    const targets = await this.resolveRecipients(tx, tenantId, rule.recipients, findings);
    if (targets.length === 0) return { notified: [], created: 0 };

    const body = rule.body.replace(/\{count\}/g, String(findings.count));
    let created = 0;
    for (const memberId of targets) {
      const already = await tx.execute<{ id: string }>(sql`
        SELECT id FROM notifications
         WHERE member_id = ${memberId} AND type = ${notificationType}
           AND created_at::date = ${today}::date
         LIMIT 1
      `);
      if (already.rows.length > 0) continue;
      await tx.execute(
        sql`INSERT INTO notifications (tenant_id, member_id, type, title, body) VALUES (${tenantId}, ${memberId}, ${notificationType}, ${rule.title}, ${body})`,
      );
      created += 1;
    }

    if (created > 0) {
      await tx.execute(
        sql`UPDATE automation_rules SET last_run_at = now(), notifications_created = ((notifications_created::int) + ${created})::text WHERE id = ${rule.id}`,
      );
    }
    return { notified: targets, created };
  }

  /** The data conditions each trigger can honestly answer. */
  private async findTriggerMatches(
    tx: DbOrTx,
    tenantId: string,
    trigger: string,
    params: unknown,
  ): Promise<{ count: number; assignedMemberIds: string[] }> {
    if (trigger === 'visitor_followups_overdue') {
      const rows = await tx.execute<{ count: number; assigned: string[] }>(sql`
        SELECT count(*)::int AS count,
               array_agg(DISTINCT assigned_to_member_id) FILTER (WHERE assigned_to_member_id IS NOT NULL) AS assigned
          FROM visitor_followups
         WHERE tenant_id = ${tenantId} AND status = 'pending'
           AND due_at IS NOT NULL AND due_at < now()::date
      `);
      const row = rows.rows[0];
      return { count: row?.count ?? 0, assignedMemberIds: (row?.assigned ?? []) as string[] };
    }

    if (trigger === 'giving_lapsed') {
      const months = this.intParam(params, 'months', 6);
      const rows = await tx.execute<{ count: number }>(sql`
        SELECT count(*)::int AS count
          FROM members m
         WHERE m.tenant_id = ${tenantId} AND m.status = 'member'
           AND m.joined_at < now() - (${months} || ' months')::interval
           AND NOT EXISTS (
             SELECT 1 FROM donations d
              WHERE d.member_id = m.id AND d.tenant_id = ${tenantId}
                AND d.status = 'completed'
                AND d.donation_date >= (now() - (${months} || ' months')::interval)::date
           )
      `);
      return { count: rows.rows[0]?.count ?? 0, assignedMemberIds: [] };
    }

    // pastoral_case_stale
    const days = this.intParam(params, 'days', 14);
    const rows = await tx.execute<{ count: number; assigned: string[] }>(sql`
      SELECT count(*)::int AS count,
             array_agg(DISTINCT assigned_pastor_member_id) FILTER (WHERE assigned_pastor_member_id IS NOT NULL) AS assigned
        FROM pastoral_cases
       WHERE tenant_id = ${tenantId} AND status IN ('open', 'in_progress')
         AND created_at < now() - (${days} || ' days')::interval
    `);
    const row = rows.rows[0];
    return { count: row?.count ?? 0, assignedMemberIds: (row?.assigned ?? []) as string[] };
  }

  private async resolveRecipients(
    tx: DbOrTx,
    tenantId: string,
    recipients: string,
    findings: { assignedMemberIds: string[] },
  ): Promise<string[]> {
    if (recipients === 'assigned') {
      return [...new Set(findings.assignedMemberIds)];
    }
    if (recipients === 'pastors') {
      const rows = await tx.execute<{ member_id: string }>(sql`
        SELECT DISTINCT m.id AS member_id
          FROM members m
          JOIN users u ON u.id = m.user_id
          JOIN user_roles ur ON ur.user_id = u.id AND ur.tenant_id = ${tenantId}
          JOIN roles r ON r.id = ur.role_id
         WHERE m.tenant_id = ${tenantId} AND m.user_id IS NOT NULL
           AND (r.key LIKE '%pastor%' OR r.key = 'church_owner')
      `);
      return rows.rows.map((r) => r.member_id);
    }
    // 'owner' (default): the church owner's member record.
    const rows = await tx.execute<{ member_id: string }>(sql`
      SELECT m.id AS member_id
        FROM tenant_memberships tm
        JOIN members m ON m.tenant_id = tm.tenant_id AND m.user_id = tm.user_id
       WHERE tm.tenant_id = ${tenantId} AND tm.is_owner = true
       LIMIT 1
    `);
    return rows.rows.map((r) => r.member_id);
  }

  private intParam(params: unknown, key: string, fallback: number): number {
    const value = (params as Record<string, unknown> | null)?.[key];
    const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) return fallback;
    return Math.floor(parsed);
  }

  private sanitizeParams(trigger: string, params?: Record<string, unknown>): Record<string, number> {
    if (trigger === 'giving_lapsed') return { months: this.intParam(params, 'months', 6) };
    if (trigger === 'pastoral_case_stale') return { days: this.intParam(params, 'days', 14) };
    return {};
  }

  private toView(rule: typeof automationRules.$inferSelect): AutomationRuleView {
    return {
      id: rule.id,
      name: rule.name,
      trigger: rule.trigger,
      params: (rule.params ?? {}) as Record<string, unknown>,
      recipients: rule.recipients,
      title: rule.title,
      body: rule.body,
      enabled: rule.enabled,
      lastRunAt: rule.lastRunAt ? rule.lastRunAt.toISOString() : null,
      notificationsCreated: Number.parseInt(rule.notificationsCreated ?? '0', 10) || 0,
      createdAt: rule.createdAt.toISOString(),
    };
  }
}
