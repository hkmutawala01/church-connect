"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AUTOMATION_RECIPIENTS = exports.AUTOMATION_TRIGGERS = exports.automationRules = void 0;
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
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
exports.automationRules = (0, pg_core_1.pgTable)('automation_rules', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    name: (0, pg_core_1.text)('name').notNull(),
    /** visitor_followups_overdue | giving_lapsed | pastoral_case_stale */
    trigger: (0, pg_core_1.text)('trigger').notNull(),
    /** Trigger parameters: { months } for giving_lapsed, { days } for pastoral_case_stale. */
    params: (0, pg_core_1.jsonb)('params').notNull().default({}),
    /** owner | assigned | pastors — who receives the notification. */
    recipients: (0, pg_core_1.text)('recipients').notNull().default('owner'),
    title: (0, pg_core_1.text)('title').notNull(),
    body: (0, pg_core_1.text)('body').notNull(),
    enabled: (0, pg_core_1.boolean)('enabled').notNull().default(true),
    lastRunAt: (0, pg_core_1.timestamp)('last_run_at', { withTimezone: true }),
    notificationsCreated: (0, pg_core_1.text)('notifications_created').notNull().default('0'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('automation_rules_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('automation_rules_tenant_idx').on(t.tenantId),
]);
exports.AUTOMATION_TRIGGERS = ['visitor_followups_overdue', 'giving_lapsed', 'pastoral_case_stale'];
exports.AUTOMATION_RECIPIENTS = ['owner', 'assigned', 'pastors'];
