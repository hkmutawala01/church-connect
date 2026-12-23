/**
 * Automation rules (R3): tenant-configurable daily rules. Each rule pairs a
 * TRIGGER (a computable data condition) with an ACTION (in-app notification +
 * optional device push to a recipient set). The daily runner (JobService)
 * evaluates every enabled rule per tenant; idempotency is one notification
 * per (member, rule type, calendar day).
 *
 * Deliberately a small, honest rules engine: triggers the data can actually
 * support, recipients that map to real roles, actions limited to
 * notifications (never confidential content in pushes).
 */
import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './platform';

export const automationRules = pgTable(
  'automation_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** visitor_followups_overdue | giving_lapsed | pastoral_case_stale */
    trigger: text('trigger').notNull(),
    /** Trigger parameters: { months } for giving_lapsed, { days } for pastoral_case_stale. */
    params: jsonb('params').notNull().default({}),
    /** owner | assigned | pastors — who receives the notification. */
    recipients: text('recipients').notNull().default('owner'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    notificationsCreated: text('notifications_created').notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('automation_rules_id_tenant_uq').on(t.id, t.tenantId),
    index('automation_rules_tenant_idx').on(t.tenantId),
  ],
);

export const AUTOMATION_TRIGGERS = ['visitor_followups_overdue', 'giving_lapsed', 'pastoral_case_stale'] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

export const AUTOMATION_RECIPIENTS = ['owner', 'assigned', 'pastors'] as const;
export type AutomationRecipients = (typeof AUTOMATION_RECIPIENTS)[number];
