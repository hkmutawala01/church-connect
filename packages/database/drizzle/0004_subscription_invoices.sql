-- Subscription billing records (audit R2: invoice generation was pending).
-- The table itself is created by this migration (drizzle snapshot 0004
-- captures the schema definition for fresh databases).

CREATE TABLE IF NOT EXISTS "subscription_invoices" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "subscription_id" uuid NOT NULL REFERENCES "tenant_subscriptions"("id"),
  "invoice_number" text NOT NULL,
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  "amount" numeric(12, 2) NOT NULL,
  "currency" text NOT NULL DEFAULT 'KES',
  "status" text NOT NULL DEFAULT 'issued',
  "issued_at" timestamptz NOT NULL DEFAULT now(),
  "paid_at" timestamptz,
  "notes" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoices_period_uq"
  ON "subscription_invoices" ("subscription_id", "period_start");
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_invoices_number_uq"
  ON "subscription_invoices" ("invoice_number");
CREATE INDEX IF NOT EXISTS "subscription_invoices_tenant_idx"
  ON "subscription_invoices" ("tenant_id", "status");
