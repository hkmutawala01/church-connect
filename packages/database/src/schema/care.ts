/**
 * Pastoral care domain — prayer, pastoral cases (confidential, notes
 * encrypted at rest), welfare, children's ministry and safeguarding.
 *
 * Access rules (beyond RLS):
 * - prayer visibility is enforced in the service layer (public | members |
 *   pastoral_team) on top of prayer:read;
 * - pastoral case notes are AES-256-GCM encrypted — the database never
 *   stores plaintext counselling content;
 * - safeguarding incidents require the separate safeguarding:read
 *   permission, never a generic ministry role.
 */
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './platform';
import { members, branches } from './people';
import { attendanceSessions } from './operations';

// ── Prayer ─────────────────────────────────────────────────────────────────

export const prayerRequests = pgTable(
  'prayer_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    submittedByMemberId: uuid('submitted_by_member_id'),
    title: text('title').notNull(),
    content: text('content').notNull(),
    /** public | members | pastoral_team */
    visibility: text('visibility').notNull().default('members'),
    isAnonymous: boolean('is_anonymous').notNull().default(false),
    assignedToMemberId: uuid('assigned_to_member_id'),
    /** open | answered | closed */
    status: text('status').notNull().default('open'),
    prayedForCount: integer('prayed_for_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('prayer_requests_tenant_status_idx').on(t.tenantId, t.status),
    foreignKey({ columns: [t.submittedByMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'prayer_submitter_fk' }),
    foreignKey({ columns: [t.assignedToMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'prayer_assignee_fk' }),
  ],
);

// ── Pastoral cases (confidential) ─────────────────────────────────────────

export const pastoralCases = pgTable(
  'pastoral_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberMemberId: uuid('member_member_id').notNull(),
    assignedPastorMemberId: uuid('assigned_pastor_member_id'),
    title: text('title').notNull(),
    /** counselling | illness | bereavement | discipleship | restoration | other */
    category: text('category').notNull().default('other'),
    /** open | in_progress | closed */
    status: text('status').notNull().default('open'),
    /** Non-confidential one-line summary for lists. */
    summary: text('summary'),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    index('pastoral_cases_tenant_status_idx').on(t.tenantId, t.status),
    unique('pastoral_cases_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.memberMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'pastoral_cases_member_fk' }),
    foreignKey({ columns: [t.assignedPastorMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'pastoral_cases_pastor_fk' }),
  ],
);

/** Counselling notes — AES-256-GCM encrypted content, never plaintext. */
export const pastoralCaseNotes = pgTable(
  'pastoral_case_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').notNull(),
    authorMemberId: uuid('author_member_id'),
    /** base64: iv + authTag + ciphertext (AES-256-GCM). */
    encryptedContent: text('encrypted_content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('pastoral_case_notes_case_idx').on(t.caseId),
    foreignKey({ columns: [t.caseId, t.tenantId], foreignColumns: [pastoralCases.id, pastoralCases.tenantId], name: 'pastoral_case_notes_case_fk' }),
    foreignKey({ columns: [t.authorMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'pastoral_case_notes_author_fk' }),
  ],
);

export const pastoralVisits = pgTable(
  'pastoral_visits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id'),
    memberId: uuid('member_id').notNull(),
    /** home_visit | hospital | phone_call | office */
    visitType: text('visit_type').notNull().default('home_visit'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    notes: text('notes'),
  },
  (t) => [
    index('pastoral_visits_tenant_sched_idx').on(t.tenantId, t.scheduledAt),
    foreignKey({ columns: [t.caseId, t.tenantId], foreignColumns: [pastoralCases.id, pastoralCases.tenantId], name: 'pastoral_visits_case_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'pastoral_visits_member_fk' }),
  ],
);

// ── Welfare ────────────────────────────────────────────────────────────────

export const welfareCases = pgTable(
  'welfare_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id').notNull(),
    /** financial | food | medical | housing | education */
    caseType: text('case_type').notNull().default('financial'),
    /** open | assisted | closed */
    status: text('status').notNull().default('open'),
    description: text('description'),
    requestedAmount: numeric('requested_amount', { precision: 14, scale: 2 }),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    index('welfare_cases_tenant_status_idx').on(t.tenantId, t.status),
    unique('welfare_cases_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'welfare_cases_member_fk' }),
  ],
);

export const welfareAssessments = pgTable(
  'welfare_assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').notNull(),
    assessorMemberId: uuid('assessor_member_id'),
    /** low | medium | high */
    needsLevel: text('needs_level').notNull().default('medium'),
    notes: text('notes'),
    assessedAt: timestamp('assessed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.caseId, t.tenantId], foreignColumns: [welfareCases.id, welfareCases.tenantId], name: 'welfare_assessments_case_fk' }),
    foreignKey({ columns: [t.assessorMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'welfare_assessments_assessor_fk' }),
  ],
);

export const welfareDisbursements = pgTable(
  'welfare_disbursements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    method: text('method').notNull().default('cash'),
    approvedByMemberId: uuid('approved_by_member_id'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.caseId, t.tenantId], foreignColumns: [welfareCases.id, welfareCases.tenantId], name: 'welfare_disbursements_case_fk' }),
    foreignKey({ columns: [t.approvedByMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'welfare_disbursements_approver_fk' }),
  ],
);

// ── Children's ministry & safeguarding (restricted) ───────────────────────

export const children = pgTable(
  'children',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    dateOfBirth: date('date_of_birth', { mode: 'string' }),
    /** Allergy / medical notes for workers. */
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('children_tenant_idx').on(t.tenantId),
    unique('children_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const childGuardians = pgTable(
  'child_guardians',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    childId: uuid('child_id').notNull(),
    guardianMemberId: uuid('guardian_member_id').notNull(),
    relationship: text('relationship').notNull().default('parent'),
  },
  (t) => [
    uniqueIndex('child_guardians_uq').on(t.childId, t.guardianMemberId),
    foreignKey({ columns: [t.childId, t.tenantId], foreignColumns: [children.id, children.tenantId], name: 'child_guardians_child_fk' }),
    foreignKey({ columns: [t.guardianMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'child_guardians_member_fk' }),
  ],
);

export const authorizedPickups = pgTable(
  'authorized_pickups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    childId: uuid('child_id').notNull(),
    /** Either a linked member or a named contact. */
    pickupMemberId: uuid('pickup_member_id'),
    fullName: text('full_name'),
    phone: text('phone'),
    /** pending | verified */
    verificationStatus: text('verification_status').notNull().default('pending'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
  },
  (t) => [
    unique('authorized_pickups_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.childId, t.tenantId], foreignColumns: [children.id, children.tenantId], name: 'authorized_pickups_child_fk' }),
    foreignKey({ columns: [t.pickupMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'authorized_pickups_member_fk' }),
  ],
);

export const classrooms = pgTable(
  'classrooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    name: text('name').notNull(),
    ageRange: text('age_range'),
    capacity: integer('capacity'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('classrooms_tenant_name_uq').on(t.tenantId, t.name),
    unique('classrooms_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.branchId, t.tenantId], foreignColumns: [branches.id, branches.tenantId], name: 'classrooms_branch_fk' }),
  ],
);

export const classroomAssignments = pgTable(
  'classroom_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    childId: uuid('child_id').notNull(),
    classroomId: uuid('classroom_id').notNull(),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('classroom_assignments_uq').on(t.childId, t.classroomId),
    foreignKey({ columns: [t.childId, t.tenantId], foreignColumns: [children.id, children.tenantId], name: 'classroom_assignments_child_fk' }),
    foreignKey({ columns: [t.classroomId, t.tenantId], foreignColumns: [classrooms.id, classrooms.tenantId], name: 'classroom_assignments_classroom_fk' }),
  ],
);

export const childCheckins = pgTable(
  'child_checkins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    childId: uuid('child_id').notNull(),
    classroomId: uuid('classroom_id'),
    sessionId: uuid('session_id'),
    checkinDate: date('checkin_date', { mode: 'string' }).notNull(),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }).notNull().defaultNow(),
    checkedOutAt: timestamp('checked_out_at', { withTimezone: true }),
    /** Verified guardian/authorized person name at pickup. */
    releasedTo: text('released_to'),
    /** Staff user who performed the release (audit: who opened the door). */
    releasedByUserId: uuid('released_by_user_id'),
    /** authorized_pickup | guardian | pickup_code | override | null (still checked in). */
    releaseVerification: text('release_verification'),
    /** Matched authorized_pickups row when verification = authorized_pickup. */
    authorizedPickupId: uuid('authorized_pickup_id'),
    /**
     * Secure check-out (one-time code): SHA-256 of `${id}:${code}`, set at
     * check-in, CLEARED on release (single use). The plaintext code is
     * returned exactly once, at check-in, to hand to the guardian.
     */
    pickupCodeHash: text('pickup_code_hash'),
    pickupCodeExpiresAt: timestamp('pickup_code_expires_at', { withTimezone: true }),
    /** Wrong-code attempts; the code locks after PICKUP_CODE_MAX_ATTEMPTS. */
    pickupCodeAttempts: integer('pickup_code_attempts').notNull().default(0),
  },
  (t) => [
    index('child_checkins_date_idx').on(t.tenantId, t.checkinDate),
    foreignKey({ columns: [t.childId, t.tenantId], foreignColumns: [children.id, children.tenantId], name: 'child_checkins_child_fk' }),
    foreignKey({ columns: [t.classroomId, t.tenantId], foreignColumns: [classrooms.id, classrooms.tenantId], name: 'child_checkins_classroom_fk' }),
    foreignKey({ columns: [t.sessionId, t.tenantId], foreignColumns: [attendanceSessions.id, attendanceSessions.tenantId], name: 'child_checkins_session_fk' }),
    foreignKey({ columns: [t.authorizedPickupId, t.tenantId], foreignColumns: [authorizedPickups.id, authorizedPickups.tenantId], name: 'child_checkins_pickup_fk' }),
  ],
);

/** Safeguarding incidents — separate permission, encrypted descriptions. */
export const safeguardingIncidents = pgTable(
  'safeguarding_incidents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    childId: uuid('child_id'),
    reportedByMemberId: uuid('reported_by_member_id'),
    /** low | medium | high | critical */
    severity: text('severity').notNull().default('medium'),
    /** reported | investigating | resolved */
    status: text('status').notNull().default('reported'),
    /** Encrypted incident description (AES-256-GCM). */
    encryptedDescription: text('encrypted_description').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('safeguarding_incidents_tenant_status_idx').on(t.tenantId, t.status),
    foreignKey({ columns: [t.childId, t.tenantId], foreignColumns: [children.id, children.tenantId], name: 'safeguarding_child_fk' }),
    foreignKey({ columns: [t.reportedByMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'safeguarding_reporter_fk' }),
  ],
);

export const childMediaConsents = pgTable(
  'child_media_consents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    childId: uuid('child_id').notNull(),
    guardianMemberId: uuid('guardian_member_id'),
    /** granted | denied | pending */
    consentStatus: text('consent_status').notNull().default('pending'),
    notes: text('notes'),
    grantedAt: timestamp('granted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('child_media_consents_uq').on(t.childId),
    foreignKey({ columns: [t.childId, t.tenantId], foreignColumns: [children.id, children.tenantId], name: 'child_media_consents_child_fk' }),
    foreignKey({ columns: [t.guardianMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'child_media_consents_guardian_fk' }),
  ],
);
