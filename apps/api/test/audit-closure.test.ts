/**
 * Re-audit of the two former audits: regression tests for every gap that
 * was still open (C3, C6, H5, H9, H14, H15, H16, H19, H20, M7, M10) and
 * closed in this round. Each test names the finding it guards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { authed, bootApp, loginAs, ownerPool, testTenants, type Session } from './harness';
import type { MailMessage, MailTransport } from '../src/common/mail.service';
import { encryptContent, decryptContent } from '@church-connect/auth';

let tenants: { hkm: string; lwc: string };

class CaptureTransport implements MailTransport {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
}

// ── M7 stub: a Daraja client whose transaction STATUS QUERY disagrees
// with a forged failure callback. ──────────────────────────────────────────
class ContradictingDaraja {
  async stkPush(input: { tenantId: string }) {
    return {
      merchantRequestId: 'FAKE-M-1',
      checkoutRequestId: `ws_CO_M7_${input.tenantId.slice(0, 8)}`,
      customerMessage: 'Stubbed STK prompt',
    };
  }
  // The provider says the transaction SUCCEEDED.
  async stkQuery() {
    return { resultCode: '0', resultDesc: 'The service request is processed successfully.' };
  }
  async reverse() {
    return { conversationId: 'C', originatorConversationId: 'O' };
  }
}

describe('audit closure — H14 expenses, H15 welfare, H19 numbering, H5 branch scope', () => {
  let app: INestApplication;
  const capture = new CaptureTransport();

  beforeAll(async () => {
    app = await bootApp({ mailTransport: capture });
    tenants = testTenants();
  });
  afterAll(async () => {
    await app.close();
  });

  it('H14: nobody approves their own expense request (requester resolved from the session)', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const created = await authed(app, owner).post('/v1/accounting/expenses', {
      title: 'Sound cable',
      amount: '2500',
      category: 'media',
    });
    expect(created.status).toBe(201);
    const expenseId = created.body.id;
    expect(created.body.status).toBe('submitted');

    const selfApproval = await authed(app, owner).patch(`/v1/accounting/expenses/${expenseId}/decision`, {
      decision: 'approved',
    });
    expect(selfApproval.status).toBe(403);
    expect(selfApproval.body.message ?? selfApproval.body.error?.message ?? '').toMatch(/own expense/i);
  });

  it('H14: approve → pay works, posts a ledger entry and stores the decision-maker', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
    const created = await authed(app, owner).post('/v1/accounting/expenses', {
      title: 'Projector bulb',
      amount: '8000',
      category: 'equipment',
    });
    const expenseId = created.body.id;

    const approved = await authed(app, treasurer).patch(`/v1/accounting/expenses/${expenseId}/decision`, {
      decision: 'approved',
    });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');

    const paid = await authed(app, treasurer).patch(`/v1/accounting/expenses/${expenseId}/decision`, {
      decision: 'paid',
    });
    expect(paid.status).toBe(200);
    expect(paid.body.status).toBe('paid');
    expect(paid.body.decidedByMemberId).toBeTruthy();
    expect(paid.body.notes).toMatch(/ledger:/);

    // The ledger entry is real, posted and balanced.
    const pool = ownerPool();
    const { rows } = await pool.query(
      `SELECT je.id, sum(jl.debit) AS debits, sum(jl.credit) AS credits
         FROM journal_entries je JOIN journal_lines jl ON jl.entry_id = je.id
        WHERE je.reference = 'EXPENSE' AND je.description LIKE '%Projector bulb%'
        GROUP BY je.id`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(String(rows[0].debits)).toBe(String(rows[0].credits));
    expect(Number(rows[0].debits)).toBeGreaterThan(0);

    // Paying twice is refused (already paid).
    const rePaid = await authed(app, treasurer).patch(`/v1/accounting/expenses/${expenseId}/decision`, {
      decision: 'paid',
    });
    expect(rePaid.status).toBe(409);
  });

  it('H15: welfare disbursements respect the case status, the amount limit, and post to the ledger', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const members = await authed(app, owner).get('/v1/members?page=1&pageSize=50');
    const memberId = members.body.items.find((m: { email: string }) => m.email === 'member@hkm.example')?.id;

    const caseRes = await authed(app, owner).post('/v1/welfare', {
      memberId,
      caseType: 'financial',
      description: 'Rent support',
      requestedAmount: '10000',
    });
    expect([200, 201]).toContain(caseRes.status);
    const caseId = caseRes.body.id;

    const first = await authed(app, owner).post(`/v1/welfare/${caseId}/disbursements`, {
      amount: '6000',
      method: 'cash',
    });
    expect([200, 201]).toContain(first.status);
    expect(first.body.approvedByMemberId).toBeTruthy(); // from the session, not the body

    // Over the case limit → rejected.
    const over = await authed(app, owner).post(`/v1/welfare/${caseId}/disbursements`, {
      amount: '6000',
    });
    expect(over.status).toBe(400);

    // Closing the case blocks further disbursements.
    const closePool = ownerPool();
    await closePool.query(`UPDATE welfare_cases SET status = 'closed' WHERE id = $1`, [caseId]);
    const closed = await authed(app, owner).post(`/v1/welfare/${caseId}/disbursements`, {
      amount: '1000',
    });
    expect(closed.status).toBe(409);

    // The disbursement posted a balanced WELFARE ledger entry.
    const pool = ownerPool();
    const { rows } = await pool.query(
      `SELECT sum(jl.debit) AS debits, sum(jl.credit) AS credits
         FROM journal_entries je JOIN journal_lines jl ON jl.entry_id = je.id
        WHERE je.reference = 'WELFARE' AND je.tenant_id = $1`,
      [tenants.hkm],
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(String(rows[0].debits)).toBe(String(rows[0].credits));
    expect(Number(rows[0].debits)).toBeGreaterThan(0);
  });

  it('H19: converting a visitor does not break future visitor numbering', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const first = await authed(app, owner).post('/v1/visitors', {
      firstName: 'Daisy',
      lastName: 'Wanjiru',
      visitDate: new Date().toISOString().slice(0, 10),
    });
    expect([200, 201]).toContain(first.status);
    const firstNumber = String(first.body.visitor.membershipNumber);
    expect(firstNumber).toMatch(/^CC-V\d+$/);

    // Convert the visitor to a member (this used to LOWER the count-based
    // number source and force a duplicate on the next insert).
    const memberId = first.body.visitor.id;
    const converted = await authed(app, owner).patch(`/v1/members/${memberId}`, { status: 'member' });
    expect(converted.status).toBeLessThan(400);

    const second = await authed(app, owner).post('/v1/visitors', {
      firstName: 'Peter',
      lastName: 'Kariuki',
      visitDate: new Date().toISOString().slice(0, 10),
    });
    expect([200, 201]).toContain(second.status);
    const secondNumber = String(second.body.visitor.membershipNumber);
    expect(secondNumber).toMatch(/^CC-V\d+$/);
    expect(secondNumber).not.toBe(firstNumber);
  });

  it('H5: a branch pastor sees only their own branch (plus unassigned members)', async () => {
    const pastor = await loginAs(app, 'pastor@hkm.example', tenants.hkm); // Ruai Branch role
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);

    const asPastor = await authed(app, pastor).get('/v1/members?page=1&pageSize=100');
    const asOwner = await authed(app, owner).get('/v1/members?page=1&pageSize=100');
    expect(asPastor.status).toBe(200);
    expect(asOwner.status).toBe(200);

    const pool = ownerPool();
    const { rows } = await pool.query(
      `SELECT b.name AS branch, count(*)::int AS members
         FROM members m LEFT JOIN branches b ON b.id = m.branch_id
        WHERE m.tenant_id = $1 AND m.status <> 'visitor'
        GROUP BY b.name ORDER BY b.name`,
      [tenants.hkm],
    );
    const otherBranches = rows.filter((r) => r.branch !== 'Ruai Branch' && r.branch !== null);
    expect(otherBranches.length).toBeGreaterThan(0); // other-branch members exist

    const pastorBranches = new Set(
      (asPastor.body.items as { branchId: string | null }[])
        .map((m) => m.branchId)
        .filter((b): b is string => b !== null),
    );
    // Every branch the pastor can see is either Ruai or the shared
    // (null) scope — never another branch.
    if (pastorBranches.size > 0) {
      const { rows: allowed } = await pool.query(`SELECT id FROM branches WHERE tenant_id = $1 AND name = 'Ruai Branch'`, [tenants.hkm]);
      for (const branchId of pastorBranches) {
        expect(allowed.some((a) => a.id === branchId)).toBe(true);
      }
    }
    expect((asPastor.body.items as unknown[]).length).toBeLessThan((asOwner.body.items as unknown[]).length);
  });

  it('H5: a branch pastor can open their own /v1/me profile', async () => {
    const pastor = await loginAs(app, 'pastor@hkm.example', tenants.hkm); // Ruai Branch role
    const me = await authed(app, pastor).get('/v1/me');
    expect(me.status).toBe(200);
    expect(me.body.email).toBe('pastor@hkm.example');
  });

  it('H9: staff can list and process data-subject requests (Kenya DPA)', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);

    const filed = await authed(app, member).post('/v1/me/data-requests', {
      requestType: 'data_export',
      note: 'Please send me my records.',
    });
    expect([200, 201]).toContain(filed.status);
    const requestId = filed.body.id ?? filed.body.request?.id;

    const listed = await authed(app, admin).get('/v1/staff/data-requests');
    expect(listed.status).toBe(200);
    expect((listed.body.items as unknown[]).some((r) => (r as { id: string }).id === requestId)).toBe(true);

    // Completing a data_export via PATCH is refused — staff must run the
    // actual export fulfillment action.
    const refused = await authed(app, admin).patch(`/v1/staff/data-requests/${requestId}`, {
      status: 'completed',
      note: 'Export delivered by email.',
    });
    expect(refused.status).toBe(400);

    const exported = await authed(app, admin).post(`/v1/staff/data-requests/${requestId}/export`);
    expect([200, 201]).toContain(exported.status);
    expect(exported.body.requestId).toBe(requestId);
    expect(exported.body.account).toBeTruthy();

    const mine = await authed(app, member).get('/v1/me/data-requests');
    expect((mine.body as { items: { id: string; status: string }[] }).items.find((r) => r.id === requestId)?.status).toBe('completed');
  });
});

describe('audit closure — C6, C3, H20, H16', () => {
  let app: INestApplication;
  const capture = new CaptureTransport();

  beforeAll(async () => {
    app = await bootApp({ mailTransport: capture });
    tenants = testTenants();
  });
  afterAll(async () => {
    await app.close();
  });

  it('C6: per-tenant M-Pesa credentials are stored ENCRYPTED and never returned', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const saved = await authed(app, owner).put('/v1/accounting/mpesa/settings', {
      environment: 'sandbox',
      consumerKey: 'AKIA-test-consumer-key-12345',
      consumerSecret: 'super-secret-consumer-secret-67890',
      passkey: 'bfb279f9aa9bdbcf158e97dd71a467cd10ba0b5e',
      shortcode: '174379',
      callbackBaseUrl: 'https://api.churchconnect.example',
    });
    expect(saved.status).toBe(200);
    expect(saved.body.configured).toBe(true);
    // Masked read-back: no secret material in the response.
    const body = JSON.stringify(saved.body);
    expect(body).not.toContain('super-secret-consumer-secret-67890');
    expect(body).not.toContain('bfb279f9aa9bdbcf158e97dd71a467cd10ba0b5e');
    expect(saved.body.consumerKeyMasked).toMatch(/••••/);

    // At rest: ciphertext, not plaintext.
    const pool = ownerPool();
    const { rows } = await pool.query(`SELECT consumer_key_encrypted, consumer_secret_encrypted FROM tenant_mpesa_settings WHERE tenant_id = $1`, [tenants.hkm]);
    expect(rows.length).toBe(1);
    expect(rows[0].consumer_key_encrypted).not.toContain('AKIA-test-consumer-key-12345');
    expect(rows[0].consumer_secret_encrypted).not.toContain('super-secret-consumer-secret-67890');

    // Members without settings:write cannot read or write them.
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const readAsMember = await authed(app, member).get('/v1/accounting/mpesa/settings');
    expect(readAsMember.status).toBe(403);

    // Clean up: the saved settings row would otherwise override the
    // stubbed Daraja client in OTHER suites sharing this database.
    await pool.query('DELETE FROM tenant_mpesa_settings WHERE tenant_id = $1', [tenants.hkm]);
  });

  it('H20: an EMAIL campaign is really emailed (channel honoured, per-recipient status)', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const before = capture.sent.length;

    const created = await authed(app, owner).post('/v1/comms/campaigns', {
      title: 'Sunday service reminder',
      body: 'This Sunday we celebrate thanksgiving together — 9:00 AM.',
      channel: 'email',
    });
    expect([200, 201]).toContain(created.status);
    const campaignId = created.body.id;

    // Dispatch the queued job directly (the worker poll loop is not
    // started inside the test harness).
    const jobService = app.get((await import('../src/modules/digital/job.service')).JobService);
    await (jobService as unknown as { run: (id: string, t: string | null, q: string, p: Record<string, unknown>) => Promise<void> }).run(
      'test-campaign',
      tenants.hkm,
      'campaign.dispatch',
      { campaignId },
    );

    const emailed = capture.sent.slice(before).filter((m) => m.subject === 'Sunday service reminder');
    expect(emailed.length).toBeGreaterThan(0); // members with accounts were emailed
    expect(emailed[0].text).toContain('thanksgiving');

    const pool = ownerPool();
    const { rows } = await pool.query(
      `SELECT delivery_status, count(*)::int AS n FROM message_recipients WHERE campaign_id = $1 GROUP BY delivery_status`,
      [campaignId],
    );
    const byStatus = Object.fromEntries(rows.map((r) => [r.delivery_status, r.n]));
    expect((byStatus.sent ?? 0) + (byStatus.skipped_no_email_account ?? 0)).toBeGreaterThan(0);
    expect(byStatus.sent ?? 0).toBe(emailed.length);
    const { rows: campaignRows } = await pool.query(`SELECT status, sent_count FROM message_campaigns WHERE id = $1`, [campaignId]);
    expect(campaignRows[0].status).toBe('sent');
    expect(Number(campaignRows[0].sent_count)).toBe(emailed.length);
  });

  it('H20: SMS campaigns are refused honestly at creation (no provider)', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const res = await authed(app, owner).post('/v1/comms/campaigns', {
      title: 'SMS blast',
      body: 'Hello',
      channel: 'sms',
    });
    expect(res.status).toBe(400);
    expect(res.body.message ?? res.body.error?.message ?? '').toMatch(/SMS/i);
  });

  it('H16: the daily run schedules TOMORROW (automations survive day one)', async () => {
    const jobService = app.get((await import('../src/modules/digital/job.service')).JobService);
    await (jobService as unknown as { ensureDailyAutomations: (daysAhead?: number) => Promise<void> }).ensureDailyAutomations(1);
    const pool = ownerPool();
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM jobs WHERE queue = 'automations.daily' AND run_at::date = (now() + interval '1 day')::date`,
    );
    expect(Number(rows[0].n)).toBeGreaterThan(0);
  });

  it('C3: the export is COMPLETE and requires the CHURCH OWNER\'S one-time code', async () => {
    const platform: Session = await loginAs(app, 'platform@churchconnect.dev');
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);

    // 1. Without a code: nothing is exported, the owner is emailed.
    const before = capture.sent.length;
    const request1 = await authed(app, platform).get(`/v1/platform/tenants/${tenants.hkm}/export`);
    expect(request1.status).toBe(200);
    expect(request1.body.status).toBe('awaiting_owner_authorisation');

    const ownerMail = capture.sent.slice(before).find((m) => m.subject.includes('Authorise'));
    expect(ownerMail).toBeTruthy();
    expect(ownerMail!.to).toBe('owner@hkm.example');
    const code = ownerMail!.text.match(/([A-Za-z0-9_-]{20,})\s*$/m)?.[1] ?? ownerMail!.text.match(/([A-Za-z0-9_-]{20,})/)?.[1];
    expect(code).toBeTruthy();

    // A wrong code is refused.
    const wrong = await authed(app, platform).get(`/v1/platform/tenants/${tenants.hkm}/export?ownerCode=not-the-code`);
    expect(wrong.status).toBe(401);

    // 2. With the owner's code: the COMPLETE export — real member records,
    //    not counts.
    const exportRes = await authed(app, platform).get(`/v1/platform/tenants/${tenants.hkm}/export?ownerCode=${code}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.format).toBe('church-connect/tenant-export/3');
    const tables = exportRes.body.tables as Record<string, unknown[]>;
    expect(tables.members.length).toBeGreaterThan(20); // actual member records
    expect(tables.donations?.length ?? 0).toBeGreaterThan(0);
    expect(tables.journal_lines?.length ?? 0).toBeGreaterThan(0);
    expect(tables.attendance_records?.length ?? 0).toBeGreaterThan(0);
    expect((tables.members as { email: string }[]).some((m) => m.email === 'member@hkm.example')).toBe(true);

    // The code is single-use.
    const reuse = await authed(app, platform).get(`/v1/platform/tenants/${tenants.hkm}/export?ownerCode=${code}`);
    expect(reuse.status).toBe(401);
  });

  it('C3: offboarding is a SOFT delete with a 30-day retention window', async () => {
    // A throwaway tenant, so parallel suites are unaffected.
    const pool = ownerPool();
    const slug = `offboard-test-${Date.now()}`;
    const { rows } = await pool.query(
      `INSERT INTO tenants (name, slug, status) VALUES ('Offboard Test Church', $1, 'active') RETURNING id`,
      [slug],
    );
    const scratchId = rows[0].id;

    const platform = await loginAs(app, 'platform@churchconnect.dev');
    const offboard = await authed(app, platform).post(`/v1/platform/tenants/${scratchId}/offboard`, { confirmSlug: slug });
    expect([200, 201]).toContain(offboard.status);
    expect(offboard.body.purgeNotBefore).toBeTruthy();

    const { rows: after } = await pool.query(`SELECT status, offboarded_at, purge_not_before FROM tenants WHERE id = $1`, [scratchId]);
    expect(after[0].status).toBe('offboarded');
    expect(after[0].offboarded_at).toBeTruthy();
    const windowDays = (new Date(after[0].purge_not_before).getTime() - Date.now()) / 86400000;
    expect(windowDays).toBeGreaterThan(28);
    expect(windowDays).toBeLessThan(32);

    // The row still EXISTS (soft delete) — nothing was hard-deleted.
    const { rows: still } = await pool.query(`SELECT count(*)::int AS n FROM tenants WHERE id = $1`, [scratchId]);
    expect(Number(still[0].n)).toBe(1);
    await pool.query(`DELETE FROM tenants WHERE id = $1`, [scratchId]);
  });
});

describe('audit closure — M7 (verified failure claims) and M10 (key rotation)', () => {
  it('M10: rotated keys produce v2 payloads; legacy data stays readable', () => {
    const legacyKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const rotated = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

    // Legacy behaviour (no rotation key): unprefixed payload.
    const legacy = encryptContent('pastoral note', legacyKey);
    expect(legacy.startsWith('v2:')).toBe(false);
    expect(decryptContent(legacy, legacyKey)).toBe('pastoral note');

    // With ENCRYPTION_KEY_V2: new writes are v2 and readable with the
    // rotated key; legacy payloads still decrypt.
    process.env.ENCRYPTION_KEY_V2 = rotated;
    try {
      const v2 = encryptContent('new note', legacyKey);
      expect(v2.startsWith('v2:')).toBe(true);
      expect(decryptContent(v2, legacyKey)).toBe('new note');
      expect(decryptContent(legacy, legacyKey)).toBe('pastoral note');
    } finally {
      delete process.env.ENCRYPTION_KEY_V2;
    }

    // Removing the rotated key while v2 rows exist fails LOUDLY (named).
    process.env.ENCRYPTION_KEY_V2 = rotated;
    const v2 = encryptContent('x', legacyKey);
    delete process.env.ENCRYPTION_KEY_V2;
    expect(() => decryptContent(v2, legacyKey)).toThrow(/ENCRYPTION_KEY_V2/);
  });

  it('M7: a forged FAILURE callback is NOT applied when the provider says SUCCESS', async () => {
    const app = await bootApp({ darajaClient: new ContradictingDaraja() as never });
    try {
      tenants = testTenants();
      const treasurer = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);
      // A DIFFERENT member than finance-mpesa.test.ts uses — that file runs
      // in parallel and exhausts the per-member STK rate-limit budget.
      const member = await loginAs(app, 'seniorpastor@hkm.example', tenants.hkm);
      const funds = await authed(app, treasurer).get('/v1/giving/funds');
      expect(funds.status).toBe(200);
      const fundId = (funds.body.items as { id: string; accountCode: string | null }[]).find((f) => f.accountCode !== null)?.id;

      const start = await authed(app, member).post('/v1/me/giving', {
        fundId,
        amount: '400',
        phone: '0712345678',
      });
      expect(start.status).toBe(202);
      const { donationId, providerRef } = start.body;

      // Forged failure callback — but the provider's status query says the
      // money WAS taken. The failure claim must be held, not applied.
      const cb = await request(app.getHttpServer())
        .post(`/v1/payments/mpesa/callback/${tenants.hkm}`)
        .send({
          Body: {
            stkCallback: {
              MerchantRequestID: '29115-34620561-1',
              CheckoutRequestID: providerRef,
              ResultCode: 1032, // "Request cancelled by user"
              ResultDesc: 'Request cancelled by user',
            },
          },
        });
      expect(cb.status).toBe(200);
      expect(cb.body.ResultDesc).toMatch(/held/i);

      const pool = ownerPool();
      const { rows } = await pool.query(
        `SELECT status FROM payment_transactions WHERE donation_id = $1 LIMIT 1`,
        [donationId],
      );
      expect(rows[0].status).toBe('initiated'); // NOT failed — the claim was unverified
    } finally {
      await app.close();
    }
  });
});
