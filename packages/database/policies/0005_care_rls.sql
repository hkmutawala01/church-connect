-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0005 — pastoral care domain row-level security.
--
-- Standard tenant isolation on every care table. This domain has NO public
-- read and the platform operator has no access by policy. Confidential
-- content (counselling notes, safeguarding descriptions) is additionally
-- encrypted at rest by the application — RLS protects rows, AES-256-GCM
-- protects content.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE prayer_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE prayer_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON prayer_requests;
CREATE POLICY tenant_isolation ON prayer_requests
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE pastoral_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE pastoral_cases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON pastoral_cases;
CREATE POLICY tenant_isolation ON pastoral_cases
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE pastoral_case_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pastoral_case_notes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON pastoral_case_notes;
CREATE POLICY tenant_isolation ON pastoral_case_notes
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE pastoral_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE pastoral_visits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON pastoral_visits;
CREATE POLICY tenant_isolation ON pastoral_visits
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE welfare_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE welfare_cases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON welfare_cases;
CREATE POLICY tenant_isolation ON welfare_cases
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE welfare_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE welfare_assessments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON welfare_assessments;
CREATE POLICY tenant_isolation ON welfare_assessments
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE welfare_disbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE welfare_disbursements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON welfare_disbursements;
CREATE POLICY tenant_isolation ON welfare_disbursements
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE children ENABLE ROW LEVEL SECURITY;
ALTER TABLE children FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON children;
CREATE POLICY tenant_isolation ON children
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE child_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_guardians FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON child_guardians;
CREATE POLICY tenant_isolation ON child_guardians
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE authorized_pickups ENABLE ROW LEVEL SECURITY;
ALTER TABLE authorized_pickups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON authorized_pickups;
CREATE POLICY tenant_isolation ON authorized_pickups
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE classrooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE classrooms FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON classrooms;
CREATE POLICY tenant_isolation ON classrooms
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE classroom_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE classroom_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON classroom_assignments;
CREATE POLICY tenant_isolation ON classroom_assignments
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE child_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_checkins FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON child_checkins;
CREATE POLICY tenant_isolation ON child_checkins
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE safeguarding_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE safeguarding_incidents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON safeguarding_incidents;
CREATE POLICY tenant_isolation ON safeguarding_incidents
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE child_media_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE child_media_consents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON child_media_consents;
CREATE POLICY tenant_isolation ON child_media_consents
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
