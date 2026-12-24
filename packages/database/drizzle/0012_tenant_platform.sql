-- Re-audit of the two former audits: C3 (offboarding retention), C6
-- (per-tenant M-Pesa credentials) and H19 (gap-safe numbering).

-- C3: offboarding is a SOFT delete with a retention window. The hard
-- cascade (and its N12 ledger-trigger failures) moves to a purge step
-- that only runs after the window.
ALTER TABLE tenants ADD COLUMN offboarded_at timestamptz;
ALTER TABLE tenants ADD COLUMN purge_not_before timestamptz;

-- C6: every church gets its OWN M-Pesa paybill. Secrets are stored
-- AES-256-GCM encrypted (ENCRYPTION_KEY) — a database dump must not
-- yield Daraja credentials.
CREATE TABLE tenant_mpesa_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  environment text NOT NULL DEFAULT 'sandbox',
  consumer_key_encrypted text NOT NULL,
  consumer_secret_encrypted text NOT NULL,
  passkey_encrypted text NOT NULL,
  shortcode text NOT NULL,
  callback_base_url text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- H19: membership/visitor numbers must never be derived from a COUNT of
-- current rows (converting a visitor lowers the count and the next
-- number is REUSED — unique-violation loops). One atomic counter row per
-- tenant instead.
CREATE TABLE tenant_membership_counters (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  last_member_number integer NOT NULL DEFAULT 0,
  last_visitor_number integer NOT NULL DEFAULT 0
);
