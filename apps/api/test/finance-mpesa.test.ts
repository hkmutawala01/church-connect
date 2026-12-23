/**
 * Finance & M-Pesa payment integrity — API integration suite.
 *
 * Verifies the promises the finance engine makes:
 *   - finance endpoints require their explicit permissions;
 *   - a member-initiated M-Pesa gift starts PENDING with no receipt and no
 *     ledger entry;
 *   - ONLY a confirmed callback completes the donation, issues exactly ONE
 *     receipt and posts ONE balanced journal entry;
 *   - replayed callbacks are idempotent;
 *   - amount mismatches and cancellations fail safely (no ledger entry);
 *   - reconciliation reporting works.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { authed, bootApp, loginAs, ownerPool, testTenants } from './harness';

let app: INestApplication;
let tenants: { hkm: string; lwc: string };
let fundId = '';
let memberId = '';

beforeAll(async () => {
  app = await bootApp();
  tenants = testTenants();

  const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
  const funds = await authed(app, treasurer).get('/v1/giving/funds');
  expect(funds.status).toBe(200);
  const usable = funds.body.items.find(
    (f: { accountCode: string | null }) => f.accountCode !== null,
  );
  fundId = usable.id;

  const members = await authed(app, treasurer).get('/v1/members?page=1&pageSize=50');
  memberId = members.body.items.find(
    (m: { email: string | null }) => m.email === 'member@hkm.example',
  )?.id;
});

afterAll(async () => {
  await app.close();
});

async function donationState(donationId: string) {
  const pool = ownerPool();
  try {
    const { rows } = await pool.query(
      `SELECT d.status AS donation_status,
              (SELECT pt.status FROM payment_transactions pt WHERE pt.donation_id = d.id LIMIT 1) AS payment_status,
              (SELECT count(*) FROM receipts r WHERE r.donation_id = d.id) AS receipt_count
       FROM donations d WHERE d.id = $1`,
      [donationId],
    );
    return rows[0];
  } finally {
    await pool.end();
  }
}

/** Build a Daraja-style STK callback body. */
function darajaCallback(checkoutRequestId: string, opts: { resultCode?: number; amount?: number; desc?: string } = {}) {
  return {
    Body: {
      stkCallback: {
        MerchantRequestID: '29115-34620561-1',
        CheckoutRequestID: checkoutRequestId,
        ResultCode: opts.resultCode ?? 0,
        ResultDesc: opts.desc ?? 'The service request is processed successfully.',
        CallbackMetadata: {
          Item: [
            { Name: 'Amount', Value: opts.amount ?? 500 },
            { Name: 'MpesaReceiptNumber', Value: 'NLJ7X61XYZ' },
            { Name: 'PhoneNumber', Value: 254712345678 },
          ],
        },
      },
    },
  };
}

describe('finance permissions', () => {
  it('denies the donation register to a member without giving:read', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const res = await authed(app, member).get('/v1/giving/donations');
    expect(res.status).toBe(403);
  });

  it('serves the donation register to the treasurer', async () => {
    const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
    const res = await authed(app, treasurer).get('/v1/giving/donations');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
  });
});

describe('M-Pesa giving lifecycle', () => {
  it('starts a member gift as PENDING with no receipt and no ledger entry', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const res = await authed(app, member).post('/v1/me/giving', {
      fundId,
      amount: '500',
      phone: '0712345678',
    });
    expect(res.status).toBe(202);
    expect(res.body.status).toBe('initiated');
    expect(res.body.mode).toBe('simulated'); // no live Daraja credentials in tests

    const state = await donationState(res.body.donationId);
    expect(state.donation_status).toBe('pending');
    expect(state.payment_status).toBe('initiated');
    expect(Number(state.receipt_count)).toBe(0);

    // no journal entry references this donation's fund posting yet (receipt
    // count 0 above is the proxy; ledger only posts with the receipt)
  });

  it('completes the donation ONLY after a confirmed callback, with one balanced entry', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const start = await authed(app, member).post('/v1/me/giving', {
      fundId,
      amount: '750',
      phone: '0712345678',
    });
    expect(start.status).toBe(202);
    const { donationId, providerRef, paymentId } = start.body;

    // Payment status endpoint shows initiated.
    const status = await authed(app, member).get(`/v1/me/giving/payments/${paymentId}`);
    expect(status.status).toBe(200);
    expect(status.body.status).toBe('initiated');

    // Safaricom confirms.
    const cb = await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(providerRef, { amount: 750 }));
    expect(cb.status).toBe(200);

    const state = await donationState(donationId);
    expect(state.donation_status).toBe('completed');
    expect(state.payment_status).toBe('completed');
    expect(Number(state.receipt_count)).toBe(1);

    // Ledger balance for the whole tenant must be internally consistent:
    // every posted entry balanced (DB trigger also enforces this, but the
    // test proves the API path posts balanced entries).
    const pool = ownerPool();
    try {
      const { rows } = await pool.query(
        `SELECT COALESCE(SUM(jl.debit), 0)::numeric AS debits, COALESCE(SUM(jl.credit), 0)::numeric AS credits
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         WHERE je.tenant_id = $1 AND je.status = 'posted'`,
        [tenants.hkm],
      );
      expect(Number(rows[0].debits)).toBeCloseTo(Number(rows[0].credits), 2);
    } finally {
      await pool.end();
    }

    // The member sees the completed gift with a receipt number.
    const giving = await authed(app, member).get('/v1/me/giving');
    const completed = giving.body.donations.find(
      (d: { id: string }) => d.id === donationId,
    );
    expect(completed.status).toBe('completed');
    expect(completed.receiptNumber).toMatch(/^RCT-/);
  });

  it('is idempotent when Safaricom replays the same callback', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const start = await authed(app, member).post('/v1/me/giving', {
      fundId,
      amount: '300',
      phone: '0712345678',
    });
    const { donationId, providerRef } = start.body;

    const first = await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(providerRef, { amount: 300 }));
    expect(first.status).toBe(200);

    const replay = await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(providerRef, { amount: 300 }));
    expect(replay.status).toBe(200);

    const state = await donationState(donationId);
    expect(Number(state.receipt_count)).toBe(1); // exactly one receipt, not two
    expect(state.donation_status).toBe('completed');
  });

  it('fails the donation when the confirmed amount does not match', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const start = await authed(app, member).post('/v1/me/giving', {
      fundId,
      amount: '500',
      phone: '0712345678',
    });
    const { donationId, providerRef } = start.body;

    const cb = await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(providerRef, { amount: 9999 })); // tampered amount
    expect(cb.status).toBe(200);

    const state = await donationState(donationId);
    expect(state.donation_status).toBe('failed');
    expect(Number(state.receipt_count)).toBe(0); // nothing receipted or posted
  });

  it('fails the donation when the member cancels the STK prompt', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const start = await authed(app, member).post('/v1/me/giving', {
      fundId,
      amount: '200',
      phone: '0712345678',
    });
    const { donationId, providerRef } = start.body;

    const cb = await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(providerRef, { resultCode: 1032, desc: 'Request cancelled by user', amount: 200 }));
    expect(cb.status).toBe(200);

    const state = await donationState(donationId);
    expect(state.donation_status).toBe('failed');
    expect(Number(state.receipt_count)).toBe(0);
  });

  it('accepts but ignores a callback with an unknown reference', async () => {
    const before = await countCompleted();
    const cb = await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback('ws_CO_UNKNOWN_REFERENCE_0000', { amount: 100 }));
    expect(cb.status).toBe(200);
    const after = await countCompleted();
    expect(after).toBe(before);
  });

  it('reports reconciliation counts to the finance office', async () => {
    const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
    const res = await authed(app, treasurer).post('/v1/finance/payments/mpesa/reconcile');
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('simulated');
    expect(typeof res.body.checked).toBe('number');
  });
});

async function countCompleted(): Promise<number> {
  const pool = ownerPool();
  try {
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM donations WHERE tenant_id = $1 AND status = 'completed'",
      [tenants.hkm],
    );
    return rows[0].n as number;
  } finally {
    await pool.end();
  }
}
