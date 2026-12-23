-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0001 — runtime role, grants and row-level security.
--
-- Context variables (set per-transaction by the application, never by clients):
--   app.user_id    uuid   — verified user (JWT subject)
--   app.tenant_id  uuid   — verified active tenant membership
--   app.platform   'on'   — platform staff only
--
-- Design rules:
--   * Tenant-owned data is visible ONLY to its tenant — including to the
--     platform operator, who can see the registry but not church data.
--   * Context is read through NULL-safe helpers (app_tenant_id() etc.):
--     empty or missing context becomes NULL, so every policy fails closed
--     (no rows) outside an explicit context — never an error, never a leak.
--   * Table owners are subject to RLS too (FORCE); only the superuser used
--     by migrations can bypass it.
--   * users / user_profiles / sessions / permissions are GLOBAL identity
--     infrastructure with no tenant-owned rows; they are filtered at the
--     application layer and therefore carry no RLS.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 0. NULL-safe context accessors ─────────────────────────────────────
-- After a transaction-local set_config() reverts, the parameter REMAINS
-- known to the pooled session with an empty-string value. Casting '' to
-- uuid raises an error instead of failing closed, so every policy goes
-- through these helpers: empty/missing becomes NULL, and NULL comparisons
-- filter rows instead of throwing.
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION app_is_platform() RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT current_setting('app.platform', true) = 'on'
$$;
CREATE OR REPLACE FUNCTION app_is_public() RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT current_setting('app.public', true) = 'on'
$$;

-- ── 1. Runtime role ────────────────────────────────────────────────────────
-- The church_app role (and its password, taken from the deployment's
-- DATABASE_URL secret) is created by the bootstrap in scripts/migrate.ts
-- BEFORE the schema migrations run — the drizzle migrations already GRANT
-- to church_app, so the role must exist first (audit round 3, C1+C2). The
-- grants below remain here so a fresh install's policy pass is complete.
GRANT USAGE ON SCHEMA public TO church_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO church_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO church_app;

-- ── 2. Cross-module foreign keys (declared here to avoid module cycles) ───
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'branches_pastor_fk') THEN
    ALTER TABLE branches
      ADD CONSTRAINT branches_pastor_fk
      FOREIGN KEY (pastor_member_id) REFERENCES members(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_roles_branch_fk') THEN
    ALTER TABLE user_roles
      ADD CONSTRAINT user_roles_branch_fk
      FOREIGN KEY (branch_id, tenant_id) REFERENCES branches(id, tenant_id) ON DELETE CASCADE;
  END IF;
END $$;

-- ── 3. Helper: tenant-owned tables ─────────────────────────────────────────
-- Standard isolation for church data. The platform operator has NO access
-- here by policy (aggregates are exposed through owned views only).

ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON members;
CREATE POLICY tenant_isolation ON members
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON branches;
CREATE POLICY tenant_isolation ON branches
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id());

ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE services FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON services;
CREATE POLICY tenant_isolation ON services
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id());

-- ── 4. Tenant registry ─────────────────────────────────────────────────────
-- Each church sees exactly its own registry row (or any tenant it actively
-- belongs to — needed for the login/membership list); the platform sees all.

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenants_select ON tenants;
CREATE POLICY tenants_select ON tenants FOR SELECT USING (
  id = app_tenant_id()
  OR app_is_platform()
  OR EXISTS (
    SELECT 1 FROM tenant_memberships tm
    WHERE tm.tenant_id = tenants.id
      AND tm.user_id = app_user_id()
      AND tm.status = 'active'
  )
);
DROP POLICY IF EXISTS tenants_platform_insert ON tenants;
CREATE POLICY tenants_platform_insert ON tenants FOR INSERT
  WITH CHECK (app_is_platform());
DROP POLICY IF EXISTS tenants_platform_update ON tenants;
CREATE POLICY tenants_platform_update ON tenants FOR UPDATE
  USING (app_is_platform())
  WITH CHECK (app_is_platform());
DROP POLICY IF EXISTS tenants_platform_delete ON tenants;
CREATE POLICY tenants_platform_delete ON tenants FOR DELETE
  USING (app_is_platform());

-- Domains: managed by the platform, read by their tenant.
ALTER TABLE tenant_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_domains FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS registry_read ON tenant_domains;
CREATE POLICY registry_read ON tenant_domains FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS platform_write ON tenant_domains;
CREATE POLICY platform_write ON tenant_domains FOR ALL
  USING (app_is_platform())
  WITH CHECK (app_is_platform());

-- Branding & settings: the tenant may edit its own; the platform may edit all.
ALTER TABLE tenant_branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_branding FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS registry_read ON tenant_branding;
CREATE POLICY registry_read ON tenant_branding FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS tenant_or_platform_write ON tenant_branding;
CREATE POLICY tenant_or_platform_write ON tenant_branding FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

ALTER TABLE tenant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS registry_read ON tenant_settings;
CREATE POLICY registry_read ON tenant_settings FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS tenant_or_platform_write ON tenant_settings;
CREATE POLICY tenant_or_platform_write ON tenant_settings FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

-- ── 5. Plans & subscriptions ───────────────────────────────────────────────
ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plans_read ON subscription_plans;
CREATE POLICY plans_read ON subscription_plans FOR SELECT USING (true);
DROP POLICY IF EXISTS platform_write ON subscription_plans;
CREATE POLICY platform_write ON subscription_plans FOR ALL
  USING (app_is_platform())
  WITH CHECK (app_is_platform());

ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_subscriptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS registry_read ON tenant_subscriptions;
CREATE POLICY registry_read ON tenant_subscriptions FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS platform_write ON tenant_subscriptions;
CREATE POLICY platform_write ON tenant_subscriptions FOR ALL
  USING (app_is_platform())
  WITH CHECK (app_is_platform());

-- ── 6. Membership & roles ──────────────────────────────────────────────────
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS memberships_read ON tenant_memberships;
CREATE POLICY memberships_read ON tenant_memberships FOR SELECT USING (
  user_id = app_user_id()
  OR tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS tenant_or_platform_write ON tenant_memberships;
CREATE POLICY tenant_or_platform_write ON tenant_memberships FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS roles_read ON roles;
CREATE POLICY roles_read ON roles FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
  OR app_user_id() IS NOT NULL
);
DROP POLICY IF EXISTS tenant_or_platform_write ON roles;
CREATE POLICY tenant_or_platform_write ON roles FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS role_permissions_read ON role_permissions;
CREATE POLICY role_permissions_read ON role_permissions FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
  OR app_user_id() IS NOT NULL
);
DROP POLICY IF EXISTS tenant_or_platform_write ON role_permissions;
CREATE POLICY tenant_or_platform_write ON role_permissions FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_roles_read ON user_roles;
CREATE POLICY user_roles_read ON user_roles FOR SELECT USING (
  user_id = app_user_id()
  OR tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS tenant_or_platform_write ON user_roles;
CREATE POLICY tenant_or_platform_write ON user_roles FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS registry_read ON invitations;
CREATE POLICY registry_read ON invitations FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);
DROP POLICY IF EXISTS tenant_or_platform_write ON invitations;
CREATE POLICY tenant_or_platform_write ON invitations FOR ALL
  USING (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    tenant_id = app_tenant_id()
    OR app_is_platform()
  );

ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS device_owner ON device_tokens;
CREATE POLICY device_owner ON device_tokens FOR ALL
  USING (
    user_id = app_user_id()
    OR tenant_id = app_tenant_id()
    OR app_is_platform()
  )
  WITH CHECK (
    user_id = app_user_id()
    OR tenant_id = app_tenant_id()
    OR app_is_platform()
  );

-- ── 7. Audit log: append-only ──────────────────────────────────────────────
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_read ON audit_logs;
CREATE POLICY audit_read ON audit_logs FOR SELECT USING (
  tenant_id = app_tenant_id()
  OR app_is_platform()
);
-- Anyone with an application context may append; nobody may UPDATE or DELETE
-- through the app role (no policy = deny).
DROP POLICY IF EXISTS audit_insert ON audit_logs;
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (true);

-- ── 8. Public read context ─────────────────────────────────────────────────
-- The public website and the church directory render pre-authentication.
-- `app.public = 'on'` grants SELECT on curated, publishable content ONLY:
-- the tenant registry (active tenants), branding, settings, branches and
-- service schedules. It never grants access to people, giving or care data.

DROP POLICY IF EXISTS tenants_public_read ON tenants;
CREATE POLICY tenants_public_read ON tenants FOR SELECT USING (
  app_is_public() AND status = 'active'
);
DROP POLICY IF EXISTS tenant_branding_public_read ON tenant_branding;
CREATE POLICY tenant_branding_public_read ON tenant_branding FOR SELECT USING (
  app_is_public()
);
DROP POLICY IF EXISTS tenant_settings_public_read ON tenant_settings;
CREATE POLICY tenant_settings_public_read ON tenant_settings FOR SELECT USING (
  app_is_public()
);
DROP POLICY IF EXISTS branches_public_read ON branches;
CREATE POLICY branches_public_read ON branches FOR SELECT USING (
  app_is_public()
);
DROP POLICY IF EXISTS services_public_read ON services;
CREATE POLICY services_public_read ON services FOR SELECT USING (
  app_is_public()
);
