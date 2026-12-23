-- Audit round 3, H3: enforce the "immutable ledger" claim at the DATABASE
-- level, not just in application code. Previously the application role
-- could UPDATE and DELETE journal entries and lines (doubling amounts was
-- possible), because policy 0001 grants blanket table rights.
--
-- Rules (the application's own flow inserts draft rows and flips them to
-- posted — that ONE-WAY transition stays allowed):
-- 1. journal_entries: once POSTED, a row can never be updated or deleted.
--    Draft rows may only transition draft -> posted (status + posted_at).
-- 2. journal_lines: a line whose parent entry is POSTED can never be
--    updated or deleted (amounts, accounts frozen). Draft lines may still
--    be corrected before posting.
-- 3. DELETE is revoked from the application role entirely — corrections are
--    append-only reversal mirror entries, never deletions.
-- Defense in depth: the triggers bind even the migration/owner role, so no
-- role can silently rewrite posted history.

-- 1. Revoke blanket DELETE from the application role (UPDATE is still
--    needed for the draft->posted transition, guarded by the trigger).
REVOKE DELETE ON TABLE journal_entries FROM church_app;
REVOKE DELETE ON TABLE journal_lines FROM church_app;

-- 2. Entry trigger: posted rows are frozen EXCEPT the one-way
--    posted -> reversed marking that the reversal flow performs on the
--    ORIGINAL entry (it only sets status + reversed_entry_id; amounts and
--    identity never change — the correction itself is the append-only
--    mirror entry). Drafts may only transition draft -> posted.
CREATE OR REPLACE FUNCTION reject_journal_entry_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'journal_entries are append-only: rows cannot be deleted (post a reversal mirror entry)'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'posted' OR OLD.status = 'reversed' THEN
    IF NEW.status = 'reversed' AND OLD.status = 'posted' THEN
      -- The ONLY permitted change on a posted entry: mark it reversed and
      -- point at the mirror entry that corrects it.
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
  -- Draft rows: only the one-way draft -> posted transition is allowed,
  -- and it must not rewrite identity or bookkeeping fields.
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

-- 3. Line trigger: frozen when the parent entry is posted.
CREATE OR REPLACE FUNCTION reject_journal_line_mutation() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  entry_status text;
  entry_id uuid;
BEGIN
  entry_id := COALESCE(NEW.entry_id, OLD.entry_id);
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
CREATE TRIGGER journal_lines_no_update
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION reject_journal_line_mutation();
