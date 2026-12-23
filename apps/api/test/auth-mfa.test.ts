/**
 * TOTP MFA (R2c): enrollment → activation → challenge login → backup codes
 * → brute-force lockout → disable. Verified end-to-end against the real app:
 * real rate limits, real encrypted secret storage, real DB state.
 */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { currentTotpCode } from '@church-connect/auth';
import { Pool } from 'pg';
import { bootApp, DEMO_PASSWORD, loginAs, testTenants } from './harness';

const MEMBER_EMAIL = 'member@hkm.example';

/** Unique IP per raw request so the login limiter (10/10min/IP) never trips. */
let rawIpCounter = 200;
function nextIp(): string {
  rawIpCounter += 1;
  return `10.20.${Math.floor(rawIpCounter / 250)}.${(rawIpCounter % 250) + 1}`;
}

async function rawLogin(app: INestApplication, email: string) {
  return request(app.getHttpServer())
    .post('/v1/auth/login')
    .set('X-Forwarded-For', nextIp())
    .send({ email, password: DEMO_PASSWORD });
}

describe('MFA (TOTP) lifecycle', () => {
  let app: INestApplication;
  let db: Pool;
  let activatedBackupCodes: string[] = [];

  beforeAll(async () => {
    app = await bootApp();
    db = new Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 2 });
  });

  afterAll(async () => {
    // Leave the demo account clean for other suites in this run.
    await db.query(`UPDATE users SET mfa_secret = NULL, mfa_enabled_at = NULL WHERE email = $1`, [MEMBER_EMAIL]);
    await db.query(`DELETE FROM mfa_backup_codes WHERE user_id = (SELECT id FROM users WHERE email = $1)`, [MEMBER_EMAIL]);
    await db.end();
    await app.close();
  });

  it('rejects MFA endpoints without authentication', async () => {
    const res = await request(app.getHttpServer()).get('/v1/auth/mfa/status');
    expect(res.status).toBe(401);
    const enroll = await request(app.getHttpServer()).post('/v1/auth/mfa/enroll');
    expect(enroll.status).toBe(401);
  });

  it('enrolls, activates with a valid code, and returns 10 one-time backup codes', async () => {
    const session = await loginAs(app, MEMBER_EMAIL);

    const status0 = await request(app.getHttpServer())
      .get('/v1/auth/mfa/status')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(status0.status).toBe(200);
    expect(status0.body).toMatchObject({ enabled: false, pending: false, backupCodesRemaining: 0 });

    const enroll = await request(app.getHttpServer())
      .post('/v1/auth/mfa/enroll')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(enroll.status).toBe(201);
    expect(enroll.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(enroll.body.provisioningUri).toContain('otpauth://totp/');

    const statusPending = await request(app.getHttpServer())
      .get('/v1/auth/mfa/status')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(statusPending.body).toMatchObject({ enabled: false, pending: true });

    // A wrong code must NOT activate.
    const bad = await request(app.getHttpServer())
      .post('/v1/auth/mfa/activate')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code: '000000' });
    expect(bad.status).toBe(401);

    const activate = await request(app.getHttpServer())
      .post('/v1/auth/mfa/activate')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code: currentTotpCode(enroll.body.secret) });
    expect(activate.status).toBe(201);
    expect(activate.body.backupCodes).toHaveLength(10);
    for (const code of activate.body.backupCodes as string[]) {
      expect(code).toMatch(/^[2-9A-HJ-KM-NP-Z]{4}-[2-9A-HJ-KM-NP-Z]{4}$/);
    }
    activatedBackupCodes = activate.body.backupCodes as string[];

    const status1 = await request(app.getHttpServer())
      .get('/v1/auth/mfa/status')
      .set('Authorization', `Bearer ${session.accessToken}`);
    expect(status1.body).toMatchObject({ enabled: true, pending: false, backupCodesRemaining: 10 });

    // The secret is stored ENCRYPTED, never in plaintext.
    const stored = await db.query<{ mfa_secret: string | null }>(
      'SELECT mfa_secret FROM users WHERE email = $1',
      [MEMBER_EMAIL],
    );
    expect(stored.rows[0].mfa_secret).not.toBeNull();
    expect(stored.rows[0].mfa_secret).not.toContain(enroll.body.secret);
    expect(stored.rows[0].mfa_secret!.startsWith('base64:')).not.toBe(true); // iv|tag|cipher payload
  });

  it('challenges on login: password alone returns mfaRequired and NO session or cookies', async () => {
    // Mark on the DB clock so sessions created by earlier loginAs calls
    // (this suite's enroll step) are excluded from the assertion below.
    const t0 = (await db.query<{ now: Date }>('SELECT now() AS now')).rows[0].now;

    const res = await rawLogin(app, MEMBER_EMAIL);
    expect(res.status).toBe(200);
    expect(res.body.mfaRequired).toBe(true);
    expect(res.body.mfaToken).toEqual(expect.any(String));
    expect(res.body.tokens).toBeUndefined();
    // Any stale session cookies are actively CLEARED (epoch expiry), never set.
    const cookies = (res.headers['set-cookie'] ?? []) as string[];
    for (const cookie of cookies) {
      expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    }

    // No session row was created for the challenge.
    const sessions = await db.query(
      `SELECT count(*)::int AS n FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE u.email = $1 AND s.created_at >= $2 AND s.revoked_at IS NULL`,
      [MEMBER_EMAIL, t0],
    );
    expect(sessions.rows[0].n).toBe(0);
  });

  it('completes login with the TOTP code and can still select a tenant', async () => {
    const challenge = await rawLogin(app, MEMBER_EMAIL);
    // The secret is owner-visible only as ciphertext; decrypt via the app's
    // own library to derive the code a real authenticator would show.
    const secret = await db.query<{ mfa_secret: string }>(
      'SELECT mfa_secret FROM users WHERE email = $1',
      [MEMBER_EMAIL],
    );
    const { decryptContent } = await import('@church-connect/auth');
    const plaintext = decryptContent(secret.rows[0].mfa_secret, process.env.ENCRYPTION_KEY!);

    const bad = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge.body.mfaToken, code: '000000'});
    expect(bad.status).toBe(401);

    // Audit round 3, M2: the activation code's timestep was already
    // consumed — codes are single-use per step, so drive the login with the
    // NEXT step's code (still within the accepted ±1 window).
    const nextStepCode = currentTotpCode(plaintext, new Date(Date.now() + 30_500));
    const ok = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge.body.mfaToken, code: nextStepCode });
    expect(ok.status).toBe(200);
    expect(ok.body.tokens.accessToken).toEqual(expect.any(String));
    expect(ok.body.user.email).toBe(MEMBER_EMAIL);

    // M2 replay: the SAME code, even seconds later in the same window, is
    // rejected — the step was consumed by the login above.
    const replayChallenge = await rawLogin(app, MEMBER_EMAIL);
    const replay = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: replayChallenge.body.mfaToken, code: nextStepCode });
    expect(replay.status).toBe(401);
    expect(replay.body.message).toMatch(/already used/i);

    const selected = await request(app.getHttpServer())
      .post('/v1/auth/select-tenant')
      .set('Authorization', `Bearer ${ok.body.tokens.accessToken}`)
      .set('X-Forwarded-For', nextIp())
      .send({ tenantId: testTenants().hkm });
    expect(selected.status).toBe(200);
    expect(selected.body.session.permissions.length).toBeGreaterThan(0);
  });

  it('accepts a backup code exactly once (atomic single use)', async () => {
    // Fresh per-user bucket: the replay assertions above consumed attempts.
    await db.query(`DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'auth:mfa-user:%'`);
    const challenge = await rawLogin(app, MEMBER_EMAIL);
    const res = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge.body.mfaToken, code: activatedBackupCodes[0] });
    expect(res.status).toBe(200);
    expect(res.body.tokens.accessToken).toEqual(expect.any(String));

    // Replay: the SAME code must fail — consumed atomically on first use.
    const challenge2 = await rawLogin(app, MEMBER_EMAIL);
    const replay = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge2.body.mfaToken, code: activatedBackupCodes[0] });
    expect(replay.status).toBe(401);

    // Formatting variants (lowercase, no dash) resolve to the same stored hash.
    const challenge3 = await rawLogin(app, MEMBER_EMAIL);
    const variant = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge3.body.mfaToken, code: activatedBackupCodes[1].toLowerCase().replace('-', '') });
    expect(variant.status).toBe(200);
  });

  it('locks out after 5 wrong codes per user (brute-force protection)', async () => {
    // Clean per-user bucket: earlier assertions already consumed attempts.
    await db.query(`DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'auth:mfa-user:%'`);

    // Exhaust the 5/5min per-user bucket with fresh challenge tokens.
    for (let i = 0; i < 5; i++) {
      const challenge = await rawLogin(app, MEMBER_EMAIL);
      const res = await request(app.getHttpServer())
        .post('/v1/auth/mfa/verify')
        .set('X-Forwarded-For', nextIp())
        .send({ mfaToken: challenge.body.mfaToken, code: '000000' });
      expect(res.status).toBe(401);
    }
    const challenge = await rawLogin(app, MEMBER_EMAIL);
    const locked = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge.body.mfaToken, code: '000000' });
    expect(locked.status).toBe(429);
    // bootApp does not register the production error filter, so the envelope
    // shape differs between test and prod — accept either.
    expect(locked.body.code ?? locked.body.error?.code).toBe('RATE_LIMITED');
  });

  it('disables MFA only with password AND a current code, then login is direct again', async () => {
    // Fresh per-user bucket (exhausted by the brute-force test above) so this
    // test can sign in through the MFA flow one more time.
    await db.query(`DELETE FROM rate_limit_counters WHERE bucket_key LIKE 'auth:mfa-user:%'`);

    // loginAs cannot pass the MFA challenge — authenticate via backup code.
    const challenge = await rawLogin(app, MEMBER_EMAIL);
    const mfa = await request(app.getHttpServer())
      .post('/v1/auth/mfa/verify')
      .set('X-Forwarded-For', nextIp())
      .send({ mfaToken: challenge.body.mfaToken, code: activatedBackupCodes[4] });
    expect(mfa.status).toBe(200);
    const token = mfa.body.tokens.accessToken as string;

    const wrongPassword = await request(app.getHttpServer())
      .post('/v1/auth/mfa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: 'Wrong!1234', code: '000000' });
    expect(wrongPassword.status).toBe(401);

    const wrongCode = await request(app.getHttpServer())
      .post('/v1/auth/mfa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: DEMO_PASSWORD, code: '000000' });
    expect(wrongCode.status).toBe(401);

    const secretRow = await db.query<{ mfa_secret: string }>(
      'SELECT mfa_secret FROM users WHERE email = $1',
      [MEMBER_EMAIL],
    );
    const { decryptContent } = await import('@church-connect/auth');
    const plaintext = decryptContent(secretRow.rows[0].mfa_secret, process.env.ENCRYPTION_KEY!);

    const ok = await request(app.getHttpServer())
      .post('/v1/auth/mfa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: DEMO_PASSWORD, code: currentTotpCode(plaintext) });
    expect(ok.status).toBe(201);

    const direct = await rawLogin(app, MEMBER_EMAIL);
    expect(direct.status).toBe(200);
    expect(direct.body.mfaRequired).toBeUndefined();
    expect(direct.body.tokens.accessToken).toEqual(expect.any(String));

    const leftovers = await db.query(
      'SELECT count(*)::int AS n FROM mfa_backup_codes WHERE user_id = (SELECT id FROM users WHERE email = $1)',
      [MEMBER_EMAIL],
    );
    expect(leftovers.rows[0].n).toBe(0);
  });
});
