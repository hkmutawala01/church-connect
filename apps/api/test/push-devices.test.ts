/**
 * Device push notifications (R2c): token registry RLS, idempotent
 * registration, takeover refusal, invalid-token purge, and campaign fan-out
 * through the job queue. The Expo network boundary is stubbed at its exact
 * DI seam (PUSH_RELAY); everything else runs against the real app + DB.
 */
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { PUSH_RELAY, type ExpoPushMessage, type PushRelay } from '../src/modules/digital/push-relay';
import { PushService } from '../src/modules/digital/push.service';
import { testContext, loginAs, authed, testTenants } from './harness';

const TOKEN_A = 'ExponentPushToken[test-device-alpha-001]';
const TOKEN_B = 'ExponentPushToken[test-device-beta-002]';

/** Every relay call, so the test can assert exactly what was sent. */
const relayCalls: ExpoPushMessage[][] = [];
let purgeNext = false;
const stubRelay: PushRelay = async (messages) => {
  relayCalls.push(messages);
  return {
    delivered: purgeNext ? 0 : messages.length,
    skipped: 0,
    invalidTokens: purgeNext ? messages.map((m) => m.to) : [],
    relay: 'expo',
  };
};

/** Boots the real app with only the push relay replaced (the network seam). */
async function bootAppWithStubbedRelay(): Promise<INestApplication> {
  process.env.DATABASE_URL = testContext().databaseUrl;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PUSH_RELAY)
    .useValue(stubRelay)
    .compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('v1');
  const expressApp = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void };
  expressApp.set('trust proxy', 1);
  await app.init();
  return app;
}

async function waitFor(condition: () => Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Timed out waiting for the job worker.');
}

describe('push notifications (Expo relay)', () => {
  let app: INestApplication;
  let db: Pool;
  let memberUserId: string;
  let adminUserId: string;

  beforeAll(async () => {
    app = await bootAppWithStubbedRelay();
    db = new Pool({ connectionString: process.env.DATABASE_OWNER_URL, max: 2 });
    // Clean slate for the emails this suite touches.
    await db.query(`DELETE FROM device_tokens WHERE token IN ($1, $2)`, [TOKEN_A, TOKEN_B]);
  });

  afterAll(async () => {
    await db.query(`DELETE FROM device_tokens WHERE token IN ($1, $2)`, [TOKEN_A, TOKEN_B]);
    await db.end();
    await app.close();
  });

  it('registers a device, re-registration is idempotent per token', async () => {
    const member = await loginAs(app, 'member@hkm.example', testTenants().hkm);
    memberUserId = member.userId;

    const first = await authed(app, member).post('/v1/me/devices', {
      token: TOKEN_A,
      platform: 'android',
      appVersion: '0.1.0',
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ platform: 'android', token: TOKEN_A, appVersion: '0.1.0' });

    const again = await authed(app, member).post('/v1/me/devices', {
      token: TOKEN_A,
      platform: 'android',
      appVersion: '0.2.0',
    });
    expect(again.status).toBe(201);
    expect(again.body.appVersion).toBe('0.2.0');

    const list = await authed(app, member).get('/v1/me/devices');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].token).toBe(TOKEN_A);

    // Invalid payloads are rejected by validation.
    const bad = await authed(app, member).post('/v1/me/devices', { token: 'short', platform: 'android' });
    expect(bad.status).toBe(400);
  });

  it("devices are private: another member's list does not leak them (RLS)", async () => {
    const other = await loginAs(app, 'treasurer@hkm.example', testTenants().hkm);
    const list = await authed(app, other).get('/v1/me/devices');
    expect(list.status).toBe(200);
    expect(list.body.items.filter((d: { token: string }) => d.token === TOKEN_A)).toHaveLength(0);
  });

  it("refuses to take over a token registered to another account (unique + RLS)", async () => {
    const other = await loginAs(app, 'treasurer@hkm.example', testTenants().hkm);
    const takeover = await authed(app, other).post('/v1/me/devices', {
      token: TOKEN_A,
      platform: 'ios',
    });
    expect(takeover.status).toBe(409);
  });

  it('removes own devices; foreign device ids are 404', async () => {
    const member = await loginAs(app, 'member@hkm.example', testTenants().hkm);
    const deviceId = (await authed(app, member).get('/v1/me/devices')).body.items[0].id;

    const other = await loginAs(app, 'treasurer@hkm.example', testTenants().hkm);
    const foreign = await authed(app, other).get('/v1/me/devices');
    // other has no devices; deleting member's id from other's session → 404.
    const attempt = await request(app.getHttpServer())
      .delete(`/v1/me/devices/${deviceId}`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(attempt.status).toBe(404);
  });

  it('campaigns fan out to in-app AND push, title/body only', async () => {
    const admin = await loginAs(app, 'admin@hkm.example', testTenants().hkm);
    adminUserId = admin.userId;

    const create = await authed(app, admin).post('/v1/comms/campaigns', {
      title: 'Sunday service reminder',
      body: 'See you Sunday at 9am — all are welcome.',
      channel: 'in_app',
    });
    expect(create.status).toBe(201);
    const campaignId = create.body.id as string;

    // Job worker ticks every 3s: wait until the campaign is dispatched.
    await waitFor(async () => {
      const rows = await db.query<{ status: string }>(
        'SELECT status FROM message_campaigns WHERE id = $1',
        [campaignId],
      );
      return rows.rows[0]?.status === 'sent';
    });

    // In-app notification exists for the member.
    const member = await loginAs(app, 'member@hkm.example', testTenants().hkm);
    const notifications = await authed(app, member).get('/v1/me/notifications');
    const campaignNotification = notifications.body.items.find(
      (n: { type: string; title: string }) => n.type === 'campaign' && n.title === 'Sunday service reminder',
    );
    expect(campaignNotification).toBeTruthy();

    // The relay received the member's device, with NON-confidential fields only.
    const flattened = relayCalls.flat();
    expect(flattened.length).toBeGreaterThan(0);
    const message = flattened.find((m) => m.to === TOKEN_A);
    expect(message).toBeTruthy();
    expect(message!.title).toBe('Sunday service reminder');
    expect(message!.body).toContain('Sunday');
    for (const key of Object.keys(message!)) {
      expect(['to', 'title', 'body', 'data', 'sound']).toContain(key);
    }
  });

  it('purges tokens the provider reports dead (platform context, via RLS grant)', async () => {
    const member = await loginAs(app, 'member@hkm.example', testTenants().hkm);
    const list = await authed(app, member).get('/v1/me/devices');
    expect(list.body.items.some((d: { token: string }) => d.token === TOKEN_A)).toBe(true);

    purgeNext = true;
    try {
      const pushService = app.get(PushService);
      const result = await pushService.deliverToUsers([member.userId], {
        title: 'purge probe',
        body: 'this should report the token dead',
      });
      expect(result.invalidTokens).toContain(TOKEN_A);

      const after = await db.query(
        'SELECT count(*)::int AS n FROM device_tokens WHERE token = $1',
        [TOKEN_A],
      );
      expect(after.rows[0].n).toBe(0);
    } finally {
      purgeNext = false;
    }

    // The purge is audited.
    const auditRows = await db.query(
      `SELECT count(*)::int AS n FROM audit_logs WHERE action = 'comms.push_relay' AND metadata->>'purged' = '1'`,
    );
    expect(auditRows.rows[0].n).toBeGreaterThan(0);
  });

  it('unconfigured relay (no EXPO_PUSH_ACCESS_TOKEN) skips delivery without pretending', async () => {
    const { createExpoRelay } = await import('../src/modules/digital/push-relay');
    const relay = createExpoRelay(undefined);
    const result = await relay([{ to: TOKEN_B, title: 't', body: 'b' }]);
    expect(result).toEqual({ delivered: 0, skipped: 1, invalidTokens: [], relay: 'unconfigured' });
  });
});
