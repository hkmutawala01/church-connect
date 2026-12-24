-- Repair counters for tenants upgraded after 0012, and add ownership data
-- needed by payment, expense and reversal authorization checks.

INSERT INTO tenant_membership_counters (tenant_id, last_member_number, last_visitor_number)
SELECT
  tenant_id,
  COALESCE(MAX(CASE WHEN membership_number ~ '^CC-[0-9]+$'
    THEN substring(membership_number FROM '^CC-([0-9]+)$')::integer END), 0),
  COALESCE(MAX(CASE
    WHEN membership_number ~ '^CC-V[0-9]+$' THEN substring(membership_number FROM '^CC-V([0-9]+)$')::integer
    WHEN membership_number ~ '^VIS-[0-9]+$' THEN substring(membership_number FROM '^VIS-([0-9]+)$')::integer
  END), 0)
FROM members
GROUP BY tenant_id
ON CONFLICT (tenant_id) DO UPDATE SET
  last_member_number = GREATEST(tenant_membership_counters.last_member_number, EXCLUDED.last_member_number),
  last_visitor_number = GREATEST(tenant_membership_counters.last_visitor_number, EXCLUDED.last_visitor_number);

ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS requested_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS expenses_tenant_requester_user_idx
  ON expenses (tenant_id, requested_by_user_id);
UPDATE expenses e
   SET requested_by_user_id = m.user_id
  FROM members m
 WHERE e.requested_by_member_id = m.id
   AND e.tenant_id = m.tenant_id
   AND e.requested_by_user_id IS NULL
   AND m.user_id IS NOT NULL;

ALTER TABLE tenant_mpesa_settings
  ADD COLUMN IF NOT EXISTS initiator_name_encrypted text,
  ADD COLUMN IF NOT EXISTS security_credential_encrypted text;
