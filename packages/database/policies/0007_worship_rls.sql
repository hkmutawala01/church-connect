-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0007 — worship planning + public ministries.
--
-- Standard tenant isolation on the song library, service plans, plan songs
-- and plan team tables (worship planning is internal-only). Plus curated
-- public read for ACTIVE ministries (the public website's ministries page).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE worship_songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE worship_songs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON worship_songs;
CREATE POLICY tenant_isolation ON worship_songs
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE worship_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE worship_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON worship_plans;
CREATE POLICY tenant_isolation ON worship_plans
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE worship_plan_songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE worship_plan_songs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON worship_plan_songs;
CREATE POLICY tenant_isolation ON worship_plan_songs
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE worship_plan_team ENABLE ROW LEVEL SECURITY;
ALTER TABLE worship_plan_team FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON worship_plan_team;
CREATE POLICY tenant_isolation ON worship_plan_team
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

-- Public website: active ministries only (never deactivated departments).
DROP POLICY IF EXISTS ministries_public_read ON ministries;
CREATE POLICY ministries_public_read ON ministries FOR SELECT USING (
  app_is_public() AND is_active
);
