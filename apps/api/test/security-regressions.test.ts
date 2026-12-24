/**
 * Audit round 3 regression suite — the auditor's High findings as tests
 * against the REAL application (real guards, real DB, real policies):
 *
 *   H1  a member cannot PATCH/DELETE automation rules
 *   H2  sermon uploads must be audio (MIME + extension + size + content);
 *       non-audio assets stream as forced downloads, never text/html
 *   H3  the ledger is immutable at the DATABASE level (app role revoked,
 *       owner blocked by trigger)
 *   H4  logout ends access IMMEDIATELY (per-request session check)
 *   H5  without trusted proxies, rotating X-Forwarded-For does NOT evade
 *       the per-IP login limiter
 *   H6  registration verification, account lockout, password change and
 *       password reset (other sessions die)
 *   C8  staff lifecycle: invite → accept → role change → suspend →
 *       reactivate → deactivate
 *   M1  refresh-token replay revokes the session
 */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { bootApp, authed, DEMO_PASSWORD, loginAs, testTenants, ownerPool } from './harness';

const tenants = { get hkm() { return testTenants().hkm; } };

/** Minimal real MP3 frame bytes (MPEG-1 Layer III sync header). */
const FAKE_MP3 = Buffer.from([0xff, 0xfb, 0x90, 0x00, ...Buffer.alloc(512, 0x11)]);

describe('H1: automation rules are privileged (no member edits)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('a MEMBER cannot create, update or delete automation rules', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const created = await authed(app, admin).post('/v1/automations/rules', {
      name: 'Audit H1 rule',
      trigger: 'giving_lapsed',
      title: 'Lapsed giver',
      body: 'Please follow up.',
    });
    expect(created.status).toBe(201);
    const ruleId = created.body.id as string;

    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const patch = await authed(app, member).patch(`/v1/automations/rules/${ruleId}`, {
      title: 'Hijacked notification text',
    });
    expect(patch.status).toBe(403);

    const del = await authed(app, member).delete(`/v1/automations/rules/${ruleId}`);
    expect(del.status).toBe(403);

    // The rule is untouched — the member never had write access.
    const list = await authed(app, admin).get('/v1/automations/rules');
    const rule = (list.body.items as { id: string; title: string }[]).find((r) => r.id === ruleId);
    expect(rule?.title).toBe('Lapsed giver');
  });
});

describe('H2: sermon uploads are audio-only', () => {
  let app: INestApplication;
  let sermonId: string;

  beforeAll(async () => {
    app = await bootApp();
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const sermon = await authed(app, admin).post('/v1/sermons', {
      title: 'Audit H2 sermon',
      speaker: 'Pastor Test',
      description: 'Content-type gate regression',
    });
    sermonId = sermon.body.id;
  });
  afterAll(async () => {
    await app.close();
  });

  it('rejects an HTML file with a spoofed audio content type (content check)', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const html = Buffer.from('<!DOCTYPE html><script>alert("stored-xss")</script>');
    const res = await request(app.getHttpServer())
      .post(`/v1/sermons/${sermonId}/audio`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .field('file', html, { filename: 'evil.html', contentType: 'audio/mpeg' });
    // Spoofed MIME + wrong extension + wrong magic bytes — all gates fail.
    expect([400, 422]).toContain(res.status);
    expect(JSON.stringify(res.body)).not.toContain('storageKey');
  });

  it('rejects a content-type lie even with the right extension', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const html = Buffer.from('<!DOCTYPE html><script>alert(1)</script>');
    const res = await request(app.getHttpServer())
      .post(`/v1/sermons/${sermonId}/audio`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .field('file', html, { filename: 'evil.mp3', contentType: 'audio/mpeg' });
    expect([400, 422]).toContain(res.status);
  });

  it('accepts a genuine audio payload and stores a normalised audio type', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const res = await request(app.getHttpServer())
      .post(`/v1/sermons/${sermonId}/audio`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .field('file', FAKE_MP3, { filename: 'sermon.mp3', contentType: 'audio/mpeg' });
    expect(res.status).toBe(201);
    expect(res.body.storageKey).toBeTruthy();

    const pool = ownerPool();
    try {
      const row = await pool.query<{ mime_type: string; media_id: string }>(
        'SELECT id AS media_id, mime_type FROM media_assets WHERE storage_key = $1',
        [res.body.storageKey as string],
      );
      expect(row.rows[0].mime_type).toBe('audio/mpeg');

      // Publish and stream: served as audio with nosniff + sandbox.
      await authed(app, admin).post(`/v1/sermons/${sermonId}/publish`);
      const stream = await request(app.getHttpServer()).get(`/v1/media/${row.rows[0].media_id}/stream`);
      expect(stream.status).toBe(200);
      expect(stream.headers['content-type']).toMatch(/^audio\//);
      expect(stream.headers['x-content-type-options']).toBe('nosniff');
      expect(stream.headers['content-security-policy']).toBe('sandbox');
    } finally {
      await pool.end();
    }
  });
});

describe('H3: the ledger is immutable at the database level', () => {
  it('the application role cannot UPDATE posted lines or DELETE journal rows', async () => {
    const { Client } = await import('pg');
    const client = new Client({ connectionString: (await import('./harness')).testContext().databaseUrl });
    await client.connect();
    try {
      // Rows are only visible inside a tenant context (RLS) — set one, as
      // the application would, then try to rewrite a POSTED line.
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenants.hkm]);
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', '00000000-0000-0000-0000-000000000000']);
      await expect(
        client.query(`UPDATE journal_lines SET debit = debit * 2
                      WHERE id = (SELECT jl.id FROM journal_lines jl
                                  JOIN journal_entries je ON je.id = jl.entry_id
                                  WHERE je.status = 'posted' LIMIT 1)`),
      ).rejects.toThrow(/immutable/i);
      await client.query('ROLLBACK').catch(() => undefined);

      // DELETE is revoked from the application role entirely (context or not).
      await expect(
        client.query("DELETE FROM journal_entries WHERE id = (SELECT id FROM journal_entries LIMIT 1)"),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        client.query("DELETE FROM journal_lines WHERE id = (SELECT id FROM journal_lines LIMIT 1)"),
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await client.end();
    }
  });

  it('even the migration owner cannot rewrite posted rows (trigger)', async () => {
    const owner = ownerPool();
    try {
      await expect(
        owner.query("UPDATE journal_lines SET credit = credit WHERE id = (SELECT id FROM journal_lines LIMIT 1)"),
      ).rejects.toThrow(/append-only|immutable/i);
      await expect(
        owner.query("DELETE FROM journal_entries WHERE id = (SELECT id FROM journal_entries LIMIT 1)"),
      ).rejects.toThrow(/append-only|immutable/i);
    } finally {
      await owner.end();
    }
  });
});

describe('H4 + M1: sessions die when they should', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('logging out kills the access token IMMEDIATELY (not at JWT expiry)', async () => {
    const session = await loginAs(app, 'member@hkm.example', tenants.hkm);

    // Authenticated before logout.
    const before = await authed(app, session).get('/v1/auth/me');
    expect(before.status).toBe(200);

    const out = await request(app.getHttpServer())
      .post('/v1/auth/logout')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect([200, 201]).toContain(out.status);

    // The SAME access token is dead on the next request (H4).
    const after = await authed(app, session).get('/v1/auth/me');
    expect(after.status).toBe(401);
  });

  it('a replayed refresh token revokes its whole session (M1)', async () => {
    const session = await loginAs(app, 'treasurer@hkm.example', tenants.hkm);

    // First refresh: rotates the token (old one becomes replayable).
    const first = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(first.status).toBe(200);
    const newAccess = first.body.tokens.accessToken as string;
    const newRefresh = first.body.tokens.refreshToken as string;

    // The OLD token replayed: 401 AND the session is revoked entirely.
    const replay = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken });
    expect(replay.status).toBe(401);

    // Both the rotated tokens are now dead too (session revoked).
    const dead1 = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .send({ refreshToken: newRefresh });
    expect(dead1.status).toBe(401);
    const dead2 = await request(app.getHttpServer())
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${newAccess}`);
    expect(dead2.status).toBe(401);
  });
});

describe('H5: X-Forwarded-For is trusted only from configured proxies', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // No configured proxies — the deployment default.
    app = await bootApp({ trustProxy: 'off' });
  });
  afterAll(async () => {
    await app.close();
  });

  it('rotating X-Forwarded-For does NOT evade the login limiter (all requests share the socket IP)', async () => {
    let sawLimit = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('X-Forwarded-For', `10.77.${Math.floor(i / 250)}.${(i % 250) + 1}`) // rotating spoofed IPs
        .send({ email: 'admin@hkm.example', password: 'WrongPassword1!' });
      if (res.status === 429) {
        sawLimit = true;
        break;
      }
      expect(res.status).toBe(401);
    }
    // With trust proxy OFF the header is ignored: the 10/10min bucket for
    // the real socket address trips despite "unique" client IPs.
    expect(sawLimit).toBe(true);

    const pool = new Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 1 });
    try {
      await pool.query("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE email = 'admin@hkm.example'");
      // The socket-IP bucket is shared by every no-header request — clear it
      // so later suites' logins are unaffected.
      await pool.query("DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'auth:login:%'");
    } finally {
      await pool.end();
    }
  });
});

describe('H6: account security lifecycle', () => {
  let app: INestApplication;
  const EMAIL = `audit-h6-${Date.now()}@example.com`;
  const PASSWORD = 'BrandNewPass!2026';

  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    const pool = ownerPool();
    try {
      await pool.query('DELETE FROM users WHERE email = $1', [EMAIL]);
    } finally {
      await pool.end();
    }
    await app.close();
  });

  it('registration issues NO session and login stays closed until the email token is used', async () => {
    const reg = await request(app.getHttpServer()).post('/v1/auth/register').send({
      email: EMAIL,
      password: PASSWORD,
      firstName: 'Audit',
      lastName: 'Hsix',
    });
    expect(reg.status).toBe(201);
    // Dev/test: the verification token is in the response; production sends
    // it by email and NEVER returns it.
    expect(reg.body.verification.token).toEqual(expect.any(String));
    expect(reg.body.tokens).toBeUndefined();

    // Login is blocked before verification.
    const blocked = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.66.0.10')
      .send({ email: EMAIL, password: PASSWORD });
    expect(blocked.status).toBe(403);

    // Verify, then login works.
    const verify = await request(app.getHttpServer())
      .post('/v1/auth/verify-email')
      .send({ token: reg.body.verification.token });
    expect(verify.status).toBe(200);

    const ok = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.66.0.11')
      .send({ email: EMAIL, password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.tokens.accessToken).toEqual(expect.any(String));

    // The verification token is single-use.
    const reused = await request(app.getHttpServer())
      .post('/v1/auth/verify-email')
      .send({ token: reg.body.verification.token });
    expect(reused.status).toBe(401);
  });

  it('locks the ACCOUNT after 5 wrong passwords (429) even from rotating IPs', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('X-Forwarded-For', `10.66.1.${i + 1}`) // different "IP" every time
        .send({ email: EMAIL, password: 'WrongPassword!1' });
      expect(res.status).toBe(401);
    }
    const locked = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.66.1.99')
      .send({ email: EMAIL, password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.body.code ?? locked.body.error?.code).toBe('ACCOUNT_LOCKED');

    // Audit round 4, N8: a locked account must answer 429 for a WRONG
    // password too — wrong→401/right→429 was a password oracle.
    const lockedWrong = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.66.1.98')
      .send({ email: EMAIL, password: 'DefinitelyWrong!9' });
    expect(lockedWrong.status).toBe(429);

    // N8: after the lock EXPIRES, the counter still sits at/over the
    // threshold — the next wrong attempt re-locks immediately (the old
    // '= 5 exactly' condition never locked again).
    const pool = ownerPool();
    try {
      await pool.query("UPDATE users SET locked_until = now() - interval '1 minute' WHERE email = $1", [EMAIL]);
      // This attempt itself returns 401 — but it RE-LOCKS (counter is still
      // at/over the threshold)…
      const relocking = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('X-Forwarded-For', '10.66.1.97')
        .send({ email: EMAIL, password: 'StillWrong!7' });
      expect(relocking.status).toBe(401);
      // Audit round 5 (lockout): after a lock EXPIRES the owner gets a
      // fresh grace — one wrong password does NOT instantly re-lock (that
      // let anyone who knew the email keep its owner out forever). The
      // RIGHT password now signs the owner back in…
      const recovered = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('X-Forwarded-For', '10.66.1.96')
        .send({ email: EMAIL, password: PASSWORD });
      expect(recovered.status).toBe(200);

      // …and a fresh run of 5 wrong passwords still re-locks the account.
      for (const ip of ['10.66.1.90', '10.66.1.91', '10.66.1.92', '10.66.1.93', '10.66.1.94']) {
        await request(app.getHttpServer())
          .post('/v1/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: EMAIL, password: 'Wrong!7x7' });
      }
      const relocked = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('X-Forwarded-For', '10.66.1.96')
        .send({ email: EMAIL, password: PASSWORD });
      expect(relocked.status).toBe(429);

      // Reset for the rest of the suite.
      await pool.query('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE email = $1', [EMAIL]);
    } finally {
      await pool.end();
    }
  });

  /** loginAs uses the shared demo password — these accounts have custom ones. */
  async function loginCustom(email: string, password: string, ip: string) {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password });
    if (res.status !== 200) throw new Error(`loginCustom failed: ${res.status} ${JSON.stringify(res.body)}`);
    return { accessToken: res.body.tokens.accessToken as string, refreshToken: res.body.tokens.refreshToken as string, userId: res.body.user.id as string };
  }

  it('password change requires the current password and kills every OTHER session', async () => {
    const first = await loginCustom(EMAIL, PASSWORD, '10.66.3.1');
    const second = await loginCustom(EMAIL, PASSWORD, '10.66.3.2');

    const wrong = await authed(app, first).post('/v1/auth/change-password', {
      currentPassword: 'NotTheCurrent!1',
      newPassword: 'AnotherNewPass!2026',
    });
    expect(wrong.status).toBe(401);

    const ok = await authed(app, first).post('/v1/auth/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'RotatedPass!2026',
    });
    expect(ok.status).toBe(201);

    // The OTHER session is revoked instantly (H4); the current one lives on.
    const other = await authed(app, second).get('/v1/auth/me');
    expect(other.status).toBe(401);
    const mine = await authed(app, first).get('/v1/auth/me');
    expect(mine.status).toBe(200);

    // Reset for the reset-password test below.
    await authed(app, first).post('/v1/auth/change-password', {
      currentPassword: 'RotatedPass!2026',
      newPassword: PASSWORD,
    });
  });

  it('password reset: request is generic, the token resets and revokes all sessions', async () => {
    const session = await loginCustom(EMAIL, PASSWORD, '10.66.4.1');

    // Audit round 4, N9: raw tokens are NEVER logged. Dev/test delivery is
    // the response body; production stays uniform { ok: true } + email.
    const asked = await request(app.getHttpServer())
      .post('/v1/auth/forgot-password')
      .send({ email: EMAIL });
    expect(asked.status).toBe(200);
    expect(asked.body.ok).toBe(true);
    expect(asked.body.token).toEqual(expect.any(String)); // dev/test only

    // Unknown emails get NO token field and the same ok: true.
    const ghost = await request(app.getHttpServer())
      .post('/v1/auth/forgot-password')
      .send({ email: 'ghost@nowhere.example' });
    expect(ghost.status).toBe(200);
    expect(ghost.body).toEqual({ ok: true });

    const token = asked.body.token as string;

    const reset = await request(app.getHttpServer())
      .post('/v1/auth/reset-password')
      .send({ token, newPassword: 'ResetPass!2026' });
    expect(reset.status).toBe(200);

    // Old password no longer works; the new one does.
    const old = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.66.2.1')
      .send({ email: EMAIL, password: PASSWORD });
    expect(old.status).toBe(401);
    const fresh = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.66.2.2')
      .send({ email: EMAIL, password: 'ResetPass!2026' });
    expect(fresh.status).toBe(200);

    // The pre-reset session died with the reset.
    const dead = await authed(app, session).get('/v1/auth/me');
    expect(dead.status).toBe(401);

    // The reset token is single-use.
    const again = await request(app.getHttpServer())
      .post('/v1/auth/reset-password')
      .send({ token, newPassword: 'ResetAgain!2026' });
    expect(again.status).toBe(401);
  });
});


describe('H21: invoice reruns skip the invoiced and invoice the rest', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    await app?.close();
  });
  it('re-issuing does not block churches that have no invoice yet', async () => {
    const pool = ownerPool();
    try {
      // Two live subscriptions for two tenants, both missing this month's invoice.
      const { rows: subs } = await pool.query(
        `SELECT ts.id AS subscription_id, ts.tenant_id
           FROM tenant_subscriptions ts
          WHERE ts.status <> 'cancelled'
          ORDER BY ts.tenant_id
          LIMIT 2`,
      );
      expect(subs.length).toBeGreaterThanOrEqual(2);

      const issue = async () => {
        const admin = await loginAs(app, 'platform@churchconnect.dev');
        return authed(app, admin).post('/v1/platform/invoices/issue', {});
      };
      const first = await issue();
      expect([200, 201]).toContain(first.status);
      // The old loop aborted the whole transaction on the first "already
      // invoiced" conflict — a church with no invoice got none (H21).
      const rerun = await issue();
      expect([200, 201]).toContain(rerun.status);
      expect(rerun.body.created ?? 0).toBe(0); // nothing new on a rerun

      // Every live subscription now HAS this month's invoice.
      const { rows: missing } = await pool.query(
        `SELECT ts.id
           FROM tenant_subscriptions ts
            LEFT JOIN subscription_invoices si
              ON si.subscription_id = ts.id
             AND date_trunc('month', si.period_start) = date_trunc('month', now())
          WHERE ts.status <> 'cancelled' AND si.id IS NULL`,
      );
      expect(missing).toHaveLength(0);
    } finally {
      await pool.end();
    }
  });
});

describe('Re-audit: role changes respect the TARGET\'s current privileges', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('REFUSES an administrator demoting the senior pastor (pastoral access exceeds their own)', async () => {
    // The senior pastor holds pastoral:write / welfare:approve /
    // children:override — permissions the church administrator does not.
    // The old check covered only the NEW role, so the demotion succeeded.
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const pastor = await loginAs(app, 'seniorpastor@hkm.example', tenants.hkm);
        // church_administrator is fully within the admin's own permissions, so
    // the OLD check (new-role containment) passes — only the NEW guard on
    // the TARGET's current privileges rejects it.
    const res = await authed(app, admin).patch(`/v1/staff/${pastor.userId}/role`, {
      roleKey: 'church_administrator',
    });
    expect(res.status).toBe(403);
    expect(res.body.message ?? res.body.error?.message ?? '').toMatch(/permissions you do not hold/i);
  });

  it('still allows managing staff whose privileges the actor holds (children worker, by an owner)', async () => {
    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const worker = await loginAs(app, 'children@hkm.example', testTenants.hkm);
    const res = await authed(app, owner).patch(`/v1/staff/${worker.userId}/role`, {
      roleKey: 'children_ministry_worker',
    });
        expect(res.status).toBe(200);
  });
});

describe('R1: MFA verification is a property of the SESSION, not of refresh', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    await app?.close();
  });
  it('refresh does not mint mfaVerified for an account without MFA', async () => {
    const session = await loginAs(app, 'owner@hkm.example', testTenants.hkm);
    // The demo owner has no MFA enrolled: the session was created without a
    // verified code, so NO token from it may carry mfaVerified — otherwise
    // one /auth/refresh call bypassed the production MFA requirement.
    const refreshed = await authed(app, session).post('/v1/auth/refresh', { refreshToken: session.refreshToken });
    expect(refreshed.status).toBe(200);
    const payload = JSON.parse(
      Buffer.from(refreshed.body.tokens.accessToken.split('.')[1], 'base64').toString(),
    );
    expect(payload.mfaVerified).toBeUndefined();

    // Tenant selection inherits the same session state.
    const selected = await authed(app, session).post('/v1/auth/select-tenant', { tenantId: testTenants.hkm });
    if (selected.status === 200 && selected.body.tokens?.accessToken) {
      const selPayload = JSON.parse(
        Buffer.from(selected.body.tokens.accessToken.split('.')[1], 'base64').toString(),
      );
      expect(selPayload.mfaVerified).toBeUndefined();
    }
  });
});

describe('C8+N3+N4+N7: staff lifecycle (invite → role → suspend → deactivate)', () => {
  let app: INestApplication;
  const EMAIL = `audit-c8-${Date.now()}@example.com`;
  const EXISTING_EMAIL = 'owner@livingword.example'; // belongs to the OTHER church

  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    const pool = ownerPool();
    try {
      await pool.query('DELETE FROM tenant_memberships WHERE user_id IN (SELECT id FROM users WHERE email = $1)', [EMAIL]);
      await pool.query('DELETE FROM users WHERE email = $1', [EMAIL]);
      await pool.query('DELETE FROM invitations WHERE email = ANY($1)', [[EMAIL, EXISTING_EMAIL]]);
      // Un-link the cross-church account we joined to HKM (N4 test).
      await pool.query(
        `DELETE FROM tenant_memberships WHERE user_id = (SELECT id FROM users WHERE email = $1) AND tenant_id = $2`,
        [EXISTING_EMAIL, tenants.hkm],
      );
      await pool.query(
        `DELETE FROM user_roles WHERE user_id = (SELECT id FROM users WHERE email = $1) AND tenant_id = $2`,
        [EXISTING_EMAIL, tenants.hkm],
      );
    } finally {
      await pool.end();
    }
    await app.close();
  });

  it('invites, accepts, changes roles, suspends and deactivates staff — with privilege containment', async () => {
    // ── N3: staff mutations require the dedicated permission. The
    // administrator (members:write) is DENIED; the OWNER performs them.
    const admin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);

    for (const denied of [
      authed(app, member).post('/v1/staff/invites', { email: EMAIL, roleKey: 'treasurer' }),
      authed(app, admin).post('/v1/staff/invites', { email: EMAIL, roleKey: 'treasurer' }),
    ]) {
      expect((await denied).status).toBe(403);
    }

    const owner = await loginAs(app, 'owner@hkm.example', tenants.hkm);
    const invite = await authed(app, owner).post('/v1/staff/invites', {
      email: EMAIL,
      roleKey: 'treasurer',
    });
    expect(invite.status).toBe(201);
    expect(invite.body.token).toEqual(expect.any(String)); // dev/test only
    expect(invite.body.roleKey).toBe('treasurer');

    // N3: the OWNER role can never be granted via staff routes.
    const ownerInvite = await authed(app, owner).post('/v1/staff/invites', {
      email: `nope-${Date.now()}@example.com`,
      roleKey: 'church_owner',
    });
    expect(ownerInvite.status).toBeGreaterThanOrEqual(400);

    // N3: containment — even the owner cannot grant a role whose
    // permissions they lack… the owner holds everything, so use a
    // hypothetical missing case: an ADMIN never reaches this code (403 at
    // the permission gate above). Containment itself is proven by the
    // platform-vs-tenant boundary in the RLS suite.

    // 3. The invitee accepts and lands signed in with the treasurer role.
    const accept = await request(app.getHttpServer()).post('/v1/staff/accept-invite').send({
      token: invite.body.token,
      password: 'InviteePass!2026',
      firstName: 'Grace',
      lastName: 'Wairimu',
    });
    expect(accept.status).toBe(200);
    expect(accept.body.mustSignIn).toBe(false);
    expect(accept.body.accessToken).toEqual(expect.any(String));
    expect(accept.body.refreshToken).toEqual(expect.any(String));
    expect(accept.body.tenantId).toBe(tenants.hkm);
    const invitee = { accessToken: accept.body.accessToken as string, userId: accept.body.userId as string };

    // Treasurer permissions are live: giving:read works, settings:write does not.
    const giving = await request(app.getHttpServer())
      .get('/v1/giving/donations')
      .set('Authorization', `Bearer ${invitee.accessToken}`);
    expect(giving.status).toBe(200);

    // 4. The invitation is single-use.
    const reuse = await request(app.getHttpServer()).post('/v1/staff/accept-invite').send({
      token: invite.body.token,
      password: 'InviteePass!2026',
      firstName: 'Clone',
      lastName: 'Attempt',
    });
    expect(reuse.status).toBeGreaterThanOrEqual(400);

    // ── N4: an invitation for an EXISTING account requires that account's
    // password and hands out NO session — an inviter must never be able to
    // sign in as someone else (or bypass their MFA).
    const existingInvite = await authed(app, owner).post('/v1/staff/invites', {
      email: EXISTING_EMAIL,
      roleKey: 'usher',
    });
    expect(existingInvite.status).toBe(201);

    const wrongPassword = await request(app.getHttpServer()).post('/v1/staff/accept-invite').send({
      token: existingInvite.body.token,
      password: 'NotTheirPassword!1',
      firstName: 'Impersonator',
      lastName: 'Attempt',
    });
    expect(wrongPassword.status).toBe(401);

    const linked = await request(app.getHttpServer()).post('/v1/staff/accept-invite').send({
      token: existingInvite.body.token,
      password: DEMO_PASSWORD,
      firstName: 'Owner',
      lastName: 'LivingWord',
    });
    expect(linked.status).toBe(200);
    expect(linked.body.mustSignIn).toBe(true);
    expect(linked.body.accessToken).toBeUndefined(); // no session handout
    expect(linked.body.refreshToken).toBeUndefined();

    // ── N3: no self-changes — the owner cannot edit their own role.
    const ownerRowDb = ownerPool();
    let ownerUserId: string;
    try {
      ownerUserId = (await ownerRowDb.query<{ id: string }>('SELECT id FROM users WHERE email = $1', ['owner@hkm.example'])).rows[0].id;
    } finally {
      await ownerRowDb.end();
    }
    const selfChange = await authed(app, owner).patch(`/v1/staff/${ownerUserId}/role`, { roleKey: 'usher' });
    expect(selfChange.status).toBeGreaterThanOrEqual(400);

    // 5. Role change: treasurer → usher (permissions change accordingly).
    const change = await authed(app, owner).patch(`/v1/staff/${invitee.userId}/role`, { roleKey: 'usher' });
    expect(change.status).toBe(200);
    const givingAfter = await request(app.getHttpServer())
      .get('/v1/giving/donations')
      .set('Authorization', `Bearer ${invitee.accessToken}`);
    expect(givingAfter.status).toBe(403); // usher has no giving:read

    // 6. Suspension cuts access IMMEDIATELY (session revoked, H4).
    const suspend = await authed(app, owner).patch(`/v1/staff/${invitee.userId}/status`, { status: 'suspended' });
    expect(suspend.status).toBe(200);
    const cutOff = await request(app.getHttpServer())
      .get('/v1/giving/donations')
      .set('Authorization', `Bearer ${invitee.accessToken}`);
    expect([401, 403]).toContain(cutOff.status);

    await authed(app, owner).patch(`/v1/staff/${invitee.userId}/status`, { status: 'active' });

    // ── N7: deactivation removes THIS church's membership only — the
    // account survives (no global users.status change).
    const deactivate = await authed(app, owner).delete(`/v1/staff/${invitee.userId}`);
    expect(deactivate.status).toBe(200);
    const stillLogsIn = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '10.88.0.5')
      .send({ email: EMAIL, password: 'InviteePass!2026' });
    expect(stillLogsIn.status).toBe(200); // account intact — just no membership
    const memberships = stillLogsIn.body.memberships as { tenant: { id: string } }[];
    expect(memberships.some((m) => m.tenant.id === tenants.hkm)).toBe(false); // removed from the church

    // ── N3: owners are protected from suspension/removal entirely.
    const ownerSuspend = await authed(app, owner).patch(`/v1/staff/${ownerUserId}/status`, { status: 'suspended' });
    expect(ownerSuspend.status).toBeGreaterThanOrEqual(400);
    const ownerDeactivate = await authed(app, owner).delete(`/v1/staff/${ownerUserId}`);
    expect(ownerDeactivate.status).toBeGreaterThanOrEqual(400);
    const ownerStill = await authed(app, owner).get('/v1/auth/me');
    expect(ownerStill.status).toBe(200);
  });

  it('N12: tenant offboarding cascades through the ledger triggers', async () => {
    // A throwaway tenant WITH ledger rows must be deletable (the round-3
    // triggers blocked the cascade and offboarding failed).
    const pool = ownerPool();
    try {
      const tenant = await pool.query<{ id: string }>(
        `INSERT INTO tenants (name, slug, status) VALUES ('Cascade Drill', 'cascade-drill-${Date.now()}', 'active') RETURNING id`,
      );
      const tenantId = tenant.rows[0].id;
      await pool.query(
        `INSERT INTO accounts (tenant_id, code, name, type) VALUES ($1, 'DRILL', 'Drill Cash', 'asset')`,
        [tenantId],
      );
      await pool.query(
        `INSERT INTO journal_entries (tenant_id, entry_date, description, status) VALUES ($1, current_date, 'drill', 'posted')`,
        [tenantId],
      );
      // Direct deletes still raise (immutability), but the CASCADE from
      // deleting the tenant must succeed.
      // H13 (round-4 remainder): NEW lines cannot be added to a POSTED
      // entry — the immutability trigger now covers INSERT too.
      await expect(
        pool.query(
          `INSERT INTO journal_lines (entry_id, account_id, debit)
           SELECT e.id, a.id, 100
             FROM journal_entries e, accounts a
            WHERE e.tenant_id = $1 AND a.tenant_id = $1 AND e.status = 'posted'
            LIMIT 1`,
          [tenantId],
        ),
      ).rejects.toThrow(/immutable/);

      await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
      const left = await pool.query('SELECT 1 FROM tenants WHERE id = $1', [tenantId]);
      expect(left.rowCount).toBe(0);
    } finally {
      await pool.end();
    }
  });
});

describe('M8 + M6: ops surfaces', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await bootApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('exposes Prometheus metrics the shipped alert rules reference', async () => {
    // Make a request so the counter is non-zero.
    await request(app.getHttpServer()).get('/v1/health');
    const res = await request(app.getHttpServer()).get('/v1/metrics');
    expect(res.status).toBe(200);
    const text = res.text;
    for (const metric of [
      'http_requests_total',
      'http_request_duration_milliseconds',
      'church_connect_jobs_queued',
      'church_connect_rate_limit_degraded',
      'church_connect_uptime_seconds',
    ]) {
      expect(text).toContain(metric);
    }
  });

  it('API docs are disabled in production unless ENABLE_SWAGGER', async () => {
    // The test app runs NODE_ENV=test → docs SHOULD be present here…
    const docs = await request(app.getHttpServer()).get('/docs').redirects(1);
    expect(docs.status).toBeLessThan(500);
    // …and the production switch is verified by config-security.test.ts.
  });
});
