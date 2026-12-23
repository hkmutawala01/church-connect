-- Release audit trail for secure children's checkout (audit R1.1).
-- A checkout is only valid when the collector was verified against
-- authorized_pickups / child_guardians, or recorded as an explicit
-- audited override by staff holding children:override.

ALTER TABLE "child_checkins" ADD COLUMN "released_by_user_id" uuid;
ALTER TABLE "child_checkins" ADD COLUMN "release_verification" text;
ALTER TABLE "child_checkins" ADD COLUMN "authorized_pickup_id" uuid;

-- Composite FK target for tenant-aware references to authorized_pickups.
ALTER TABLE "authorized_pickups"
  ADD CONSTRAINT "authorized_pickups_id_tenant_uq" UNIQUE ("id", "tenant_id");

ALTER TABLE "child_checkins"
  ADD CONSTRAINT "child_checkins_pickup_fk"
  FOREIGN KEY ("authorized_pickup_id", "tenant_id")
  REFERENCES "authorized_pickups" ("id", "tenant_id") ON DELETE SET NULL;

CREATE INDEX "child_checkins_release_verification_idx"
  ON "child_checkins" ("tenant_id", "release_verification");

COMMENT ON COLUMN "child_checkins"."released_by_user_id" IS 'Staff user who performed the release';
COMMENT ON COLUMN "child_checkins"."release_verification" IS 'authorized_pickup | guardian | override | null (still checked in)';
