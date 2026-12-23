/**
 * Rate-limit degradation policy (audit H1) — pure unit tests, no app boot.
 *
 * The shared PostgreSQL store failing must not silently weaken protection:
 *   - default (fail OPEN): per-instance memory keeps rough protection;
 *   - RATE_LIMIT_FAIL_MODE=closed: every request is REJECTED until the
 *     store recovers, and the degraded state is observable.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RateLimitService } from '../src/common/rate-limit.service';
import type { Pool } from 'pg';

function brokenPool(): Pool {
  return {
    query: () => Promise.reject(new Error('connection refused (store down)')),
  } as unknown as Pool;
}

describe('RateLimitService degradation policy', () => {
  const originalMode = process.env.RATE_LIMIT_FAIL_MODE;

  afterEach(() => {
    if (originalMode === undefined) delete process.env.RATE_LIMIT_FAIL_MODE;
    else process.env.RATE_LIMIT_FAIL_MODE = originalMode;
  });

  it('fails OPEN by default: memory fallback still allows under the limit', async () => {
    delete process.env.RATE_LIMIT_FAIL_MODE;
    const service = new RateLimitService(brokenPool());

    const first = await service.consume({ key: 'auth:login:1.2.3.4', limit: 10, windowMs: 60_000 });
    expect(first.allowed).toBe(true);
    expect(first.store).toBe('memory');
    expect(first.degraded).toBeUndefined();
    expect(service.isDegraded()).toBe(true);
  });

  it('fails OPEN with the memory limit still enforced after the fallback', async () => {
    delete process.env.RATE_LIMIT_FAIL_MODE;
    const service = new RateLimitService(brokenPool());

    for (let i = 0; i < 10; i += 1) {
      const res = await service.consume({ key: 'auth:login:5.6.7.8', limit: 10, windowMs: 60_000 });
      expect(res.allowed).toBe(true);
    }
    const eleventh = await service.consume({ key: 'auth:login:5.6.7.8', limit: 10, windowMs: 60_000 });
    expect(eleventh.allowed).toBe(false); // rough protection, not zero
  });

  it('fails CLOSED when RATE_LIMIT_FAIL_MODE=closed: requests are rejected', async () => {
    process.env.RATE_LIMIT_FAIL_MODE = 'closed';
    const service = new RateLimitService(brokenPool());

    const res = await service.consume({ key: 'auth:login:9.9.9.9', limit: 10, windowMs: 60_000 });
    expect(res.allowed).toBe(false);
    expect(res.degraded).toBe(true);
    expect(res.store).toBe('postgres');
    expect(res.retryAfterMs).toBeGreaterThan(0);
    expect(service.isDegraded()).toBe(true);
  });

  it('recovers: a healthy store decision clears the degraded flag', async () => {
    process.env.RATE_LIMIT_FAIL_MODE = 'closed';
    let healthy = false;
    const pool = {
      query: () => {
        if (!healthy) return Promise.reject(new Error('down'));
        return Promise.resolve({ rows: [{ hits: 1 }] });
      },
    } as unknown as Pool;
    const service = new RateLimitService(pool);

    const during = await service.consume({ key: 'k', limit: 5, windowMs: 1000 });
    expect(during.allowed).toBe(false);
    expect(during.degraded).toBe(true);

    healthy = true;
    const after = await service.consume({ key: 'k', limit: 5, windowMs: 1000 });
    expect(after.allowed).toBe(true);
    expect(after.degraded).toBeUndefined();
    expect(service.isDegraded()).toBe(false);
  });
});
