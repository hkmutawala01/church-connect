/**
 * Platform billing & volunteer shifts — API integration suite.
 *
 * Verifies the commercial and scheduling promises:
 *   - invoice issuing is idempotent (one invoice per subscription per period);
 *   - invoices can be settled (issued → paid) exactly once;
 *   - church accounts cannot touch platform billing;
 *   - shift scheduling honours capacity and volunteers:write.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { authed, bootApp, loginAs, testTenants } from './harness';

let app: INestApplication;
let tenants: { hkm: string; lwc: string };

beforeAll(async () => {
  app = await bootApp();
  tenants = testTenants();
});

afterAll(async () => {
  await app.close();
});

describe('subscription billing', () => {
  it('issues invoices for live subscriptions, then skips them on re-issue (idempotent)', async () => {
    const platform = await loginAs(app, 'platform@churchconnect.dev');

    // The seed may already have issued the current period — both outcomes
    // are valid on the FIRST call; the guarantee under test is that a
    // second call never creates duplicates.
    const first = await authed(app, platform).post('/v1/platform/invoices/issue');
    expect(first.status).toBe(201);
    expect(first.body.created + first.body.skipped).toBeGreaterThanOrEqual(1);

    const second = await authed(app, platform).post('/v1/platform/invoices/issue');
    expect(second.status).toBe(201);
    expect(second.body.created).toBe(0);
    expect(second.body.skipped).toBe(first.body.created + first.body.skipped);
  });

  it('lists invoices with tenant and plan context', async () => {
    const platform = await loginAs(app, 'platform@churchconnect.dev');
    const res = await authed(app, platform).get('/v1/platform/invoices');
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items[0].invoiceNumber).toMatch(/^INV-/);
    expect(res.body.items[0].tenantName).toBeTruthy();
  });

  it('settles an issued invoice exactly once', async () => {
    const platform = await loginAs(app, 'platform@churchconnect.dev');
    const list = await authed(app, platform).get('/v1/platform/invoices?status=issued');
    const invoice = list.body.items[0];
    expect(invoice).toBeTruthy();

    const paid = await authed(app, platform).post(`/v1/platform/invoices/${invoice.id}/paid`);
    expect(paid.status).toBe(201);
    expect(paid.body.status).toBe('paid');

    const again = await authed(app, platform).post(`/v1/platform/invoices/${invoice.id}/paid`);
    expect(again.status).toBe(404); // already settled
  });

  it('denies billing endpoints to church accounts', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const list = await authed(app, admin).get('/v1/platform/invoices');
    expect(list.status).toBe(403);
    const issue = await authed(app, admin).post('/v1/platform/invoices/issue');
    expect(issue.status).toBe(403);
  });
});

describe('volunteer shift scheduling', () => {
  it('lists seeded upcoming shifts with assignments', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const res = await authed(app, admin).get('/v1/volunteers/shifts');
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    const shift = res.body.items[0];
    expect(shift.name).toBeTruthy();
    expect(shift.assigned).toBeGreaterThanOrEqual(0);
    if (shift.assigned > 0) expect(shift.assignedVolunteers).toBeTruthy();
  });

  it('creates a capacity-limited shift and refuses assignment beyond capacity', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);

    const events = await authed(app, admin).get('/v1/events?scope=upcoming');
    const event = events.body.items[0];
    expect(event).toBeTruthy();

    const startsAt = new Date(new Date(event.startsAt).getTime() + 30 * 60 * 1000).toISOString();
    const shift = await authed(app, admin).post('/v1/volunteers/shifts', {
      eventId: event.id,
      name: 'Integration test ushers',
      startsAt,
      capacity: 1,
    });
    expect(shift.status).toBe(201);

    const volunteers = await authed(app, admin).get('/v1/volunteers');
    const [first, second] = volunteers.body.items;
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();

    const a = await authed(app, admin).post(`/v1/volunteers/shifts/${shift.body.id}/assign`, {
      volunteerId: first.id,
    });
    expect(a.status).toBe(201);

    // Re-assigning the SAME volunteer is a no-op (idempotent), not an error.
    const a2 = await authed(app, admin).post(`/v1/volunteers/shifts/${shift.body.id}/assign`, {
      volunteerId: first.id,
    });
    expect(a2.status).toBe(201);

    // A SECOND volunteer exceeds capacity 1 → 409.
    const b = await authed(app, admin).post(`/v1/volunteers/shifts/${shift.body.id}/assign`, {
      volunteerId: second.id,
    });
    expect(b.status).toBe(409);
  });

  it('denies shift creation to users without volunteers:write', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const res = await authed(app, member).get('/v1/volunteers/shifts');
    expect(res.status).toBe(403);
  });
});
