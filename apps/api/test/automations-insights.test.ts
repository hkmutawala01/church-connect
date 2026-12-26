import request from 'supertest';
/**
 * R3: automation rules engine + branch analytics + permission-aware
 * assistant. Verified against the real app and DB.
 */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { runAsTenant } from '@church-connect/database';
import { bootApp, loginAs, authed, testTenants, testContext } from './harness';
import { AutomationService } from '../src/modules/automations/automations.service';
import { DB } from '../src/common/tokens';

describe('automations rules engine (R3)', () => {
  let app: INestApplication;
  let db: Pool;
  let tenantId: string;

  beforeAll(async () => {
    app = await bootApp();
    db = new Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 2 });
    tenantId = testTenants().hkm;
  });

  afterAll(async () => {
    await db.query(`DELETE FROM automation_rules WHERE tenant_id = $1`, [tenantId]);
    await db.query(`DELETE FROM notifications WHERE type LIKE 'automation.giving_lapsed%' AND tenant_id = $1`, [tenantId]);
    await db.query(`DELETE FROM visitor_followups WHERE notes = 'r3-test-overdue'`);
    await db.query(`DELETE FROM members WHERE email = 'r3-visitor@example.com' AND tenant_id = $1`, [tenantId]);
    await db.end();
    await app.close();
  });

  it('rule CRUD is tenant-scoped and permission-gated', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenantId);

    const create = await authed(app, owner).post('/v1/automations/rules', {
      name: 'Lapsed givers watch',
      trigger: 'giving_lapsed',
      params: { months: 6 },
      recipients: 'owner',
      title: 'Giving needs attention',
      body: '{count} members have not given in 6 months.',
    });
    expect(create.status).toBe(201);
    const ruleId = create.body.id as string;

    const list = await authed(app, owner).get('/v1/automations/rules');
    expect(list.status).toBe(200);
    expect(list.body.items.some((r: { id: string }) => r.id === ruleId)).toBe(true);

    const patched = await authed(app, owner).patch(`/v1/automations/rules/${ruleId}`, { enabled: false });
    expect(patched.status).toBe(200);
    expect(patched.body.enabled).toBe(false);

    const removed = await request(app.getHttpServer())
      .delete(`/v1/automations/rules/${ruleId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(removed.status).toBe(200);

    // Members (no settings:read) are refused at the permission gate.
    const member = await loginAs(app, 'member@hkm.example', tenantId);
    const forbidden = await authed(app, member).get('/v1/automations/rules');
    expect(forbidden.status).toBe(403);
  });

  it('evaluateRule fires an idempotent notification for a real overdue follow-up', async () => {
    // Seed a deterministic overdue follow-up. Visitors are members with
    // status 'visitor'; the follow-up links visitor_member_id → members.
    const memberRow = (
      await db.query(
        `INSERT INTO members (tenant_id, membership_number, first_name, last_name, email, status, joined_at)
         VALUES ($1, 'R3-TEST', 'R3', 'Test', 'r3-visitor@example.com', 'visitor', now() - interval '3 days')
         RETURNING id`,
        [tenantId],
      )
    ).rows[0];
    await db.query(
      `INSERT INTO visitor_followups (tenant_id, visitor_member_id, status, due_at, notes)
       VALUES ($1, $2, 'pending', (now() - interval '2 days')::date, 'r3-test-overdue')`,
      [tenantId, memberRow.id],
    );

    const owner = await loginAs(app, 'owner@hkm.example', tenantId);
    const created = await authed(app, owner).post('/v1/automations/rules', {
      name: 'R3 overdue test rule',
      trigger: 'visitor_followups_overdue',
      recipients: 'owner',
      title: 'Follow-ups need attention',
      body: '{count} follow-up(s) overdue.',
    });
    expect(created.status).toBe(201);
    const rule = created.body;

    const service = app.get(AutomationService);
    const appDb = app.get(DB as never) as never;
    const first = await runAsTenant(appDb, tenantId, (tx: never) =>
      service.evaluateRule(tx, tenantId, {
        id: rule.id,
        trigger: 'visitor_followups_overdue',
        params: {},
        recipients: 'owner',
        title: 'Follow-ups need attention',
        body: '{count} follow-up(s) overdue.',
      }),
    );
    expect(first.created).toBeGreaterThan(0);

    // Idempotent: the second run the same day creates nothing new.
    const second = await runAsTenant(appDb, tenantId, (tx: never) =>
      service.evaluateRule(tx, tenantId, {
        id: rule.id,
        trigger: 'visitor_followups_overdue',
        params: {},
        recipients: 'owner',
        title: 'Follow-ups need attention',
        body: '{count} follow-up(s) overdue.',
      }),
    );
    expect(second.created).toBe(0);

    // The owner's member record really has the notification (in-app).
    const notified = await db.query(
      `SELECT count(*)::int AS n FROM notifications WHERE tenant_id = $1 AND type = 'automation.visitor_followups_overdue' AND created_at::date = now()::date`,
      [tenantId],
    );
    expect(notified.rows[0].n).toBeGreaterThanOrEqual(first.created);

    // Rule stats track the run.
    const stats = await authed(app, owner).get('/v1/automations/rules');
    const stored = stats.body.items.find((r: { id: string }) => r.id === rule.id);
    expect(stored.notificationsCreated).toBeGreaterThanOrEqual(first.created);
  });
});

describe('branch analytics + assistant (R3)', () => {
  let app: INestApplication;
  let db: Pool;
  let tenantId: string;

  beforeAll(async () => {
    app = await bootApp();
    db = new Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 2 });
    tenantId = testTenants().hkm;
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('branch breakdown returns per-branch live metrics', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenantId);
    const res = await authed(app, admin).get('/v1/analytics/branches');
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
    const main = res.body.items.find((b: { isMain: boolean }) => b.isMain) ?? res.body.items[0];
    expect(main.members).toBeGreaterThan(0);
    for (const branch of res.body.items) {
      expect(typeof branch.attendance8w).toBe('number');
      expect(typeof branch.giving30d).toBe('number');
    }
  });

  it('assistant answers permitted questions and REFUSES the rest by permission', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenantId);

    const members = await authed(app, admin).post('/v1/assistant/ask', {
      question: 'How many members do we have?',
    });
    expect([200, 201]).toContain(members.status);
    expect(members.body.denied).toBe(false);
    expect(members.body.answer).toMatch(/members/);

    // A senior pastor may read members but not individual giving: the
    // assistant must refuse the financial question WITH the exact permission
    // name. (Branch-scoped branch_pastor is blocked earlier by ScopeGuard on
    // tenant-wide analytics/assistant endpoints.)
    const pastor = await loginAs(app, 'seniorpastor@hkm.example', tenantId);
    const giving = await authed(app, pastor).post('/v1/assistant/ask', {
      question: 'How much giving in the last 30 days?',
    });
    expect([200, 201]).toContain(giving.status);
    expect(giving.body.denied).toBe(true);
    expect(giving.body.permission).toBe('giving:read');
    expect(giving.body.answer).toContain('giving:read');

    // Members cannot even reach the assistant (route requires members:read).
    const member = await loginAs(app, 'member@hkm.example', tenantId);
    const forbidden = await authed(app, member).post('/v1/assistant/ask', { question: 'How many members?' });
    expect(forbidden.status).toBe(403);
  });
});
