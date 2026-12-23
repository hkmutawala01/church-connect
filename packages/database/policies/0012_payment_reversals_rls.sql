-- Row-level security for payment reversals (audit H2).
-- Standard tenant isolation: the finance office manages its own reversals.

ALTER TABLE payment_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_reversals FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_reversals_tenant_isolation ON payment_reversals;
CREATE POLICY payment_reversals_tenant_isolation ON payment_reversals
  FOR ALL
  USING (tenant_id = app_tenant_id() OR app_is_platform())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform());
