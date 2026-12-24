-- Audit round 4, N12: the round-3 immutability triggers fired on
-- referential CASCADE deletes too, so platform offboarding of a church
-- (tenant row deleted -> journal tables cascade) failed permanently once
-- the church had ledger entries. The triggers stay in force for DIRECT
-- updates/deletes (any attempt to rewrite posted history raises), but a
-- delete arriving as a CASCADE (pg_trigger_depth() > 1 — the only path to
-- journal rows from a parent delete is tenant offboarding) is allowed.
-- journal_lines' parent cascade (entry deleted by tenant cascade, or by a
-- permitted own-row path) passes the same depth check.

CREATE OR REPLACE FUNCTION reject_journal_entry_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  -- N12: allow FK-cascade deletes (tenant offboarding); direct deletes raise.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'journal_entries are append-only: rows cannot be deleted (post a reversal mirror entry)'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'posted' OR OLD.status = 'reversed' THEN
    IF NEW.status = 'reversed' AND OLD.status = 'posted' THEN
      IF (NEW.reversed_entry_id IS NULL)
         OR NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
         OR NEW.entry_date <> OLD.entry_date
         OR NEW.description <> OLD.description
         OR (NEW.reference IS DISTINCT FROM OLD.reference)
         OR (NEW.fiscal_period_id IS DISTINCT FROM OLD.fiscal_period_id)
         OR (NEW.posted_at IS DISTINCT FROM OLD.posted_at) THEN
        RAISE EXCEPTION 'posted -> reversed may only set status and reversed_entry_id'
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'posted ledger entries are immutable: cannot update a % entry (use a reversal mirror entry)', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status NOT IN ('draft', 'posted') OR (NEW.status = 'posted' AND OLD.status <> 'draft') THEN
    RAISE EXCEPTION 'journal entry status can only move draft -> posted (got % -> %)', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
     OR NEW.entry_date <> OLD.entry_date
     OR NEW.description <> OLD.description
     OR (NEW.reference IS DISTINCT FROM OLD.reference)
     OR (NEW.fiscal_period_id IS DISTINCT FROM OLD.fiscal_period_id)
     OR (NEW.reversed_entry_id IS DISTINCT FROM OLD.reversed_entry_id) THEN
    RAISE EXCEPTION 'only status and posted_at may change on a journal entry'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS journal_entries_no_update ON journal_entries;
CREATE TRIGGER journal_entries_no_update
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION reject_journal_entry_mutation();

CREATE OR REPLACE FUNCTION reject_journal_line_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  entry_status text;
  entry_id uuid;
BEGIN
  -- N12: allow FK-cascade deletes (offboarding / parent entry cascade).
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  -- TG_OP-aware: OLD is null in INSERT mode, NEW is null in DELETE mode.
  entry_id := CASE WHEN TG_OP = 'INSERT' THEN NEW.entry_id ELSE COALESCE(NEW.entry_id, OLD.entry_id) END;
  SELECT status INTO entry_status FROM journal_entries WHERE id = entry_id;
  IF entry_status IN ('posted', 'reversed') THEN
    RAISE EXCEPTION 'journal_lines of a posted entry are immutable: % rows cannot be % (use a reversal mirror entry)', entry_status, lower(TG_OP)
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'journal_lines are append-only: rows cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS journal_lines_no_update ON journal_lines;
-- H13 (round-4 remainder): INSERT is covered too — no NEW lines may be
-- added to an entry that is already posted/reversed.
CREATE TRIGGER journal_lines_no_update
  BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION reject_journal_line_mutation();
