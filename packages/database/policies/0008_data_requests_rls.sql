-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0008 — data-subject requests (privacy workflow).
--
-- Tenant isolation: a member sees and creates requests only within their own
-- church. Church administrators and the platform operator process requests.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE data_subject_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_subject_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON data_subject_requests;
CREATE POLICY tenant_isolation ON data_subject_requests
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
