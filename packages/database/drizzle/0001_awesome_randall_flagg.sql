CREATE TABLE "authorized_pickups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"pickup_member_id" uuid,
	"full_name" text,
	"phone" text,
	"verification_status" text DEFAULT 'pending' NOT NULL,
	"verified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "child_checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"classroom_id" uuid,
	"session_id" uuid,
	"checkin_date" date NOT NULL,
	"checked_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_out_at" timestamp with time zone,
	"released_to" text
);
--> statement-breakpoint
CREATE TABLE "child_guardians" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"guardian_member_id" uuid NOT NULL,
	"relationship" text DEFAULT 'parent' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "child_media_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"guardian_member_id" uuid,
	"consent_status" text DEFAULT 'pending' NOT NULL,
	"notes" text,
	"granted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "children" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"date_of_birth" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "children_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "classroom_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"classroom_id" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "classrooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"branch_id" uuid,
	"name" text NOT NULL,
	"age_range" text,
	"capacity" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "classrooms_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "pastoral_case_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"author_member_id" uuid,
	"encrypted_content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pastoral_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"member_member_id" uuid NOT NULL,
	"assigned_pastor_member_id" uuid,
	"title" text NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"summary" text,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "pastoral_cases_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "pastoral_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"case_id" uuid,
	"member_id" uuid NOT NULL,
	"visit_type" text DEFAULT 'home_visit' NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "prayer_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"submitted_by_member_id" uuid,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"visibility" text DEFAULT 'members' NOT NULL,
	"is_anonymous" boolean DEFAULT false NOT NULL,
	"assigned_to_member_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"prayed_for_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "safeguarding_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"child_id" uuid,
	"reported_by_member_id" uuid,
	"severity" text DEFAULT 'medium' NOT NULL,
	"status" text DEFAULT 'reported' NOT NULL,
	"encrypted_description" text NOT NULL,
	"occurred_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "welfare_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"assessor_member_id" uuid,
	"needs_level" text DEFAULT 'medium' NOT NULL,
	"notes" text,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "welfare_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"case_type" text DEFAULT 'financial' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"description" text,
	"requested_amount" numeric(14, 2),
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "welfare_cases_id_tenant_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "welfare_disbursements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text DEFAULT 'cash' NOT NULL,
	"approved_by_member_id" uuid,
	"approved_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "authorized_pickups" ADD CONSTRAINT "authorized_pickups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authorized_pickups" ADD CONSTRAINT "authorized_pickups_child_fk" FOREIGN KEY ("child_id","tenant_id") REFERENCES "public"."children"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "authorized_pickups" ADD CONSTRAINT "authorized_pickups_member_fk" FOREIGN KEY ("pickup_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_checkins" ADD CONSTRAINT "child_checkins_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_checkins" ADD CONSTRAINT "child_checkins_child_fk" FOREIGN KEY ("child_id","tenant_id") REFERENCES "public"."children"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_checkins" ADD CONSTRAINT "child_checkins_classroom_fk" FOREIGN KEY ("classroom_id","tenant_id") REFERENCES "public"."classrooms"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_checkins" ADD CONSTRAINT "child_checkins_session_fk" FOREIGN KEY ("session_id","tenant_id") REFERENCES "public"."attendance_sessions"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_child_fk" FOREIGN KEY ("child_id","tenant_id") REFERENCES "public"."children"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_guardians" ADD CONSTRAINT "child_guardians_member_fk" FOREIGN KEY ("guardian_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_media_consents" ADD CONSTRAINT "child_media_consents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_media_consents" ADD CONSTRAINT "child_media_consents_child_fk" FOREIGN KEY ("child_id","tenant_id") REFERENCES "public"."children"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "child_media_consents" ADD CONSTRAINT "child_media_consents_guardian_fk" FOREIGN KEY ("guardian_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "children" ADD CONSTRAINT "children_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classroom_assignments" ADD CONSTRAINT "classroom_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classroom_assignments" ADD CONSTRAINT "classroom_assignments_child_fk" FOREIGN KEY ("child_id","tenant_id") REFERENCES "public"."children"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classroom_assignments" ADD CONSTRAINT "classroom_assignments_classroom_fk" FOREIGN KEY ("classroom_id","tenant_id") REFERENCES "public"."classrooms"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classrooms" ADD CONSTRAINT "classrooms_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classrooms" ADD CONSTRAINT "classrooms_branch_fk" FOREIGN KEY ("branch_id","tenant_id") REFERENCES "public"."branches"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_case_notes" ADD CONSTRAINT "pastoral_case_notes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_case_notes" ADD CONSTRAINT "pastoral_case_notes_case_fk" FOREIGN KEY ("case_id","tenant_id") REFERENCES "public"."pastoral_cases"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_case_notes" ADD CONSTRAINT "pastoral_case_notes_author_fk" FOREIGN KEY ("author_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_cases" ADD CONSTRAINT "pastoral_cases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_cases" ADD CONSTRAINT "pastoral_cases_member_fk" FOREIGN KEY ("member_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_cases" ADD CONSTRAINT "pastoral_cases_pastor_fk" FOREIGN KEY ("assigned_pastor_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_visits" ADD CONSTRAINT "pastoral_visits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_visits" ADD CONSTRAINT "pastoral_visits_case_fk" FOREIGN KEY ("case_id","tenant_id") REFERENCES "public"."pastoral_cases"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pastoral_visits" ADD CONSTRAINT "pastoral_visits_member_fk" FOREIGN KEY ("member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_requests" ADD CONSTRAINT "prayer_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_requests" ADD CONSTRAINT "prayer_submitter_fk" FOREIGN KEY ("submitted_by_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prayer_requests" ADD CONSTRAINT "prayer_assignee_fk" FOREIGN KEY ("assigned_to_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safeguarding_incidents" ADD CONSTRAINT "safeguarding_incidents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safeguarding_incidents" ADD CONSTRAINT "safeguarding_child_fk" FOREIGN KEY ("child_id","tenant_id") REFERENCES "public"."children"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safeguarding_incidents" ADD CONSTRAINT "safeguarding_reporter_fk" FOREIGN KEY ("reported_by_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_assessments" ADD CONSTRAINT "welfare_assessments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_assessments" ADD CONSTRAINT "welfare_assessments_case_fk" FOREIGN KEY ("case_id","tenant_id") REFERENCES "public"."welfare_cases"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_assessments" ADD CONSTRAINT "welfare_assessments_assessor_fk" FOREIGN KEY ("assessor_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_cases" ADD CONSTRAINT "welfare_cases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_cases" ADD CONSTRAINT "welfare_cases_member_fk" FOREIGN KEY ("member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_disbursements" ADD CONSTRAINT "welfare_disbursements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_disbursements" ADD CONSTRAINT "welfare_disbursements_case_fk" FOREIGN KEY ("case_id","tenant_id") REFERENCES "public"."welfare_cases"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "welfare_disbursements" ADD CONSTRAINT "welfare_disbursements_approver_fk" FOREIGN KEY ("approved_by_member_id","tenant_id") REFERENCES "public"."members"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "child_checkins_date_idx" ON "child_checkins" USING btree ("tenant_id","checkin_date");--> statement-breakpoint
CREATE UNIQUE INDEX "child_guardians_uq" ON "child_guardians" USING btree ("child_id","guardian_member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "child_media_consents_uq" ON "child_media_consents" USING btree ("child_id");--> statement-breakpoint
CREATE INDEX "children_tenant_idx" ON "children" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "classroom_assignments_uq" ON "classroom_assignments" USING btree ("child_id","classroom_id");--> statement-breakpoint
CREATE UNIQUE INDEX "classrooms_tenant_name_uq" ON "classrooms" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE INDEX "pastoral_case_notes_case_idx" ON "pastoral_case_notes" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "pastoral_cases_tenant_status_idx" ON "pastoral_cases" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "pastoral_visits_tenant_sched_idx" ON "pastoral_visits" USING btree ("tenant_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "prayer_requests_tenant_status_idx" ON "prayer_requests" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "safeguarding_incidents_tenant_status_idx" ON "safeguarding_incidents" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "welfare_cases_tenant_status_idx" ON "welfare_cases" USING btree ("tenant_id","status");