import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { type Db, runAsTenant } from '@church-connect/database';
import { DB } from '../../common/tokens';

export interface BranchStat {
  id: string;
  name: string;
  isMain: boolean;
  members: number;
  newMembers30d: number;
  attendance8w: number;
  giving30d: number;
}

export interface AssistantAnswer {
  answer: string;
  intent: string;
  permission: string | null;
  denied: boolean;
  data?: Record<string, unknown>;
}

interface Intent {
  key: string;
  patterns: RegExp[];
  permission: string;
  query: (tenantId: string) => Promise<Record<string, unknown>>;
  template: (data: Record<string, unknown>) => string;
}

/**
 * Insights (R3): branch comparison analytics + the permission-aware
 * assistant. Both are read-only aggregations over the tenant's own data.
 *
 * The ASSISTANT is deliberately deterministic: a catalog of intents, each
 * bound to one permission key and one SQL aggregate. A question the caller
 * lacks permission for is REFUSED with the exact permission name — the
 * assistant can never become a side channel around role-based access.
 */
@Injectable()
export class InsightsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  // ── Branch analytics ────────────────────────────────────────────────────

  /** Per-branch comparison: membership, growth, attendance, giving. */
  async branchBreakdown(tenantId: string): Promise<{ items: BranchStat[]; currency: string }> {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const currencyRows = await tx.execute<{ currency: string }>(
        sql`SELECT currency FROM tenants WHERE id = ${tenantId}`,
      );
      const rows = await tx.execute<Omit<BranchStat, 'giving30d'> & { giving30d: number }>(sql`
        SELECT b.id, b.name, b.is_main AS "isMain",
               (SELECT count(*)::int FROM members m WHERE m.branch_id = b.id AND m.status IN ('member', 'regular_attender')) AS members,
               (SELECT count(*)::int FROM members m WHERE m.branch_id = b.id AND m.joined_at > now() - interval '30 days') AS "newMembers30d",
               COALESCE((SELECT sum(h."count")::int
                  FROM attendance_sessions s
                  JOIN services sv ON sv.id = s.service_id
                  JOIN attendance_headcounts h ON h.session_id = s.id
                 WHERE sv.branch_id = b.id AND s.session_date > now() - interval '56 days'), 0) AS "attendance8w",
               COALESCE((SELECT sum(d.amount)::float
                  FROM donations d JOIN members m ON m.id = d.member_id
                 WHERE m.branch_id = b.id AND d.status = 'completed'
                   AND d.donation_date >= (now() - interval '30 days')::date), 0) AS "giving30d"
          FROM branches b
         WHERE b.tenant_id = ${tenantId}
         ORDER BY b.is_main DESC, b.name
      `);
      return {
        items: rows.rows.map((r) => ({ ...r, giving30d: Number(r.giving30d) })),
        currency: currencyRows.rows[0]?.currency ?? 'KES',
      };
    });
  }

  // ── Permission-aware assistant ──────────────────────────────────────────

  private readonly intents: Intent[] = [
    {
      key: 'members_total',
      patterns: [/how many member/i, /member count/i, /total member/i, /membership/i],
      permission: 'members:read',
      query: async (tenantId) => {
        const rows = await runAsTenant(this.db, tenantId, (tx) =>
          tx.execute<{ total: number; visitors: number; members: number }>(sql`
            SELECT count(*) FILTER (WHERE status = 'member')::int AS members,
                   count(*) FILTER (WHERE status = 'visitor')::int AS visitors,
                   count(*)::int AS total
              FROM members WHERE tenant_id = ${tenantId}
          `),
        );
        return rows.rows[0] ?? {};
      },
      template: (d) =>
        `${d.members ?? 0} members and ${d.visitors ?? 0} visitors on the register (${d.total ?? 0} people total).`,
    },
    {
      key: 'visitors_pending',
      patterns: [/pending visitor/i, /visitor.*follow/i, /follow.?up/i, /new visitor/i],
      permission: 'members:read',
      query: async (tenantId) => {
        const rows = await runAsTenant(this.db, tenantId, (tx) =>
          tx.execute<{ pending: number; overdue: number }>(sql`
            SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
                   count(*) FILTER (WHERE status = 'pending' AND due_at < now()::date)::int AS overdue
              FROM visitor_followups WHERE tenant_id = ${tenantId}
          `),
        );
        return rows.rows[0] ?? {};
      },
      template: (d) =>
        `${d.pending ?? 0} visitor follow-ups are pending, ${d.overdue ?? 0} of them overdue.`,
    },
    {
      key: 'giving_30d',
      patterns: [/giving/i, /donation/i, /how much.*rais|collect/i, /offering/i],
      permission: 'giving:read',
      query: async (tenantId) => {
        const rows = await runAsTenant(this.db, tenantId, (tx) =>
          tx.execute<{ total: number; count: number; avg: number }>(sql`
            SELECT COALESCE(sum(amount), 0)::float AS total, count(*)::int AS "count",
                   COALESCE(avg(amount), 0)::float AS avg
              FROM donations
             WHERE tenant_id = ${tenantId} AND status = 'completed'
               AND donation_date >= (now() - interval '30 days')::date
          `),
        );
        return rows.rows[0] ?? {};
      },
      template: (d) =>
        `Completed giving over the last 30 days: ${Number(d.total ?? 0).toLocaleString()} (${d.count ?? 0} gifts, averaging ${Number(d.avg ?? 0).toLocaleString()}).`,
    },
    {
      key: 'attendance_recent',
      patterns: [/attendance/i, /how many.*(attend|came|showed)/i],
      permission: 'attendance:read',
      query: async (tenantId) => {
        const rows = await runAsTenant(this.db, tenantId, (tx) =>
          tx.execute<{ total: number; sessions: number }>(sql`
            SELECT COALESCE(sum(h."count"), 0)::int AS total, count(DISTINCT s.id)::int AS sessions
              FROM attendance_sessions s
              JOIN attendance_headcounts h ON h.session_id = s.id
             WHERE s.tenant_id = ${tenantId} AND s.session_date > now() - interval '56 days'
          `),
        );
        return rows.rows[0] ?? {};
      },
      template: (d) =>
        `Over the last 8 weeks: ${d.total ?? 0} total attendances recorded across ${d.sessions ?? 0} services.`,
    },
    {
      key: 'events_upcoming',
      patterns: [/upcoming event/i, /next event/i, /what.*happening/i, /calendar/i],
      permission: 'events:read',
      query: async (tenantId) => {
        const rows = await runAsTenant(this.db, tenantId, (tx) =>
          tx.execute<{ title: string; starts_at: string }>(sql`
            SELECT title, starts_at::text AS starts_at FROM events
             WHERE tenant_id = ${tenantId} AND status = 'published' AND starts_at > now()
             ORDER BY starts_at LIMIT 3
          `),
        );
        return { next: rows.rows[0]?.title ?? null, upcoming: rows.rows.length };
      },
      template: (d) =>
        d.next
          ? `Next up: ${d.next} (${d.upcoming} published upcoming events).`
          : 'No published upcoming events.',
    },
    {
      key: 'pastoral_open',
      patterns: [/pastoral case/i, /open case/i, /care case/i],
      permission: 'pastoral:read',
      query: async (tenantId) => {
        const rows = await runAsTenant(this.db, tenantId, (tx) =>
          tx.execute<{ open: number; in_progress: number }>(sql`
            SELECT count(*) FILTER (WHERE status = 'open')::int AS open,
                   count(*) FILTER (WHERE status = 'in_progress')::int AS in_progress
              FROM pastoral_cases WHERE tenant_id = ${tenantId}
          `),
        );
        return rows.rows[0] ?? {};
      },
      template: (d) => `${d.open ?? 0} open pastoral cases, ${d.in_progress ?? 0} in progress.`,
    },
  ];

  /** Answers a question using ONLY the intents the caller is permitted to run. */
  async ask(
    tenantId: string,
    permissions: Set<string> | string[],
    question: string,
  ): Promise<AssistantAnswer> {
    const granted = new Set(permissions);
    const intent = this.intents.find((candidate) =>
      candidate.patterns.some((pattern) => pattern.test(question)),
    );

    if (!intent) {
      return {
        answer:
          'I can answer questions about members, visitors and follow-ups, giving, attendance, upcoming events and pastoral cases. Try for example: "How many members do we have?" or "How much giving this month?"',
        intent: 'none',
        permission: null,
        denied: false,
      };
    }

    if (!granted.has(intent.permission)) {
      return {
        answer: `This needs the "${intent.permission}" permission, which your account does not have. Ask your church administrator if you need it.`,
        intent: intent.key,
        permission: intent.permission,
        denied: true,
      };
    }

    const data = await intent.query(tenantId);
    return { answer: intent.template(data), intent: intent.key, permission: intent.permission, denied: false, data };
  }

  /** The catalog exposed for the UI's suggestion chips. */
  intentCatalog(): { key: string; permission: string; example: string }[] {
    return this.intents.map((intent) => ({
      key: intent.key,
      permission: intent.permission,
      example: {
        members_total: 'How many members do we have?',
        visitors_pending: 'How many follow-ups are pending?',
        giving_30d: 'How much giving in the last 30 days?',
        attendance_recent: 'How was attendance recently?',
        events_upcoming: 'What events are coming up?',
        pastoral_open: 'How many pastoral cases are open?',
      }[intent.key] as string,
    }));
  }
}
