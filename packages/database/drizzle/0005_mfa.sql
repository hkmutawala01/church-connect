-- Multi-factor authentication (R2c): TOTP enrollment + single-use backup
-- codes. The secret is stored AES-256-GCM encrypted; only hashes of backup
-- codes are persisted. Global identity tables (no tenant data, no RLS),
-- filtered at the application layer like `users` and `sessions`.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_secret" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_enabled_at" timestamptz;

CREATE TABLE IF NOT EXISTS "mfa_backup_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "code_hash" text NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "mfa_backup_codes_user_idx"
  ON "mfa_backup_codes" ("user_id");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE mfa_backup_codes TO church_app;
