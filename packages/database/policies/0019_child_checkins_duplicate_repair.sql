-- Repair duplicate active check-ins before reasserting the invariant.
-- The newest check-in remains active; older duplicates remain as history.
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

CREATE UNIQUE INDEX IF NOT EXISTS child_checkins_active_uq
  ON child_checkins (tenant_id, child_id, checkin_date)
  WHERE checked_out_at IS NULL;
