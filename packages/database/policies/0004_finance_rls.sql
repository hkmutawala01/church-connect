-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0004 — finance domain row-level security + ledger integrity.
--
-- * Standard tenant isolation on every finance table. The finance domain has
--   NO public read policy: giving data is never exposed unauthenticated.
-- * A constraint trigger makes it impossible to POST a journal entry whose
--   lines do not balance (debits = credits) — integrity lives in the
--   database, not only in service code.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE funds ENABLE ROW LEVEL SECURITY;
ALTER TABLE funds FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON funds;
CREATE POLICY tenant_isolation ON funds
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE donations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON donations;
CREATE POLICY tenant_isolation ON donations
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON payment_transactions;
CREATE POLICY tenant_isolation ON payment_transactions
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE payment_callbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_callbacks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON payment_callbacks;
CREATE POLICY tenant_isolation ON payment_callbacks
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON receipts;
CREATE POLICY tenant_isolation ON receipts
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE pledges ENABLE ROW LEVEL SECURITY;
ALTER TABLE pledges FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON pledges;
CREATE POLICY tenant_isolation ON pledges
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON accounts;
CREATE POLICY tenant_isolation ON accounts
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE fiscal_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_periods FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON fiscal_periods;
CREATE POLICY tenant_isolation ON fiscal_periods
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON journal_entries;
CREATE POLICY tenant_isolation ON journal_entries
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON journal_lines;
CREATE POLICY tenant_isolation ON journal_lines
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE budgets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON budgets;
CREATE POLICY tenant_isolation ON budgets
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON expenses;
CREATE POLICY tenant_isolation ON expenses
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bank_accounts;
CREATE POLICY tenant_isolation ON bank_accounts
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_transactions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bank_transactions;
CREATE POLICY tenant_isolation ON bank_transactions
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

-- ── Ledger integrity: posted entries MUST balance ─────────────────────────
CREATE OR REPLACE FUNCTION assert_entry_balanced() RETURNS trigger AS $$
DECLARE
  total_debit numeric(14,2);
  total_credit numeric(14,2);
BEGIN
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0)
    INTO total_debit, total_credit
    FROM journal_lines
   WHERE entry_id = COALESCE(NEW.id, OLD.id) AND tenant_id = COALESCE(NEW.tenant_id, OLD.tenant_id);

  IF total_debit <> total_credit THEN
    RAISE EXCEPTION 'UNBALANCED_JOURNAL_ENTRY: debits (%) must equal credits (%) for entry %',
      total_debit, total_credit, COALESCE(NEW.id, OLD.id);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS journal_entry_balance_guard ON journal_entries;
CREATE CONSTRAINT TRIGGER journal_entry_balance_guard
  AFTER INSERT OR UPDATE OF status ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.status = 'posted')
  EXECUTE FUNCTION assert_entry_balanced();

-- ── Ledger immutability: status transitions are append-only ───────────────
-- A posted entry may only transition to 'reversed' (by its own reversal
-- flow); drafts may be posted; nothing ever returns to draft. The API never
-- edits lines of posted entries, and RLS restricts writes to the tenant —
-- this guard closes the remaining path: rewriting history via status.
CREATE OR REPLACE FUNCTION assert_entry_status_transition() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'posted' AND NEW.status NOT IN ('posted', 'reversed') THEN
    RAISE EXCEPTION 'POSTED_ENTRY_IMMUTABLE: a posted entry can only be marked reversed (post a reversal entry instead)';
  END IF;
  IF OLD.status = 'reversed' AND NEW.status <> 'reversed' THEN
    RAISE EXCEPTION 'REVERSED_ENTRY_IMMUTABLE: a reversed entry is closed permanently';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS journal_entry_status_guard ON journal_entries;
CREATE CONSTRAINT TRIGGER journal_entry_status_guard
  AFTER UPDATE OF status ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_entry_status_transition();
