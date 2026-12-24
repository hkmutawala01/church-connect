/**
 * Children's ministry & safeguarding security — API integration suite.
 *
 * Verifies the one-time pickup-code contract (audit C2 remediation):
 *   - check-in issues a 6-digit code to the guardian, exactly once;
 *   - possession of the code is the ONLY authorization that releases a
 *     child — an impersonator who knows the authorized pickup's exact
 *     name AND phone number is still REFUSED;
 *   - wrong codes count, and 5 failures lock the check-in;
 *   - codes expire, are single-use, and are never stored in plaintext;
 *   - emergency overrides need the separate children:override permission,
 *     a reason, and produce an immutable audit entry;
 *   - safeguarding incidents stay behind their own permission and are
 *     AES-256-GCM encrypted at rest;
 *   - welfare disbursements stay behind welfare:approve.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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
let lastIssuedCode = '';

beforeAll(async () => {
  app = await bootApp();
  tenants = testTenants();
});

afterAll(async () => {
  await app.close();
});

/** Read raw check-in security columns straight from the database. */
async function checkinRow(checkinId: string) {
  const pool = ownerPool();
  try {
    const { rows } = await pool.query(
      `SELECT pickup_code_hash, pickup_code_expires_at, pickup_code_attempts,
              checked_out_at, release_verification
       FROM child_checkins WHERE id = $1`,
      [checkinId],
    );
    return rows[0];
  } finally {
    await pool.end();
  }
}

describe('secure children check-in / check-out (one-time pickup codes)', () => {
  // Audit round 5, M13: only ONE ACTIVE check-in per child per day is
  // allowed (DB-enforced by child_checkins_active_uq). Tests that end with
  // a still-active check-in would 409 the next test's check-in — release
  // everything between tests.
  afterEach(async () => {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: 'postgres://postgres:postgres@127.0.0.1:5160/church_connect_api_test' });
    try {
      await pool.query("UPDATE child_checkins SET checked_out_at = now() WHERE checked_out_at IS NULL");
    } finally {
      await pool.end();
    }
  });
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

  it('checks the child in and issues a 6-digit code exactly once (hashed at rest)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const res = await authed(app, worker).post('/v1/children/checkins', { childId });
    expect(res.status).toBe(201);
    expect(res.body.pickupCode).toMatch(/^\d{6}$/);
    expect(res.body.pickupCodeExpiresAt).toBeTruthy();
    lastIssuedCode = res.body.pickupCode;
    openCheckinId = res.body.id;

    // Only the salted hash is stored — never the code itself.
    const row = await checkinRow(openCheckinId);
    expect(row.pickup_code_hash).toBeTruthy();
    expect(row.pickup_code_hash).not.toContain(lastIssuedCode);
    expect(Number(row.pickup_code_attempts)).toBe(0);

    // The board shows that a code is on file, but never the code.
    const board = await authed(app, worker).get('/v1/children/checkins');
    const entry = board.body.items.find((c: { id: string }) => c.id === openCheckinId);
    expect(entry.codeIssued).toBe(true);
    expect(JSON.stringify(board.body)).not.toContain(lastIssuedCode);
  });

  it('REFUSES release to an impersonator who knows the authorized pickup\'s exact name AND phone', async () => {
    // Carol Mwangi / +254711222333 is the VERIFIED authorized pickup on
    // file. Knowledge of that identity proves nothing about who is standing
    // at the desk — only possession of the guardian's code authorizes.
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    // Fresh check-in for THIS test (M13: one active check-in per child per
    // day — the afterEach releases the previous test's rows).
    const fresh = await authed(app, worker).post('/v1/children/checkins', { childId });
    openCheckinId = fresh.body.id;
    lastIssuedCode = fresh.body.pickupCode;
    const attempts = [
      { pickupName: 'Carol Mwangi' },
      { pickupPhone: '0711222333' },
      { pickupName: 'Carol Mwangi', pickupPhone: '+254711222333' },
    ];
    for (const body of attempts) {
      const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, body);
      expect([400, 403]).toContain(res.status); // schema rejects: no pickupCode field
    }

    const row = await checkinRow(openCheckinId);
    expect(row.checked_out_at).toBeNull(); // still checked in
  });

  it('REFUSES release with a wrong code and counts the attempt', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    // Fresh check-in for THIS test (M13: one active check-in per child per
    // day — the afterEach releases the previous test's rows).
    const fresh = await authed(app, worker).post('/v1/children/checkins', { childId });
    openCheckinId = fresh.body.id;
    lastIssuedCode = fresh.body.pickupCode;
    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupCode: '000000' === lastIssuedCode ? '111111' : '000000',
    });
    expect(res.status).toBe(403);

    const row = await checkinRow(openCheckinId);
    expect(Number(row.pickup_code_attempts)).toBe(1);
  });

  it('locks the check-in after 5 wrong codes (brute-force ceiling)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    // Fresh check-in for THIS test (M13: one active check-in per child per
    // day — the afterEach releases the previous test's rows).
    const fresh = await authed(app, worker).post('/v1/children/checkins', { childId });
    openCheckinId = fresh.body.id;
    lastIssuedCode = fresh.body.pickupCode;
    for (let i = 0; i < 5; i += 1) {
      const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
        pickupCode: '999998',
      });
      expect(res.status).toBe(403);
    }
    const row = await checkinRow(openCheckinId);
    expect(Number(row.pickup_code_attempts)).toBe(5);

    // Even the CORRECT code is now refused — override is the only way out.
    const locked = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupCode: lastIssuedCode,
    });
    expect(locked.status).toBe(403);
    expect(locked.body.message).toMatch(/locked/i);
  });

  it('releases against the guardian\'s correct code and audit-logs the release', async () => {
    // Fresh check-in (the previous one is locked) with a new code.
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    openCheckinId = checkin.body.id;
    lastIssuedCode = checkin.body.pickupCode;

    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupCode: lastIssuedCode,
      collectedByName: 'Carol Mwangi',
    });
    expect(res.status).toBe(200);
    expect(res.body.releaseVerification).toBe('pickup_code');
    expect(res.body.releasedTo).toBe('Carol Mwangi');
    expect(res.body.releasedByUserId).toBe(worker.userId);
    expect(res.body.checkedOutAt).toBeTruthy();

    const row = await checkinRow(openCheckinId);
    expect(row.pickup_code_hash).toBeNull(); // single use — the code is dead

    const pool = ownerPool();
    try {
      const { rows } = await pool.query(
        "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'children.checkout' AND resource_id = $1",
        [openCheckinId],
      );
      expect(rows[0].n).toBeGreaterThanOrEqual(1);
    } finally {
      await pool.end();
    }
  });

  it('cannot release the same check-in twice (409) — the code is single-use', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    // Fresh check-in for THIS test (M13: one active check-in per child per
    // day — the afterEach releases the previous test's rows).
    const fresh = await authed(app, worker).post('/v1/children/checkins', { childId });
    openCheckinId = fresh.body.id;
    lastIssuedCode = fresh.body.pickupCode;
    const release = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupCode: lastIssuedCode,
      collectedByName: 'Carol Mwangi',
    });
    expect(release.status).toBe(200);

    const res = await authed(app, worker).patch(`/v1/children/checkins/${openCheckinId}/checkout`, {
      pickupCode: lastIssuedCode,
    });
    expect(res.status).toBe(409);
  });

  it('REFUSES a duplicate active check-in for the same child on the same day (409)', async () => {
    // M13 (audit round 5): the partial unique index child_checkins_active_uq
    // makes duplicates impossible even under a race — the second desk (or a
    // double-tap) gets a clear conflict instead of a second pickup code.
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const first = await authed(app, worker).post('/v1/children/checkins', { childId });
    expect(first.status).toBe(201);

    const second = await authed(app, worker).post('/v1/children/checkins', { childId });
    expect(second.status).toBe(409);
    expect(JSON.stringify(second.body)).toMatch(/already checked in|already exists/i);

    // …but after checkout the child may be checked in again.
    const release = await authed(app, worker).patch(`/v1/children/checkins/${first.body.id}/checkout`, {
      pickupCode: first.body.pickupCode,
      collectedByName: 'Carol Mwangi',
    });
    expect(release.status).toBe(200);

    const again = await authed(app, worker).post('/v1/children/checkins', { childId });
    expect(again.status).toBe(201);
  });

  it('releases EXACTLY ONCE under two simultaneous checkouts with the same code', async () => {
    // Regression (audit round 2, H1): the release must be an atomic
    // conditional UPDATE, so a duplicate concurrent request — even with the
    // SAME valid code — can never also release the child.
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    const { id, pickupCode } = checkin.body;

    const body = { pickupCode, collectedByName: 'Carol Mwangi' };
    const [first, second] = await Promise.all([
      authed(app, worker).patch(`/v1/children/checkins/${id}/checkout`, body),
      authed(app, worker).patch(`/v1/children/checkins/${id}/checkout`, body),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]); // exactly one release, one conflict

    // Database truth: released once, by the code, with ONE audit entry.
    const row = await checkinRow(id);
    expect(row.checked_out_at).toBeTruthy();
    expect(row.release_verification).toBe('pickup_code');
    expect(row.pickup_code_hash).toBeNull();

    const pool = ownerPool();
    try {
      const { rows } = await pool.query(
        "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'children.checkout' AND resource_id = $1",
        [id],
      );
      expect(rows[0].n).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('refuses an EXPIRED code (fail closed, override is the exit)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    const { id, pickupCode } = checkin.body;

    const pool = ownerPool();
    try {
      await pool.query(
        'UPDATE child_checkins SET pickup_code_expires_at = now() - interval \'1 hour\' WHERE id = $1',
        [id],
      );
    } finally {
      await pool.end();
    }

    const res = await authed(app, worker).patch(`/v1/children/checkins/${id}/checkout`, {
      pickupCode,
    });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/expired/i);
  });

  it('refuses a legacy check-in with no code issued (fail closed)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    const { id } = checkin.body;

    const pool = ownerPool();
    try {
      await pool.query('UPDATE child_checkins SET pickup_code_hash = NULL WHERE id = $1', [id]);
    } finally {
      await pool.end();
    }

    const res = await authed(app, worker).patch(`/v1/children/checkins/${id}/checkout`, {
      pickupCode: '123456',
    });
    expect(res.status).toBe(403);
  });

  it('denies checkout entirely to users without children:write', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const checkin = await authed(app, worker).post('/v1/children/checkins', { childId });
    overrideCheckinId = checkin.body.id;

    const res = await authed(app, member).patch(`/v1/children/checkins/${overrideCheckinId}/checkout`, {
      pickupCode: checkin.body.pickupCode,
    });
    expect(res.status).toBe(403);
  });

  it('denies an override to a children worker (no children:override)', async () => {
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const fresh = await authed(app, worker).post('/v1/children/checkins', { childId });
    overrideCheckinId = fresh.body.id;
    const res = await authed(app, worker).post(
      `/v1/children/checkins/${overrideCheckinId}/checkout/override`,
      { releasedTo: 'Emergency Contact', reason: 'Guardian called and authorised by phone' },
    );
    expect(res.status).toBe(403);
    expect(overrideCheckinId).toBeTruthy();
  });

  it('allows an override for an administrator, records it and audit-logs it', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const worker = await loginAs(app, 'children@hkm.example', tenants.hkm);
    const fresh = await authed(app, worker).post('/v1/children/checkins', { childId });
    overrideCheckinId = fresh.body.id;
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
    // H15: disbursements are refused on resolved/closed cases — pick an
    // ACTIVE one for the positive control.
    const caseId =
      (cases.body.items as { id: string; status: string }[]).find(
        (c) => c.status === 'open' || c.status === 'in_progress',
      )?.id ?? cases.body.items[0].id;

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
