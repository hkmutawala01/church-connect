-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0003 — operations domain row-level security.
--
-- Standard tenant isolation for every operations table (families, visitor
-- follow-up, ministries, small groups, events, volunteers, attendance) plus
-- a curated public-read policy for published public events (the public
-- website's events page — never registrations, never people data).
-- ═══════════════════════════════════════════════════════════════════════════

-- Helper macro equivalent: repeat per table (SQL has no macros).
ALTER TABLE families ENABLE ROW LEVEL SECURITY;
ALTER TABLE families FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON families;
CREATE POLICY tenant_isolation ON families
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE family_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON family_members;
CREATE POLICY tenant_isolation ON family_members
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE membership_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON membership_events;
CREATE POLICY tenant_isolation ON membership_events
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE visitor_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_records FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON visitor_records;
CREATE POLICY tenant_isolation ON visitor_records
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE visitor_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_followups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON visitor_followups;
CREATE POLICY tenant_isolation ON visitor_followups
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE followup_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE followup_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON followup_activities;
CREATE POLICY tenant_isolation ON followup_activities
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE ministries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ministries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON ministries;
CREATE POLICY tenant_isolation ON ministries
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE ministry_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE ministry_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON ministry_members;
CREATE POLICY tenant_isolation ON ministry_members
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE small_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE small_groups FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON small_groups;
CREATE POLICY tenant_isolation ON small_groups
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON group_members;
CREATE POLICY tenant_isolation ON group_members
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON events;
CREATE POLICY tenant_isolation ON events
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_registrations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON event_registrations;
CREATE POLICY tenant_isolation ON event_registrations
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE volunteers ENABLE ROW LEVEL SECURITY;
ALTER TABLE volunteers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON volunteers;
CREATE POLICY tenant_isolation ON volunteers
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE volunteer_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE volunteer_shifts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON volunteer_shifts;
CREATE POLICY tenant_isolation ON volunteer_shifts
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE volunteer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE volunteer_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON volunteer_assignments;
CREATE POLICY tenant_isolation ON volunteer_assignments
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON attendance_sessions;
CREATE POLICY tenant_isolation ON attendance_sessions
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON attendance_records;
CREATE POLICY tenant_isolation ON attendance_records
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE attendance_headcounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_headcounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON attendance_headcounts;
CREATE POLICY tenant_isolation ON attendance_headcounts
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

-- Public website: published, public events only (no registrations data).
DROP POLICY IF EXISTS events_public_read ON events;
CREATE POLICY events_public_read ON events FOR SELECT USING (
  app_is_public() AND is_public AND status = 'published'
);
