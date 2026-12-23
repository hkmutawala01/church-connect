CREATE TABLE "worship_plan_songs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"song_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"song_key" text,
	"notes" text,
	CONSTRAINT "worship_plan_songs_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "worship_plan_team" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"role" text NOT NULL,
	"notes" text,
	CONSTRAINT "worship_plan_team_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "worship_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid,
	"service_id" uuid,
	"title" text NOT NULL,
	"plan_date" date NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "worship_plans_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "worship_songs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"theme" text,
	"usual_key" text,
	"lyrics_preview" text,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "worship_songs_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
ALTER TABLE "worship_plan_songs" ADD CONSTRAINT "worship_plan_songs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plan_songs" ADD CONSTRAINT "worship_plan_songs_plan_fk" FOREIGN KEY ("plan_id","tenant_id") REFERENCES "public"."worship_plans"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plan_songs" ADD CONSTRAINT "worship_plan_songs_song_fk" FOREIGN KEY ("song_id","tenant_id") REFERENCES "public"."worship_songs"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plan_team" ADD CONSTRAINT "worship_plan_team_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plan_team" ADD CONSTRAINT "worship_plan_team_plan_fk" FOREIGN KEY ("plan_id","tenant_id") REFERENCES "public"."worship_plans"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plan_team" ADD CONSTRAINT "worship_plan_team_member_fk" FOREIGN KEY ("member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plans" ADD CONSTRAINT "worship_plans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plans" ADD CONSTRAINT "worship_plans_branch_fk" FOREIGN KEY ("branch_id","tenant_id") REFERENCES "public"."branches"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_plans" ADD CONSTRAINT "worship_plans_service_fk" FOREIGN KEY ("service_id","tenant_id") REFERENCES "public"."services"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worship_songs" ADD CONSTRAINT "worship_songs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "worship_plan_songs_plan_idx" ON "worship_plan_songs" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "worship_plan_team_plan_idx" ON "worship_plan_team" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "worship_plans_tenant_date_idx" ON "worship_plans" USING btree ("tenant_id","plan_date");--> statement-breakpoint
CREATE UNIQUE INDEX "worship_songs_tenant_title_uq" ON "worship_songs" USING btree ("tenant_id","title");--> statement-breakpoint
CREATE INDEX "worship_songs_tenant_idx" ON "worship_songs" USING btree ("tenant_id");