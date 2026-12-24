/**
 * Rate limiting for public endpoints.
 *
 * Multi-replica safe: counters live in the shared PostgreSQL store by
 * default (every API replica sees the same window). A single-process
 * in-memory store is used only when explicitly selected via
 * RATE_LIMIT_STORE=memory (local development / unit tests) — with a loud
 * warning, because per-instance counters under-count when replicas > 1.
 *
 * Degradation policy (audit H1 + round 2 H4): when the PostgreSQL store
 * FAILS, the service fails OPEN (development/test default — per-instance
 * memory keeps rough protection and the church's login stays up) or CLOSED
 * (production default, or RATE_LIMIT_FAIL_MODE=explicit — every
 * rate-limited request is rejected with `allowed:false` + `degraded:true`
 * until the store recovers). Either way an outage is logged as an ERROR
 * (alert on it) and `isDegraded()` exposes the state for health checks.
 *
 * Fixed-window semantics: `hits` inside [windowStart, windowStart+window).
 * The one-request boundary burst between windows is acceptable for these
 * low-volume intake endpoints and keeps the counter arithmetic atomic in a
 * single UPSERT (no locking race across replicas).
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from './tokens';

export interface RateLimitOptions {
  /** Unique key, e.g. `${route}:${clientIp}`. */
  key: string;
  /** Max requests inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Retry after this many milliseconds (0 when allowed). */
  retryAfterMs: number;
  /** Which store served the decision. */
  store: 'postgres' | 'memory';
  /** True when the shared store was down and the policy decided the outcome. */
  degraded?: boolean;
}

interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

/** ── In-memory store (single instance ONLY) ─────────────────────────────── */
class InMemoryStore implements RateLimitStore {
  private readonly buckets = new Map<string, { windowStart: number; hits: number }>();

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = Math.floor(now / windowMs) * windowMs;
    const entry = this.buckets.get(key);
    if (!entry || entry.windowStart !== windowStart) {
      this.buckets.set(key, { windowStart, hits: 1 });
      if (this.buckets.size > 10_000) {
        for (const [k, v] of this.buckets) {
          if (v.windowStart !== windowStart) this.buckets.delete(k);
        }
      }
      return { allowed: true, retryAfterMs: 0, store: 'memory' };
    }
    entry.hits += 1;
    if (entry.hits > limit) {
      return { allowed: false, retryAfterMs: windowStart + windowMs - now, store: 'memory' };
    }
    return { allowed: true, retryAfterMs: 0, store: 'memory' };
  }
}

/** ── PostgreSQL store (shared across replicas) ──────────────────────────── */
class PostgresStore implements RateLimitStore {
  private sweepAt = 0;
  private readonly logger = new Logger('RateLimit');

  constructor(private readonly pool: Pool) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = Math.floor(now / windowMs) * windowMs;

    // Atomic fixed-window increment: a single statement, so two replicas
    // hitting the same bucket at the same time can never lose a count.
    const { rows } = await this.pool.query<{ hits: number }>(
      `INSERT INTO rate_limit_counters (bucket_key, window_start, hits)
       VALUES ($1, to_timestamp($2 / 1000.0), 1)
       ON CONFLICT (bucket_key) DO UPDATE SET
         hits = CASE WHEN rate_limit_counters.window_start = to_timestamp($2 / 1000.0)
                     THEN rate_limit_counters.hits + 1 ELSE 1 END,
         window_start = to_timestamp($2 / 1000.0)
       RETURNING hits`,
      [key, windowStart],
    );
    const hits = Number(rows[0]?.hits ?? 1);

    // Occasional sweep of long-expired windows (owner-free, cheap).
    if (now > this.sweepAt) {
      this.sweepAt = now + 10 * 60 * 1000;
      void this.pool
        .query('DELETE FROM rate_limit_counters WHERE window_start < now() - interval \'2 hours\'')
        // M8 (audit round 5): this DELETE previously failed SILENTLY (the
        // app role lacked the grant) — log loudly so a recurrence is seen.
        .then((r) => { if (r.rowCount && r.rowCount > 0) this.logger.debug(`rate-limit: cleaned ${r.rowCount} expired rows`); })
        .catch((e) => this.logger.error(`[rate-limit] clean-up failed: ${e.message}`))
        .catch(() => undefined);
    }

    if (hits > limit) {
      return { allowed: false, retryAfterMs: windowStart + windowMs - now, store: 'postgres' };
    }
    return { allowed: true, retryAfterMs: 0, store: 'postgres' };
  }
}

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger('RateLimit');
  private readonly store: RateLimitStore;
  private readonly degradedMemory = new InMemoryStore();
  private readonly failMode: 'open' | 'closed';
  private degraded = false;

  constructor(@Inject(PG_POOL) pool: Pool) {
    const preferred = process.env.RATE_LIMIT_STORE ?? 'postgres';
    if (preferred === 'memory') {
      this.store = new InMemoryStore();
      this.logger.warn('In-memory rate limiting selected (RATE_LIMIT_STORE=memory). Only safe with ONE API replica.');
    } else {
      this.store = new PostgresStore(pool);
    }
    // Audit round 2, H4: production defaults to fail CLOSED — during a
    // shared-store outage, protected endpoints (login, Safaricom callbacks)
    // reject requests instead of weakening. Development/test stays fail-open
    // so a flaky local database never blocks work. An explicit
    // RATE_LIMIT_FAIL_MODE overrides either default.
    const explicit = process.env.RATE_LIMIT_FAIL_MODE;
    this.failMode =
      explicit === 'closed' ? 'closed'
      : explicit === 'open' ? 'open'
      : process.env.NODE_ENV === 'production' ? 'closed'
      : 'open';
  }

  /** True while the shared store is failing (health-check / metrics hook). */
  isDegraded(): boolean {
    return this.degraded;
  }

  async consume({ key, limit, windowMs }: RateLimitOptions): Promise<RateLimitResult> {
    try {
      this.degraded = false;
      return await this.store.consume(key, limit, windowMs);
    } catch (err) {
      // The shared store is DOWN. Fail OPEN (default: memory fallback keeps
      // rough protection, the church's login stays up) or fail CLOSED
      // (RATE_LIMIT_FAIL_MODE=closed: reject until the store recovers).
      if (!this.degraded) {
        this.degraded = true;
        this.logger.error(
          `Rate-limit store failed — failing ${this.failMode.toUpperCase()} (RATE_LIMIT_FAIL_MODE=${this.failMode}): ${(err as Error).message}`,
        );
      }
      if (this.failMode === 'closed') {
        return { allowed: false, retryAfterMs: windowMs, store: 'postgres', degraded: true };
      }
      return this.degradedMemory.consume(key, limit, windowMs);
    }
  }
}

/**
 * Trust-aware client IP (audit round 3, H5): ALWAYS req.ip — Express resolves
 * it through the TRUSTED_PROXIES configuration only. X-Forwarded-For entries
 * left of the last trusted hop (attacker-controlled) are already discarded
 * by Express there; reading req.ips[0] instead would resurrect exactly that
 * spoofed leftmost entry. Without a configured proxy, req.ip is the socket
 * address and any client-supplied header is ignored.
 */
export function clientIpOf(request: { ip?: string }): string {
  return request.ip ?? 'unknown';
}
