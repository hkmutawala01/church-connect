-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0009 — distributed rate-limit counters.
--
-- The API rate limiter for public endpoints (login, registration, public
-- intake forms, payment callbacks) needs counters SHARED across API
-- replicas. The platform's shared store is PostgreSQL: a tiny fixed-window
-- counter table with an atomic UPSERT. This table is infrastructure, not
-- tenant data: RLS is deliberately NOT enabled and it holds no personal
-- data — only hashed bucket keys (route + client IP) and hit counts.
--
-- (A Redis-backed store can be swapped in behind the same interface — see
-- apps/api/src/common/rate-limit.service.ts — if operators prefer.)
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS rate_limit_counters (
  bucket_key   text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  hits         integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS rate_limit_counters_window_idx
  ON rate_limit_counters (window_start);

-- The application role may count, but never read other metadata or delete
-- history (cleanup runs as the migration/owner role only).
GRANT SELECT, INSERT, UPDATE ON TABLE rate_limit_counters TO church_app;
REVOKE DELETE ON TABLE rate_limit_counters FROM church_app;
