-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0006 — digital ministry domain RLS.
--
-- Standard tenant isolation on every table, plus curated public read for
-- PUBLISHED sermons only (the public website's sermon archive).
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON media_assets;
CREATE POLICY tenant_isolation ON media_assets
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE sermon_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE sermon_series FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON sermon_series;
CREATE POLICY tenant_isolation ON sermon_series
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE sermons ENABLE ROW LEVEL SECURITY;
ALTER TABLE sermons FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON sermons;
CREATE POLICY tenant_isolation ON sermons
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE bible_reading_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE bible_reading_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bible_reading_plans;
CREATE POLICY tenant_isolation ON bible_reading_plans
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE member_reading_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_reading_progress FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON member_reading_progress;
CREATE POLICY tenant_isolation ON member_reading_progress
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON courses;
CREATE POLICY tenant_isolation ON courses
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_modules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON course_modules;
CREATE POLICY tenant_isolation ON course_modules
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE lessons FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON lessons;
CREATE POLICY tenant_isolation ON lessons
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON enrollments;
CREATE POLICY tenant_isolation ON enrollments
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_progress FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON lesson_progress;
CREATE POLICY tenant_isolation ON lesson_progress
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON announcements;
CREATE POLICY tenant_isolation ON announcements
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE message_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_campaigns FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON message_campaigns;
CREATE POLICY tenant_isolation ON message_campaigns
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE message_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_recipients FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON message_recipients;
CREATE POLICY tenant_isolation ON message_recipients
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON notifications;
CREATE POLICY tenant_isolation ON notifications
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON jobs;
CREATE POLICY tenant_isolation ON jobs
  USING (tenant_id = app_tenant_id() OR tenant_id IS NULL)
  WITH CHECK (tenant_id = app_tenant_id() OR tenant_id IS NULL);
-- The background worker claims due jobs across tenants; it re-enters the
-- owning tenant's context before touching any tenant data.
DROP POLICY IF EXISTS jobs_worker_claim ON jobs;
CREATE POLICY jobs_worker_claim ON jobs
  USING (current_setting('app.worker', true) = 'on')
  WITH CHECK (current_setting('app.worker', true) = 'on');

-- NULL-safe worker accessor.
CREATE OR REPLACE FUNCTION app_is_worker() RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT current_setting('app.worker', true) = 'on'
$$;

-- Public website: published sermons only (never drafts or media of drafts).
DROP POLICY IF EXISTS sermons_public_read ON sermons;
CREATE POLICY sermons_public_read ON sermons FOR SELECT USING (
  app_is_public() AND status = 'published'
);
DROP POLICY IF EXISTS sermon_series_public_read ON sermon_series;
CREATE POLICY sermon_series_public_read ON sermon_series FOR SELECT USING (
  app_is_public()
);
-- Public audio: only assets attached to PUBLISHED sermons.
DROP POLICY IF EXISTS media_public_read ON media_assets;
CREATE POLICY media_public_read ON media_assets FOR SELECT USING (
  app_is_public() AND EXISTS (
    SELECT 1 FROM sermons s
     WHERE s.audio_media_id = media_assets.id AND s.status = 'published'
  )
);
