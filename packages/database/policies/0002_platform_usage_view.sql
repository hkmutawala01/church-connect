-- ═══════════════════════════════════════════════════════════════════════════
-- Policy migration 0002 — platform usage aggregates.
--
-- The platform operator must NOT read tenant-owned tables (members, giving,
-- …), but the console still needs per-tenant counts. This owned view exposes
-- ONLY aggregates and self-restricts by context: platform staff see every
-- tenant's numbers; a tenant sees only its own; nobody else sees anything.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE VIEW platform_tenant_usage AS
SELECT
  t.id AS tenant_id,
  t.name,
  t.slug,
  (SELECT count(*)::int FROM members m WHERE m.tenant_id = t.id) AS member_count,
  (SELECT count(*)::int FROM branches b WHERE b.tenant_id = t.id) AS branch_count
FROM tenants t
WHERE app_is_platform() OR t.id = app_tenant_id();

GRANT SELECT ON platform_tenant_usage TO church_app;
