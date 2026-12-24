-- Re-audit of the two former audits: row-level security for the new
-- tenant platform tables (migration 0012).

-- C6: per-tenant M-Pesa credentials. Readable only inside the tenant's
-- own context (the API resolves them server-side when initiating
-- payments); writable by tenant staff (settings:write routes run in the
-- tenant context).
ALTER TABLE tenant_mpesa_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_mpesa_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_mpesa_settings
  FOR ALL TO church_app
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- H19: numbering counters, tenant-scoped.
ALTER TABLE tenant_membership_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_membership_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_membership_counters
  FOR ALL TO church_app
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
