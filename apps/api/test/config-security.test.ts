/**
 * Production configuration enforcement (audit round 2, H4) — pure unit
 * tests, no app boot.
 *
 * The runbook's production security checklist must be enforced by the
 * application itself, not by operator discipline:
 *   - live M-Pesa credentials + production ⇒ the Safaricom callback IP
 *     allowlist is REQUIRED (boot fails without it);
 *   - production ⇒ the rate limiter defaults to FAIL CLOSED during a
 *     shared-store outage (explicit RATE_LIMIT_FAIL_MODE overrides).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadAppConfig, isLiveMpesaConfigured } from '@church-connect/config';
import { RateLimitService } from '../src/common/rate-limit.service';
import type { Pool } from 'pg';

const VALID_BASE = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://u:p@h/db',
  JWT_SECRET: 'a-very-long-production-secret-32-chars!!',
  DEMO_MODE: 'false',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
} as Record<string, string>;

const LIVE_MPESA = {
  MPESA_CONSUMER_KEY: 'key',
  MPESA_CONSUMER_SECRET: 'secret',
  MPESA_SHORTCODE: '174379',
  MPESA_PASSKEY: 'bfb279f9aa9bdbcf158e97dd71a467cd9e54efbf',
  MPESA_CALLBACK_BASE_URL: 'https://api.church.example',
} as Record<string, string>;

function brokenPool(): Pool {
  return {
    query: () => Promise.reject(new Error('connection refused (store down)')),
  } as unknown as Pool;
}

describe('startup configuration enforcement', () => {
  it('refuses to boot in production with live M-Pesa credentials and NO callback IP allowlist', () => {
    expect(() => loadAppConfig({ ...VALID_BASE, ...LIVE_MPESA })).toThrow(/MPESA_CALLBACK_ALLOWED_IPS/);
  });

  it('boots in production with live M-Pesa credentials when the allowlist is configured', () => {
    const cfg = loadAppConfig({ ...VALID_BASE, ...LIVE_MPESA, MPESA_CALLBACK_ALLOWED_IPS: '196.201.214.0/24, 41.90.0.1' });
    expect(cfg.isProduction).toBe(true);
  });

  it('boots in production WITHOUT live M-Pesa credentials (simulated mode) and no allowlist', () => {
    const cfg = loadAppConfig({ ...VALID_BASE });
    expect(cfg.isProduction).toBe(true);
    expect(isLiveMpesaConfigured({ ...LIVE_MPESA })).toBe(true);
    expect(isLiveMpesaConfigured({ MPESA_CONSUMER_KEY: 'key' })).toBe(false);
  });

  it('a blank allowlist is treated as missing (whitespace is not a configuration)', () => {
    expect(() => loadAppConfig({ ...VALID_BASE, ...LIVE_MPESA, MPESA_CALLBACK_ALLOWED_IPS: '   ' })).toThrow(
      /MPESA_CALLBACK_ALLOWED_IPS/,
    );
  });
});

describe('rate limiter production default', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.RATE_LIMIT_FAIL_MODE;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('defaults to fail CLOSED in production when the store is down', async () => {
    process.env.NODE_ENV = 'production';
    const service = new RateLimitService(brokenPool());
    const res = await service.consume({ key: 'auth:login:1.1.1.1', limit: 10, windowMs: 60_000 });
    expect(res.allowed).toBe(false);
    expect(res.degraded).toBe(true);
  });

  it('stays fail OPEN outside production (development keeps the login up)', async () => {
    process.env.NODE_ENV = 'development';
    const service = new RateLimitService(brokenPool());
    const res = await service.consume({ key: 'auth:login:2.2.2.2', limit: 10, windowMs: 60_000 });
    expect(res.allowed).toBe(true);
    expect(res.store).toBe('memory');
  });

  it('an explicit RATE_LIMIT_FAIL_MODE=open overrides the production default', async () => {
    process.env.NODE_ENV = 'production';
    process.env.RATE_LIMIT_FAIL_MODE = 'open';
    const service = new RateLimitService(brokenPool());
    const res = await service.consume({ key: 'auth:login:3.3.3.3', limit: 10, windowMs: 60_000 });
    expect(res.allowed).toBe(true);
    expect(res.store).toBe('memory');
  });
});
