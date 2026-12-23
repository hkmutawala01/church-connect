-- Audit round 3, H6 + M1 + M2: account-level security hardening.
--
-- Account lockout (H6): five consecutive failed logins lock the account
-- for 15 minutes — an attacker rotating source IPs (defeating the per-IP
-- limit) still cannot brute-force one account.
-- Password hygiene (H6): password_changed_at supports rotation policy.
-- TOTP replay prevention (M2): totp_last_step rejects a code reused within
-- its 30-second window.
-- Refresh-token replay detection (M1): prev_refresh_token_hash stores the
-- superseded hash so a replayed old token identifies and revokes its
-- session.
-- Email verification / password reset (H6): single-use hashed action
-- tokens. Global identity infrastructure (no tenant data, no RLS), like
-- sessions — reachable only by exact token-hash lookup.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "failed_login_count" integer NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "locked_until" timestamptz;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_changed_at" timestamptz;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "totp_last_step" text;

ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "prev_refresh_token_hash" text;

CREATE TABLE IF NOT EXISTS "auth_action_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" text NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "auth_action_tokens_user_idx" ON "auth_action_tokens" ("user_id");

-- Backfill: existing accounts (seeds) count as verified — their owners
-- already demonstrated control through the seed flow; new self-service
-- registrations go through the verification token flow.
UPDATE "users" SET "email_verified_at" = COALESCE("email_verified_at", "created_at")
  WHERE "email_verified_at" IS NULL;
UPDATE "users" SET "password_changed_at" = COALESCE("password_changed_at", "created_at")
  WHERE "password_changed_at" IS NULL;
