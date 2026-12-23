/**
 * Minimal in-memory sliding-window rate limiter for public (anonymous)
 * endpoints — visitor registration, prayer requests and similar intake forms.
 *
 * Scope: single API instance. For multi-instance deployments the counter
 * should be moved to the shared cache (see docs/operations); the interface
 * is intentionally tiny so the swap is a one-file change.
 */
const buckets = new Map<string, number[]>();
/** Prune stale buckets occasionally so the map cannot grow unbounded. */
let lastSweep = Date.now();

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
}

export function consumeRateLimit({ key, limit, windowMs }: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [k, hits] of buckets) {
      if (hits.length === 0 || hits[hits.length - 1] < now - windowMs) buckets.delete(k);
    }
    lastSweep = now;
  }
  const hits = (buckets.get(key) ?? []).filter((t) => t > now - windowMs);
  if (hits.length >= limit) {
    return { allowed: false, retryAfterMs: windowMs - (now - hits[0]) };
  }
  hits.push(now);
  buckets.set(key, hits);
  return { allowed: true, retryAfterMs: 0 };
}

/** Best-effort client IP from proxied requests (single hop assumption). */
export function clientIpOf(request: { ip?: string; ips?: string[] }): string {
  return request.ips?.[0] ?? request.ip ?? 'unknown';
}
