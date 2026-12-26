/**
 * Finance & M-Pesa payment integrity — API integration suite.
 *
 * Verifies the promises the finance engine makes:
 *   - finance endpoints require their explicit permissions;
 *   - a member-initiated M-Pesa gift starts PENDING with no receipt and no
 *     ledger entry;
 *   - ONLY a CONFIRMED payment completes the donation, issues exactly ONE
 *     receipt and posts ONE balanced journal entry;
 *   - in LIVE mode a success callback alone is NOT proof: the claim is
 *     independently re-verified against Daraja's transaction-status query
 *     (forged / denied / unverifiable claims complete nothing — audit C1);
 *   - the Safaricom callback IP allowlist rejects non-Safaricom sources;
 *   - reversals post append-only mirror entries and are idempotent (H2);
 *   - replayed callbacks are idempotent; amount mismatches and
 *     cancellations fail safely (no ledger entry);
 *   - reconciliation reporting works.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { authed, bootApp, loginAs, ownerPool, testTenants } from './harness';
import { DarajaClient, DarajaError } from '../src/modules/finance/daraja.client';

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
function darajaCallback(checkoutRequestId: string, opts: { resultCode?: number; amount?: number; desc?: string; receipt?: string; omitMetadata?: boolean } = {}) {
  return {
    Body: {
      stkCallback: {
        MerchantRequestID: '29115-34620561-1',
        CheckoutRequestID: checkoutRequestId,
        ResultCode: opts.resultCode ?? 0,
        ResultDesc: opts.desc ?? 'The service request is processed successfully.',
        CallbackMetadata: opts.omitMetadata
          ? undefined
          : {
              Item: [
                { Name: 'Amount', Value: opts.amount ?? 500 },
                { Name: 'MpesaReceiptNumber', Value: opts.receipt ?? 'NLJ7X61XYZ' },
                { Name: 'PhoneNumber', Value: 254712345678 },
              ],
            },
      },
    },
  };
}

/** Stubbed LIVE-mode Daraja client: controllable query results, records calls. */
class FakeDaraja {
  shortcode = '174379';
  private pushCounter = 0;
  private reversalCounter = 0;
  queries: string[] = [];
  stkQueryResult: { resultCode: string; resultDesc: string; mpesaReceiptNumber?: string } | Error = {
    resultCode: '0',
    resultDesc: 'The service request processed successfully.',
    mpesaReceiptNumber: 'NLJ7X61XYZ',
  };
  reversals: { transactionId: string; amountMinor: number; tenantId: string }[] = [];
  /** Conversation ids handed back by the provider for the last reverse() call. */
  lastReversalIds: { conversationId: string; originatorConversationId: string } | null = null;

  async stkPush(input: { amountMinor: number; phone: string; tenantId: string }) {
    this.pushCounter += 1;
    return {
      merchantRequestId: `FAKE-M-${this.pushCounter}`,
      checkoutRequestId: `ws_CO_FAKE_${this.pushCounter}_${input.tenantId.slice(0, 8)}`,
      customerMessage: 'Stubbed STK prompt',
    };
  }

  async stkQuery(checkoutRequestId: string) {
    this.queries.push(checkoutRequestId);
    if (this.stkQueryResult instanceof Error) throw this.stkQueryResult;
    return this.stkQueryResult;
  }

  async reverse(input: { transactionId: string; amountMinor: number; tenantId: string }) {
    this.reversals.push(input);
    this.reversalCounter += 1;
    this.lastReversalIds = {
      conversationId: `AG_CONV_${this.reversalCounter}`,
      originatorConversationId: `AG_ORIG_${this.reversalCounter}`,
    };
    return this.lastReversalIds;
  }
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

// ── LIVE-mode callback verification (audit C1) ─────────────────────────────
// A stubbed Daraja client drives the live trust model deterministically: a
// success callback is only a NOTIFICATION — the provider's own
// transaction-status query must confirm it before money moves.

describe('LIVE-mode callback verification (stubbed Daraja)', () => {
  let liveApp: INestApplication;
  let fake: FakeDaraja;

  beforeAll(async () => {
    fake = new FakeDaraja();
    liveApp = await bootApp({ darajaClient: fake as unknown as DarajaClient });
  });

  afterAll(async () => {
    await liveApp.close();
  });

  afterEach(() => {
    fake.stkQueryResult = { resultCode: '0', resultDesc: 'The service request processed successfully.', mpesaReceiptNumber: 'NLJ7X61XYZ' };
  });

  async function startLiveGift(amount: string) {
    const pool = ownerPool();
    try {
      await pool.query("DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'mpesa-init-%'");
    } finally {
      await pool.end();
    }
    const member = await loginAs(liveApp, 'member@hkm.example', tenants.hkm);
    const res = await authed(liveApp, member).post('/v1/me/giving/mpesa', {
      fundId,
      amount,
      phone: '0712345678',
    });
    expect(res.status).toBe(202);
    expect(res.body.mode).toBe('live');
    return res.body as { donationId: string; paymentId: string; providerRef: string };
  }

  it('completes a genuine payment only after the provider query CONFIRMS it', async () => {
    const gift = await startLiveGift('600');
    const cb = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { amount: 600 }));
    expect(cb.status).toBe(200);

    // The service actually asked the provider (not just trusted the callback).
    expect(fake.queries).toContain(gift.providerRef);

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('completed');
    expect(state.payment_status).toBe('completed');
    expect(Number(state.receipt_count)).toBe(1);
  });

  it('IGNORES a forged success callback when the provider query DENIES it', async () => {
    const before = await countCompleted();
    const gift = await startLiveGift('700');
    fake.stkQueryResult = { resultCode: '1032', resultDesc: 'Request cancelled by user' };

    const cb = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { amount: 700 }));
    expect(cb.status).toBe(200); // 200 to Safaricom, but nothing moved:

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('pending'); // no receipt, no ledger
    expect(state.payment_status).toBe('initiated');
    expect(Number(state.receipt_count)).toBe(0);
    expect(await countCompleted()).toBe(before);
  });

  it('FAILS CLOSED when Daraja is unreachable (payment stays pending)', async () => {
    const gift = await startLiveGift('800');
    fake.stkQueryResult = new DarajaError('Daraja request failed: upstream timeout');

    const cb = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { amount: 800 }));
    expect(cb.status).toBe(200);

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('pending');
    expect(Number(state.receipt_count)).toBe(0);
  });

  it('refuses a sparse success callback without Amount/receipt (not confirmable)', async () => {
    const gift = await startLiveGift('400');
    const cb = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { omitMetadata: true }));
    expect(cb.status).toBe(200);

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('pending');
    expect(Number(state.receipt_count)).toBe(0);
  });

  it('holds a callback whose receipt disagrees with the provider query', async () => {
    const gift = await startLiveGift('450');
    fake.stkQueryResult = { resultCode: '0', resultDesc: 'ok', mpesaReceiptNumber: 'ZZZZZ99999' };
    const cb = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { amount: 450, receipt: 'AAAAA11111' }));
    expect(cb.status).toBe(200);

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('pending');
    expect(Number(state.receipt_count)).toBe(0);
  });

  it('records receipt provenance: provider-confirmed vs callback-supplied', async () => {
    const pool = ownerPool();
    try {
      // 1) Query exposes the receipt → provider-confirmed reference.
      const providerReceipt = await startLiveGift('510');
      await request(liveApp.getHttpServer())
        .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
        .send(darajaCallback(providerReceipt.providerRef, { amount: 510, receipt: 'NLJ7X61XYZ' }));
      const { rows: a } = await pool.query(
        "SELECT payload::jsonb->>'mpesaReceiptProvenance' AS p, payload::jsonb->>'mpesaReceiptNumber' AS r FROM payment_transactions WHERE id = $1",
        [providerReceipt.paymentId],
      );
      expect(a[0].p).toBe('provider_query');
      expect(a[0].r).toBe('NLJ7X61XYZ');

      // 2) Query confirms the transaction but exposes no receipt → the
      //    callback-supplied number is used, and FLAGGED as such.
      fake.stkQueryResult = { resultCode: '0', resultDesc: 'The service request processed successfully.' };
      const callbackReceipt = await startLiveGift('520');
      await request(liveApp.getHttpServer())
        .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
        .send(darajaCallback(callbackReceipt.providerRef, { amount: 520, receipt: 'CALLBK12345' }));
      const { rows: b } = await pool.query(
        "SELECT payload::jsonb->>'mpesaReceiptProvenance' AS p, payload::jsonb->>'mpesaReceiptNumber' AS r FROM payment_transactions WHERE id = $1",
        [callbackReceipt.paymentId],
      );
      expect(b[0].p).toBe('callback');
      expect(b[0].r).toBe('CALLBK12345');
    } finally {
      await pool.end();
    }
  });

  it('completes a LIVE-mode reversal only when the result echoes the provider conversation binding', async () => {
    // Genuine payment first (query confirms).
    const gift = await startLiveGift('900');
    await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { amount: 900 }));
    const completed = await donationState(gift.donationId);
    expect(completed.donation_status).toBe('completed');

    // Treasurer requests the reversal; Daraja (stub) is asked — with the
    // TENANT so the provider's callback URLs are tenant-scoped.
    const treasurer = await loginAs(liveApp, 'treasurer@hkm.example', tenants.hkm);
    const reverse = await authed(liveApp, treasurer).post(`/v1/finance/payments/mpesa/${gift.paymentId}/reverse`, {
      reason: 'Duplicate gift — member entered the amount twice',
    });
    expect(reverse.status).toBe(200);
    expect(reverse.body.status).toBe('requested'); // live: waits for Safaricom
    expect(fake.reversals).toHaveLength(1);
    expect(fake.reversals[0].transactionId).toBe('NLJ7X61XYZ');
    expect(fake.reversals[0].tenantId).toBe(tenants.hkm); // URLs are tenant-scoped
    expect(fake.lastReversalIds).toBeTruthy();

    // FORGED result: quotes the right TransactionID but cannot echo the
    // OriginatorConversationID the provider generated for OUR request.
    // Nothing moves — the reversal stays `requested`.
    const forged = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/reversal-result/${tenants.hkm}`)
      .send({
        Result: {
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          TransactionID: 'NLJ7X61XYZ',
          OriginatorConversationID: 'AG_FORGED_NOT_OURS',
        },
      });
    expect(forged.status).toBe(200); // 200 to Safaricom, but nothing changed:
    const afterForged = await donationState(gift.donationId);
    expect(afterForged.donation_status).toBe('completed'); // NOT reversed
    expect(afterForged.payment_status).toBe('completed');

    const pool = ownerPool();
    try {
      const audit = await pool.query(
        "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'payments.mpesa.reversal_result_unverified'",
      );
      expect(Number(audit.rows[0].n)).toBeGreaterThanOrEqual(1);
    } finally {
      await pool.end();
    }

    // The GENUINE result echoes the binding → contra entry posted.
    const result = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/reversal-result/${tenants.hkm}`)
      .send({
        Result: {
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          TransactionID: 'NLJ7X61XYZ',
          OriginatorConversationID: fake.lastReversalIds!.originatorConversationId,
        },
      });
    expect(result.status).toBe(200);

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('reversed');
    expect(state.payment_status).toBe('reversed');
  });

  it('marks a provider-refused reversal result as failed (with the binding)', async () => {
    const gift = await startLiveGift('910');
    await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(gift.providerRef, { amount: 910 }));
    expect((await donationState(gift.donationId)).donation_status).toBe('completed');

    const treasurer = await loginAs(liveApp, 'treasurer@hkm.example', tenants.hkm);
    await authed(liveApp, treasurer).post(`/v1/finance/payments/mpesa/${gift.paymentId}/reverse`, {
      reason: 'Wrong amount — member asked to undo this gift',
    });

    const result = await request(liveApp.getHttpServer())
      .post(`/v1/payments/mpesa/reversal-result/${tenants.hkm}`)
      .send({
        Result: {
          ResultCode: 2001,
          ResultDesc: 'Reversal was declined',
          TransactionID: 'NLJ7X61XYZ',
          OriginatorConversationID: fake.lastReversalIds!.originatorConversationId,
        },
      });
    expect(result.status).toBe(200);

    // Donation stays completed (only the reversal attempt failed).
    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('completed');
    expect(state.payment_status).toBe('completed');
  });
});

// ── Reversal callback URL routing (audit round 2, H2) ──────────────────────

describe('reversal callback URLs match the registered API routes', () => {
  it('generates tenant-scoped URLs that actually route (real DarajaClient, stubbed fetch)', async () => {
    const calls: { url: string; body: string }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: unknown, init?: { body?: string }) => {
      calls.push({ url: String(url), body: init?.body ?? '' });
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            access_token: 'stub-token',
            expires_in: '3599',
            ConversationID: 'AG_CONV_STUB',
            OriginatorCoversationID: 'AG_ORIG_STUB',
            ResponseCode: '0',
            ResponseDescription: 'Accept the service request successfully.',
          }),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    let requestResult: { originatorConversationId?: string };
    try {
      const client = new DarajaClient({
        environment: 'sandbox',
        consumerKey: 'key',
        consumerSecret: 'secret',
        shortcode: '174379',
        passkey: 'passkey',
        callbackBaseUrl: 'https://api.church.example/',
        initiatorName: 'testinitiator',
        securityCredential: 'credential',
      });
      requestResult = await client.reverse({
        transactionId: 'NLJ7X61XYZ',
        amountMinor: 50000,
        receiverShortcode: '174379',
        remarks: 'Route-shape verification',
        tenantId: tenants.hkm,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(requestResult.originatorConversationId).toBe('AG_ORIG_STUB');

    const reversalCall = calls.find((c) => c.url.includes('/mpesa/reversal/v1/request'));
    expect(reversalCall).toBeTruthy();
    const body = JSON.parse(reversalCall!.body) as { ResultURL: string; QueueTimeoutURL: string };
    // Tenant-scoped, exactly matching the controller routes with :tenantId.
    expect(body.ResultURL).toBe(`https://api.church.example/v1/payments/mpesa/reversal-result/${tenants.hkm}`);
    expect(body.QueueTimeoutURL).toBe(`https://api.church.example/v1/payments/mpesa/reversal-timeout/${tenants.hkm}`);

    // The generated paths must actually resolve on the running app — a
    // non-tenant URL (the round-1 bug) would 404 here.
    const resultPath = new URL(body.ResultURL).pathname;
    const timeoutPath = new URL(body.QueueTimeoutURL).pathname;
    const r1 = await request(app.getHttpServer())
      .post(resultPath)
      .send({ Result: { ResultCode: 0, ResultDesc: 'x', TransactionID: 'UNKNOWN_TXN', OriginatorConversationID: 'x' } });
    expect(r1.status).toBe(200);
    const r2 = await request(app.getHttpServer()).post(timeoutPath).send({});
    expect(r2.status).toBe(200);
  });
});

// ── Safaricom callback IP allowlist (defense in depth) ─────────────────────

describe('Safaricom callback IP allowlist', () => {
  let guardApp: INestApplication;

  beforeAll(async () => {
    process.env.MPESA_CALLBACK_ALLOWED_IPS = '196.201.214.0/24, 41.90.0.1';
    guardApp = await bootApp();
  });

  afterAll(async () => {
    await guardApp.close();
    delete process.env.MPESA_CALLBACK_ALLOWED_IPS;
  });

  it('rejects a callback from outside the configured Safaricom ranges (403)', async () => {
    const res = await request(guardApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .set('X-Forwarded-For', '203.0.113.9')
      .send(darajaCallback('ws_CO_ATTACKER_REF_1', { amount: 500 }));
    expect(res.status).toBe(403);
  });

  it('rejects a callback with a spoofable-loopback-unlisted source too', async () => {
    const res = await request(guardApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .set('X-Forwarded-For', '8.8.8.8')
      .send(darajaCallback('ws_CO_ATTACKER_REF_2', { amount: 500 }));
    expect(res.status).toBe(403);
  });

  it('accepts a callback from inside the CIDR range', async () => {
    const res = await request(guardApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .set('X-Forwarded-For', '196.201.214.200')
      .send(darajaCallback('ws_CO_UNKNOWN_OK_REF_3', { amount: 500 }));
    expect(res.status).toBe(200); // passes the guard (unknown ref → accepted)
  });

  it('accepts a callback matching an exact allowlist entry', async () => {
    const res = await request(guardApp.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .set('X-Forwarded-For', '41.90.0.1')
      .send(darajaCallback('ws_CO_UNKNOWN_OK_REF_4', { amount: 500 }));
    expect(res.status).toBe(200);
  });
});

// ── M-Pesa reversal lifecycle (audit H2) ───────────────────────────────────

describe('M-Pesa reversal lifecycle (simulated)', () => {
  /** Complete a simulated gift and return its ids. */
  async function completedGift(amount: string) {
    const pool = ownerPool();
    try {
      await pool.query("DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'mpesa-init-%'");
    } finally {
      await pool.end();
    }
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const start = await authed(app, member).post('/v1/me/giving/mpesa', {
      fundId,
      amount,
      phone: '0712345678',
    });
    const { donationId, paymentId, providerRef } = start.body;
    await request(app.getHttpServer())
      .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
      .send(darajaCallback(providerRef, { amount: Number(amount) }));
    return { donationId, paymentId, providerRef };
  }

  it('reverses a completed payment with an append-only mirror entry (ledger stays balanced)', async () => {
    const gift = await completedGift('333');

    const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
    const res = await authed(app, treasurer).post(`/v1/finance/payments/mpesa/${gift.paymentId}/reverse`, {
      reason: 'Gift recorded against the wrong fund — member confirmed',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed'); // simulated mode completes now
    expect(res.body.mode).toBe('simulated');

    const state = await donationState(gift.donationId);
    expect(state.donation_status).toBe('reversed');
    expect(state.payment_status).toBe('reversed');
    expect(Number(state.receipt_count)).toBe(1); // receipt stays as history

    // The mirror entry was posted (status reversed + a GIVING-REVERSAL twin),
    // and the whole tenant ledger still balances.
    const pool = ownerPool();
    try {
      const { rows } = await pool.query(
        `SELECT
           (SELECT count(*)::int FROM journal_entries je
              WHERE je.tenant_id = $1 AND je.reference = 'GIVING-REVERSAL') AS reversal_entries,
           (SELECT COALESCE(SUM(jl.debit), 0)::numeric FROM journal_lines jl
              JOIN journal_entries je ON je.id = jl.entry_id
              WHERE je.tenant_id = $1 AND je.status = 'posted') AS debits,
           (SELECT COALESCE(SUM(jl.credit), 0)::numeric FROM journal_lines jl
              JOIN journal_entries je ON je.id = jl.entry_id
              WHERE je.tenant_id = $1 AND je.status = 'posted') AS credits`,
        [tenants.hkm],
      );
      expect(Number(rows[0].reversal_entries)).toBeGreaterThanOrEqual(1);
      expect(Number(rows[0].debits)).toBeCloseTo(Number(rows[0].credits), 2);
    } finally {
      await pool.end();
    }
  });

  it('is idempotent: a second reversal request is refused (409)', async () => {
    const gift = await completedGift('444');
    const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
    const first = await authed(app, treasurer).post(`/v1/finance/payments/mpesa/${gift.paymentId}/reverse`, {
      reason: 'Duplicate gift — member entered the amount twice',
    });
    expect(first.status).toBe(200);
    const second = await authed(app, treasurer).post(`/v1/finance/payments/mpesa/${gift.paymentId}/reverse`, {
      reason: 'Trying to reverse the same payment again',
    });
    expect(second.status).toBe(409);
  });

  it('refuses to reverse a payment that is not completed', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const start = await authed(app, member).post('/v1/me/giving/mpesa', {
      fundId,
      amount: '555',
      phone: '0712345678',
    });
    const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
    const res = await authed(app, treasurer).post(`/v1/finance/payments/mpesa/${start.body.paymentId}/reverse`, {
      reason: 'Should not be possible while payment is pending',
    });
    expect(res.status).toBe(409);
  });

  it('keeps reversal behind the giving:write permission', async () => {
    const gift = await completedGift('222');
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const res = await authed(app, member).post(`/v1/finance/payments/mpesa/${gift.paymentId}/reverse`, {
      reason: 'A plain member must not move church money',
    });
    expect(res.status).toBe(403);
  });
});
