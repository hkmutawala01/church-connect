-- One-time pickup codes for secure child check-out (audit C2) and the
-- M-Pesa payment reversal lifecycle (audit H2).

-- A child may only be released against a one-time code issued to the
-- guardian at check-in. The code is stored hashed (SHA-256, salted with the
-- check-in id), expires, and locks after too many wrong attempts.
ALTER TABLE child_checkins
  ADD COLUMN IF NOT EXISTS pickup_code_hash text,
  ADD COLUMN IF NOT EXISTS pickup_code_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS pickup_code_attempts integer NOT NULL DEFAULT 0;

-- Reversal lifecycle for provider payments (M-Pesa). One ACTIVE reversal per
-- payment (a failed attempt may be retried): full-amount reversals only.
CREATE TABLE IF NOT EXISTS "payment_reversals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "payment_id" uuid NOT NULL,
  "donation_id" uuid,
  "provider" text NOT NULL DEFAULT 'mpesa',
  "amount" numeric(14, 2) NOT NULL,
  "provider_txn_id" text,
  "request_ref" text,
  "reason" text NOT NULL,
  "status" text NOT NULL DEFAULT 'requested',
  "completed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "payment_reversals_tenant_idx" ON "payment_reversals" ("tenant_id");
CREATE INDEX IF NOT EXISTS "payment_reversals_payment_idx" ON "payment_reversals" ("payment_id");
CREATE UNIQUE INDEX IF NOT EXISTS "payment_reversals_one_active_uq"
  ON "payment_reversals" ("payment_id") WHERE "status" <> 'failed';
