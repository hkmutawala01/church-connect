-- M13 (audit round 5): a child can have only ONE ACTIVE (not yet
-- checked-out) check-in per day — DB-enforced, so two desks (or a
-- double-tap) can never mint two pickup codes for the same child. Once the
-- child is checked out, another check-in the same day is allowed.
--
-- Implemented as a policy migration (idempotent, name-recorded) rather than
-- a drizzle schema index: drizzle-kit 0.31 crashes generating snapshots for
-- partial indexes (import_pg_core.sql is not a function).
CREATE UNIQUE INDEX IF NOT EXISTS child_checkins_active_uq
  ON child_checkins (tenant_id, child_id, checkin_date)
  WHERE checked_out_at IS NULL;
