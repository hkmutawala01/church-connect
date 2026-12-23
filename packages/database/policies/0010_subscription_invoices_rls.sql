-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0010 — subscription billing records.
--
-- One invoice per subscription per billing period. Issued by the platform
-- console or the billing job; the subscribing tenant may READ its own
-- invoices (so a church can see what it is being charged) but never write
-- them. Idempotency is enforced by a unique index on
-- (subscription_id, period_start).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoices_period_uq
  ON subscription_invoices (subscription_id, period_start);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoices_number_uq
  ON subscription_invoices (invoice_number);
CREATE INDEX IF NOT EXISTS subscription_invoices_tenant_idx
  ON subscription_invoices (tenant_id, status);

ALTER TABLE subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_invoices FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS registry_read ON subscription_invoices;
CREATE POLICY registry_read ON subscription_invoices FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);

DROP POLICY IF EXISTS platform_write ON subscription_invoices;
CREATE POLICY platform_write ON subscription_invoices FOR ALL
  USING (app_is_platform())
  WITH CHECK (app_is_platform());
