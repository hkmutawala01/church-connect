-- M13 (audit round 5): a child can have only ONE ACTIVE (not yet
-- checked-out) check-in per day — DB-enforced, so two desks (or a
-- double-tap) can never mint two pickup codes for the same child. Once the
-- child is checked out, another check-in the same day is allowed.
--
-- Close older duplicate active rows before adding the partial unique index.
-- Keep the newest check-in active; retain prior rows as audit history.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY tenant_id, child_id, checkin_date
           ORDER BY checked_in_at DESC, id DESC
         ) AS row_number
    FROM child_checkins
   WHERE checked_out_at IS NULL
)
UPDATE child_checkins c
   SET checked_out_at = c.checked_in_at,
       released_to = 'System closed duplicate check-in during migration',
       release_verification = 'migration_duplicate'
  FROM ranked r
 WHERE c.id = r.id AND r.row_number > 1;

-- Implemented as a policy migration (idempotent, name-recorded) rather than
-- a drizzle schema index: drizzle-kit 0.31 crashes generating snapshots for
-- partial indexes (import_pg_core.sql is not a function).
CREATE UNIQUE INDEX IF NOT EXISTS child_checkins_active_uq
  ON child_checkins (tenant_id, child_id, checkin_date)
  WHERE checked_out_at IS NULL;
