/**
 * Children's ministry & safeguarding security — API integration suite.
 *
 * Verifies the secure-checkout contract:
 *   - a child can NEVER be released to someone who is not a VERIFIED
 *     authorized pickup or a recorded guardian (a typed name is not proof);
 *   - every release records who collected the child, which staff user
 *     released them and how authorization was established;
 *   - overrides need the separate children:override permission, a reason,
 *     and produce an immutable audit entry;
 *   - safeguarding incidents stay behind their own permission and are
 *     AES-256-GCM encrypted at rest;
 *   - welfare disbursements stay behind welfare:approve.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { authed, bootApp, loginAs, ownerPool, testTenants } from './harness';

let app: INestApplication;
let tenants: { hkm: string; lwc: string };

/** IDs created once for the whole suite. */
let childId = '';
let pickupId = '';
let openCheckinId = '';
let overrideCheckinId = '';

beforeAll(async () => {
  app = await bootApp();
  tenants = testTenants();
});

afterAll(async () => {
  await app.close();
});

describe('secure children check-in / check-out', () => {
  it('sets up a child with a verified authorized pickup', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);

    const child = await authed(app, admin).post('/v1/children', {
      firstName: 'TestGift',
      lastName: 'Secure',
      dateOfBirth: '2018-06-15',
    });
    expect(child.status).toBe(201);
    childId = child.body.id;

    const pickup = await authed(app, admin).post(`/v1/children/${childId}/pickups`, {
      fullName: 'Carol Mwangi',
      phone: '+254711222333',
    });
    expect(pickup.status).toBe(201);
    expect(pickup.body.verificationStatus).toBe('pending');
    pickupId = pickup.body.id;

    const verify = await authed(app, admin).patch(`/v1/children/pickups/${pickupId}/verify`);
    expect(verify.status).toBe(200);
    expect(verify.body.verificationStatus).toBe('verified');

    const list = await authed(app, admin).get(`/v1/children/${childId}/pickups`);
    expect(list.status).toBe(200);
    expect(list.body.items[0].displayName).toBe('Carol Mwangi');
  });

  it('checks the child in (children worker)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).post('/v1/children/checkins', { childId });
    expect(res.status).toBe(201);
    openCheckinId = res.body.id;
  });

  it('REFUSES release to an unknown person (typed name is not proof)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupName: 'Random Stranger',
    });
    expect(res.status).toBe(403);

    const checkins = await authed(app, worker).get('/v1/children/checkins');
    const row = checkins.body.items.find((c: { id: string }) => c.id === openCheckinId);
    expect(row.checkedOutAt).toBeNull(); // still checked in
  });

  it('REFUSES release when no pickup identifier is provided at all', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {});
    expect([400, 403]).toContain(res.status);
  });

  it('refuses a PENDING (not yet verified) authorized pickup', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    // Add an UNVERIFIED pickup and try to release to them.
    const pending = await authed(app, admin).post(`/v1/children/${childId}/pickups`, {
      fullName: 'Unverified Uncle',
      phone: '+254700111222',
    });
    expect(pending.body.verificationStatus).toBe('pending');

    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupName: 'Unverified Uncle',
    });
    expect(res.status).toBe(403);
  });

  it('releases to a VERIFIED authorized pickup (phone match despite formatting)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupPhone: '0711222333', // local format; stored as +254711222333
    });
    expect(res.status).toBe(200);
    expect(res.body.releasedTo).toBe('Carol Mwangi');
    expect(res.body.releaseVerification).toBe('authorized_pickup');
    expect(res.body.releasedByUserId).toBe(worker.userId);
    expect(res.body.checkedOutAt).toBeTruthy();
  });

  it('cannot release the same check-in twice (409)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupPhone: '0711222333',
    });
    expect(res.status).toBe(409);
  });

  it('denies checkout entirely to users without children:write', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    overrideCheckinId = checkin.body.id;

    const res = await authed(app, member).patch(`/v1/children/checkins/${overrideCheckinId}/checkout`, {
      pickupName: 'Carol Mwangi',
    });
    expect(res.status).toBe(403);
  });

  it('denies an override to a children worker (no children:override)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).post(
      `/v1/children/checkins/${overrideCheckinId}/checkout/override`,
      { releasedTo: 'Emergency Contact', reason: 'Guardian called and authorised by phone' },
    );
    expect(res.status).toBe(403);
    expect(overrideCheckinId).toBeTruthy();
  });

  it('allows an override for an administrator, records it and audit-logs it', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const res = await authed(app, admin).post(
      `/v1/children/checkins/${overrideCheckinId}/checkout/override`,
      { releasedTo: 'Emergency Contact', reason: 'Guardian called and authorised by phone, verified by pastor' },
    );
    expect(res.status).toBe(201);
    expect(res.body.releaseVerification).toBe('override');
    expect(res.body.releasedByUserId).toBe(admin.userId);

    const pool = ownerPool();
    try {
      const { rows } = await pool.query(
        "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'children.checkout.override' AND resource_id = $1",
        [overrideCheckinId],
      );
      expect(rows[0].n).toBeGreaterThanOrEqual(1);
    } finally {
      await pool.end();
    }
  });

  it('requires a meaningful reason for an override', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    const res = await authed(app, admin).post(
      `/v1/children/checkins/${checkin.body.id}/checkout/override`,
      { releasedTo: 'Someone', reason: 'ok' },
    );
    expect(res.status).toBe(400);
  });
});

describe('safeguarding restrictions', () => {
  it('hides safeguarding incidents from children workers (separate permission)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).get('/v1/children/safeguarding/incidents');
    expect(res.status).toBe(403);
  });

  it('stores incident descriptions encrypted at rest (ciphertext in the database)', async () => {
    const pool = ownerPool();
    try {
      const { rows } = await pool.query(
        'SELECT encrypted_description FROM safeguarding_incidents WHERE tenant_id = $1 LIMIT 1',
        [tenants.hkm],
      );
      expect(rows.length).toBeGreaterThan(0);
      const stored: string = rows[0].encrypted_description;
      expect(stored).not.toContain('distressed'); // plaintext never stored
      expect(stored.length).toBeGreaterThan(80); // iv + tag + ciphertext, base64
    } finally {
      await pool.end();
    }
  });
});

describe('welfare disbursement approval', () => {
  it('blocks disbursement for a broad administrative role without welfare grants (least privilege)', async () => {
    // The church administrator holds many permissions but NO welfare grant —
    // welfare money movement requires the explicit welfare:approve grant
    // (held e.g. by the senior pastor / owner).
    const seniorPastor = await loginAs(app, 'seniorpastor@hkm.example', tenants.hkm);
    const cases = await authed(app, seniorPastor).get('/v1/welfare');
    expect(cases.status).toBe(200);
    expect(cases.body.items.length).toBeGreaterThan(0);
    const caseId = cases.body.items[0].id;

    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const denied = await authed(app, admin).post(`/v1/welfare/${caseId}/disbursements`, {
      amount: '1000',
      method: 'cash',
    });
    expect(denied.status).toBe(403);

    // And the approver CAN disburse (positive control).
    const approved = await authed(app, seniorPastor).post(`/v1/welfare/${caseId}/disbursements`, {
      amount: '1000',
      method: 'cash',
      notes: 'Integration test disbursement',
    });
    expect(approved.status).toBe(201);
  });
});
