/**
 * Shared harness for the API integration suites: boots the REAL NestJS
 * application (same module graph as production) against the migrated +
 * seeded test database, and provides authenticated request helpers.
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Pool } from 'pg';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module';
import { DARAJA_CLIENT_OVERRIDE } from '../src/modules/finance/daraja.client';
import { MAIL_TRANSPORT_OVERRIDE, type MailTransport } from '../src/common/mail.service';
import type { DarajaClient } from '../src/modules/finance/daraja.client';

export const DEMO_PASSWORD = 'Demo!1234';

let ipCounter = 1;

/**
 * Boots the app the same way main.ts does for the parts that matter to the
 * tests (client-IP trust) — global prefix /v1 included.
 *
 * `trustProxy: 'loopback'` (default) trusts ONLY the loopback "proxy" the
 * supertest client connects through, mirroring a production deployment's
 * TRUSTED_PROXIES (X-Forwarded-For is honoured from exactly that hop).
 * `trustProxy: 'off'` matches an API with NO configured proxies — used by
 * the H5 tests to prove spoofed XFF cannot bypass rate limits there.
 *
 * `darajaClient` swaps in a stubbed live-mode client to drive the
 * LIVE-mode payment verification paths (forged callbacks, provider-denied
 * claims, outage fail-closed) without real Safaricom traffic.
 */
export async function bootApp(
  opts?: { darajaClient?: DarajaClient; trustProxy?: 'loopback' | 'off'; mailTransport?: MailTransport },
): Promise<INestApplication> {
  // Guard: the app MUST run against the dedicated API test database the
  // global setup created — never a development database.
  const ctx = testContext();
  process.env.DATABASE_URL = ctx.databaseUrl;

  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (opts?.darajaClient) {
    builder = builder.overrideProvider(DARAJA_CLIENT_OVERRIDE).useValue(opts.darajaClient);
  }
  if (opts?.mailTransport) {
    builder = builder.overrideProvider(MAIL_TRANSPORT_OVERRIDE).useValue(opts.mailTransport);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('v1');
  const expressApp = app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void };
  if (opts?.trustProxy === 'off') {
    expressApp.set('trust proxy', false);
  } else {
    expressApp.set('trust proxy', ['127.0.0.1', '::ffff:127.0.0.1']);
  }
  await app.init();
  return app;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  userId: string;
  tenantId?: string;
}

/** Login as a seeded demo account; optionally select a tenant context. */
export async function loginAs(
  app: INestApplication,
  email: string,
  tenantId?: string,
): Promise<Session> {
  // Unique client IP per login so the login rate limit (10/10min per IP)
  // never trips for unrelated assertions — the limiter itself has a
  // dedicated test with its own IP.
  const ip = `10.10.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
  ipCounter += 1;

  const login = await request(app.getHttpServer())
    .post('/v1/auth/login')
    .set('X-Forwarded-For', ip)
    .send({ email, password: DEMO_PASSWORD });

  if (login.status !== 200) {
    throw new Error(`loginAs(${email}) failed: ${login.status} ${JSON.stringify(login.body)}`);
  }
  const session: Session = {
    accessToken: login.body.tokens.accessToken,
    refreshToken: login.body.tokens.refreshToken,
    userId: login.body.user.id,
  };

  if (tenantId) {
    const selected = await request(app.getHttpServer())
      .post('/v1/auth/select-tenant')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('X-Forwarded-For', ip)
      .send({ tenantId });
    if (selected.status !== 200) {
      throw new Error(`select-tenant(${email}) failed: ${selected.status} ${JSON.stringify(selected.body)}`);
    }
    session.accessToken = selected.body.tokens.accessToken;
    session.tenantId = tenantId;
  }
  return session;
}

/** Convenience: request builder with bearer token. */
export function authed(app: INestApplication, session: Session) {
  return {
    get: (url: string) =>
      request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${session.accessToken}`),
    post: (url: string, body?: unknown) =>
      request(app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send((body ?? {}) as object),
    put: (url: string, body?: unknown) =>
      request(app.getHttpServer())
        .put(url)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send((body ?? {}) as object),
    patch: (url: string, body?: unknown) =>
      request(app.getHttpServer())
        .patch(url)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send((body ?? {}) as object),
    delete: (url: string) =>
      request(app.getHttpServer()).delete(url).set('Authorization', `Bearer ${session.accessToken}`),
  };
}

/** Owner-role pool for verifying what the DATABASE actually contains. */
export function ownerPool(): Pool {
  return new Pool({
    connectionString: process.env.DATABASE_OWNER_URL!,
    max: 2,
  });
}

export interface TestContext {
  hkm: string;
  lwc: string;
  databaseUrl: string;
}

/** Values provided by the global setup (see test/setup.ts). */
export function testContext(): TestContext {
  const ctx = inject<TestContext>('api-test-context');
  if (!ctx) throw new Error('Test context missing — global setup did not run.');
  return ctx;
}

/** Tenant ids for the two seeded churches. */
export function testTenants(): { hkm: string; lwc: string } {
  const ctx = testContext();
  return { hkm: ctx.hkm, lwc: ctx.lwc };
}
