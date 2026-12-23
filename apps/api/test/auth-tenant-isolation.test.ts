/**
 * Authentication & multi-tenant isolation — API integration suite.
 *
 * Everything runs against the real NestJS app, the restricted `church_app`
 * database role and PostgreSQL row-level security. These are the
 * reproducible equivalents of the checks the platform promises in
 * docs/production/ACCEPTANCE.md.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Pool } from 'pg';
import { bootApp, loginAs, authed, testTenants } from './harness';

let app: INestApplication;
let tenants: { hkm: string; lwc: string };

beforeAll(async () => {
  app = await bootApp();
  tenants = testTenants();
});

afterAll(async () => {
  await app.close();
});

describe('authentication', () => {
  it('rejects a wrong password with a uniform 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: 'admin@hkm.example', password: 'WrongPassword1!' });
    expect(res.status).toBe(401);
    expect(res.body.message ?? res.body.error ?? '').not.toMatch(/exist/i); // never reveal existence
  });

  it('rejects an unknown email identically', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: 'nobody@nowhere.example', password: 'WrongPassword1!' });
    expect(res.status).toBe(401);
  });

  it('logs in and returns user, memberships and tokens', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: 'admin@hkm.example', password: 'Demo!1234' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('admin@hkm.example');
    expect(Array.isArray(res.body.memberships)).toBe(true);
    expect(res.body.tokens.accessToken).toBeTruthy();
    expect(res.body.tokens.refreshToken).toBeTruthy();
  });

  it('refuses /auth/me without a token', async () => {
    const res = await request(app.getHttpServer()).get('/v1/auth/me');
    expect(res.status).toBe(401);
  });

  it('rotates refresh tokens and revokes the reused one', async () => {
    const first = await loginAs(app, 'member@hkm.example');
    const second = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken });
    expect(second.status).toBe(200);
    expect(second.body.tokens.refreshToken).not.toBe(first.refreshToken);

    // Replaying the ORIGINAL refresh token must now fail (rotation).
    const replay = await request(app.getHttpServer())
      .post('/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken });
    expect(replay.status).toBe(401);
  });

  it('rate-limits repeated login failures per IP (429) or per ACCOUNT (429)', async () => {
    const ip = '10.99.99.99';
    let sawLimit = false;
    for (let i = 0; i < 11; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/v1/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: 'admin@hkm.example', password: 'WrongPassword1!' });
      if (res.status === 429) {
        sawLimit = true;
        break;
      }
      expect(res.status).toBe(401);
    }
    expect(sawLimit).toBe(true);
    // The per-ACCOUNT lockout (audit round 3, H6) may have engaged on the
    // shared demo admin — reset it so later suites can sign in.
    const pool = new Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 1 });
    try {
      await pool.query(
        "UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE email = 'admin@hkm.example'",
      );
    } finally {
      await pool.end();
    }
  });
});

describe('tenant selection and scoping', () => {
  it('refuses to mint a tenant token for a church the user does not belong to', async () => {
    const member = await loginAs(app, 'member@hkm.example');
    const res = await request(app.getHttpServer())
      .post('/v1/auth/select-tenant')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .send({ tenantId: tenants.lwc });
    expect([403, 404]).toContain(res.status);
  });

  it('scopes the member directory to the authenticated tenant only', async () => {
    const hkmAdmin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const lwcAdmin = await loginAs(app, 'admin@livingword.example', tenants.lwc);

    const hkm = await authed(app, hkmAdmin).get('/v1/members?page=1&pageSize=100');
    const lwc = await authed(app, lwcAdmin).get('/v1/members?page=1&pageSize=100');
    expect(hkm.status).toBe(200);
    expect(lwc.status).toBe(200);

    const hkmIds: string[] = hkm.body.items.map((m: { id: string }) => m.id);
    const lwcIds: string[] = lwc.body.items.map((m: { id: string }) => m.id);
    expect(hkmIds.length).toBeGreaterThan(0);
    expect(lwcIds.length).toBeGreaterThan(0);
    expect(hkmIds.filter((id) => lwcIds.includes(id))).toEqual([]);
  });

  it('hides another tenant member behind a 404 (cross-tenant ID access)', async () => {
    const hkmAdmin = await loginAs(app, 'admin@hkm.example', tenants.hkm);
    const lwcAdmin = await loginAs(app, 'admin@livingword.example', tenants.lwc);
    const lwcMembers = await authed(app, lwcAdmin).get('/v1/members?page=1&pageSize=1');
    const lwcMemberId = lwcMembers.body.items[0].id;

    const res = await authed(app, hkmAdmin).get(`/v1/members/${lwcMemberId}`);
    expect(res.status).toBe(404);
  });

  it('denies the member directory to users without members:read', async () => {
    const member = await loginAs(app, 'member@hkm.example', tenants.hkm);
    const res = await authed(app, member).get('/v1/members');
    expect(res.status).toBe(403);
  });

  it('denies tenant data to a platform operator token (no tenant claim)', async () => {
    const platform = await loginAs(app, 'platform@churchconnect.dev');
    const res = await authed(app, platform).get('/v1/members');
    expect(res.status).toBe(403);
  });
});
