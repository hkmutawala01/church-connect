-- Audit round 5, M8: both rate-limit clean-up queries (a periodic sweep in
-- the job worker and a lazy sweep in the rate-limit service) run as the
-- application role. Policy 0009 granted SELECT/INSERT/UPDATE only, so every
-- DELETE failed silently with a permission error and the table was never
-- cleaned. Grant DELETE explicitly — scoped to this one housekeeping table.
GRANT DELETE ON TABLE rate_limit_counters TO church_app;
