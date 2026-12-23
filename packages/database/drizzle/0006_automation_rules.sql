-- Automation rules (R3): tenant-configurable triggers → notification actions.
-- Evaluated daily by the job worker (JobService.runDailyAutomations).

CREATE TABLE IF NOT EXISTS "automation_rules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "trigger" text NOT NULL,
  "params" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "recipients" text NOT NULL DEFAULT 'owner',
  "title" text NOT NULL,
  "body" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "last_run_at" timestamptz,
  "notifications_created" text NOT NULL DEFAULT '0',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "automation_rules_id_tenant_uq"
  ON "automation_rules" ("id", "tenant_id");
CREATE INDEX IF NOT EXISTS "automation_rules_tenant_idx"
  ON "automation_rules" ("tenant_id");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE automation_rules TO church_app;
