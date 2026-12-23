"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.childMediaConsents = exports.safeguardingIncidents = exports.childCheckins = exports.classroomAssignments = exports.classrooms = exports.authorizedPickups = exports.childGuardians = exports.children = exports.welfareDisbursements = exports.welfareAssessments = exports.welfareCases = exports.pastoralVisits = exports.pastoralCaseNotes = exports.pastoralCases = exports.prayerRequests = void 0;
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
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
const people_1 = require("./people");
const operations_1 = require("./operations");
// ── Prayer ─────────────────────────────────────────────────────────────────
exports.prayerRequests = (0, pg_core_1.pgTable)('prayer_requests', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    submittedByMemberId: (0, pg_core_1.uuid)('submitted_by_member_id'),
    title: (0, pg_core_1.text)('title').notNull(),
    content: (0, pg_core_1.text)('content').notNull(),
    /** public | members | pastoral_team */
    visibility: (0, pg_core_1.text)('visibility').notNull().default('members'),
    isAnonymous: (0, pg_core_1.boolean)('is_anonymous').notNull().default(false),
    assignedToMemberId: (0, pg_core_1.uuid)('assigned_to_member_id'),
    /** open | answered | closed */
    status: (0, pg_core_1.text)('status').notNull().default('open'),
    prayedForCount: (0, pg_core_1.integer)('prayed_for_count').notNull().default(0),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('prayer_requests_tenant_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.foreignKey)({ columns: [t.submittedByMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'prayer_submitter_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.assignedToMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'prayer_assignee_fk' }),
]);
// ── Pastoral cases (confidential) ─────────────────────────────────────────
exports.pastoralCases = (0, pg_core_1.pgTable)('pastoral_cases', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberMemberId: (0, pg_core_1.uuid)('member_member_id').notNull(),
    assignedPastorMemberId: (0, pg_core_1.uuid)('assigned_pastor_member_id'),
    title: (0, pg_core_1.text)('title').notNull(),
    /** counselling | illness | bereavement | discipleship | restoration | other */
    category: (0, pg_core_1.text)('category').notNull().default('other'),
    /** open | in_progress | closed */
    status: (0, pg_core_1.text)('status').notNull().default('open'),
    /** Non-confidential one-line summary for lists. */
    summary: (0, pg_core_1.text)('summary'),
    openedAt: (0, pg_core_1.timestamp)('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: (0, pg_core_1.timestamp)('closed_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.index)('pastoral_cases_tenant_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.unique)('pastoral_cases_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.memberMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'pastoral_cases_member_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.assignedPastorMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'pastoral_cases_pastor_fk' }),
]);
/** Counselling notes — AES-256-GCM encrypted content, never plaintext. */
exports.pastoralCaseNotes = (0, pg_core_1.pgTable)('pastoral_case_notes', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    caseId: (0, pg_core_1.uuid)('case_id').notNull(),
    authorMemberId: (0, pg_core_1.uuid)('author_member_id'),
    /** base64: iv + authTag + ciphertext (AES-256-GCM). */
    encryptedContent: (0, pg_core_1.text)('encrypted_content').notNull(),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('pastoral_case_notes_case_idx').on(t.caseId),
    (0, pg_core_1.foreignKey)({ columns: [t.caseId, t.tenantId], foreignColumns: [exports.pastoralCases.id, exports.pastoralCases.tenantId], name: 'pastoral_case_notes_case_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.authorMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'pastoral_case_notes_author_fk' }),
]);
exports.pastoralVisits = (0, pg_core_1.pgTable)('pastoral_visits', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    caseId: (0, pg_core_1.uuid)('case_id'),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** home_visit | hospital | phone_call | office */
    visitType: (0, pg_core_1.text)('visit_type').notNull().default('home_visit'),
    scheduledAt: (0, pg_core_1.timestamp)('scheduled_at', { withTimezone: true }).notNull(),
    completedAt: (0, pg_core_1.timestamp)('completed_at', { withTimezone: true }),
    notes: (0, pg_core_1.text)('notes'),
}, (t) => [
    (0, pg_core_1.index)('pastoral_visits_tenant_sched_idx').on(t.tenantId, t.scheduledAt),
    (0, pg_core_1.foreignKey)({ columns: [t.caseId, t.tenantId], foreignColumns: [exports.pastoralCases.id, exports.pastoralCases.tenantId], name: 'pastoral_visits_case_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'pastoral_visits_member_fk' }),
]);
// ── Welfare ────────────────────────────────────────────────────────────────
exports.welfareCases = (0, pg_core_1.pgTable)('welfare_cases', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** financial | food | medical | housing | education */
    caseType: (0, pg_core_1.text)('case_type').notNull().default('financial'),
    /** open | assisted | closed */
    status: (0, pg_core_1.text)('status').notNull().default('open'),
    description: (0, pg_core_1.text)('description'),
    requestedAmount: (0, pg_core_1.numeric)('requested_amount', { precision: 14, scale: 2 }),
    openedAt: (0, pg_core_1.timestamp)('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: (0, pg_core_1.timestamp)('closed_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.index)('welfare_cases_tenant_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.unique)('welfare_cases_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'welfare_cases_member_fk' }),
]);
exports.welfareAssessments = (0, pg_core_1.pgTable)('welfare_assessments', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    caseId: (0, pg_core_1.uuid)('case_id').notNull(),
    assessorMemberId: (0, pg_core_1.uuid)('assessor_member_id'),
    /** low | medium | high */
    needsLevel: (0, pg_core_1.text)('needs_level').notNull().default('medium'),
    notes: (0, pg_core_1.text)('notes'),
    assessedAt: (0, pg_core_1.timestamp)('assessed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.foreignKey)({ columns: [t.caseId, t.tenantId], foreignColumns: [exports.welfareCases.id, exports.welfareCases.tenantId], name: 'welfare_assessments_case_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.assessorMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'welfare_assessments_assessor_fk' }),
]);
exports.welfareDisbursements = (0, pg_core_1.pgTable)('welfare_disbursements', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    caseId: (0, pg_core_1.uuid)('case_id').notNull(),
    amount: (0, pg_core_1.numeric)('amount', { precision: 14, scale: 2 }).notNull(),
    method: (0, pg_core_1.text)('method').notNull().default('cash'),
    approvedByMemberId: (0, pg_core_1.uuid)('approved_by_member_id'),
    approvedAt: (0, pg_core_1.timestamp)('approved_at', { withTimezone: true }),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.foreignKey)({ columns: [t.caseId, t.tenantId], foreignColumns: [exports.welfareCases.id, exports.welfareCases.tenantId], name: 'welfare_disbursements_case_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.approvedByMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'welfare_disbursements_approver_fk' }),
]);
// ── Children's ministry & safeguarding (restricted) ───────────────────────
exports.children = (0, pg_core_1.pgTable)('children', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    firstName: (0, pg_core_1.text)('first_name').notNull(),
    lastName: (0, pg_core_1.text)('last_name').notNull(),
    dateOfBirth: (0, pg_core_1.date)('date_of_birth', { mode: 'string' }),
    /** Allergy / medical notes for workers. */
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('children_tenant_idx').on(t.tenantId),
    (0, pg_core_1.unique)('children_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.childGuardians = (0, pg_core_1.pgTable)('child_guardians', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    childId: (0, pg_core_1.uuid)('child_id').notNull(),
    guardianMemberId: (0, pg_core_1.uuid)('guardian_member_id').notNull(),
    relationship: (0, pg_core_1.text)('relationship').notNull().default('parent'),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('child_guardians_uq').on(t.childId, t.guardianMemberId),
    (0, pg_core_1.foreignKey)({ columns: [t.childId, t.tenantId], foreignColumns: [exports.children.id, exports.children.tenantId], name: 'child_guardians_child_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.guardianMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'child_guardians_member_fk' }),
]);
exports.authorizedPickups = (0, pg_core_1.pgTable)('authorized_pickups', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    childId: (0, pg_core_1.uuid)('child_id').notNull(),
    /** Either a linked member or a named contact. */
    pickupMemberId: (0, pg_core_1.uuid)('pickup_member_id'),
    fullName: (0, pg_core_1.text)('full_name'),
    phone: (0, pg_core_1.text)('phone'),
    /** pending | verified */
    verificationStatus: (0, pg_core_1.text)('verification_status').notNull().default('pending'),
    verifiedAt: (0, pg_core_1.timestamp)('verified_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.unique)('authorized_pickups_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.childId, t.tenantId], foreignColumns: [exports.children.id, exports.children.tenantId], name: 'authorized_pickups_child_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.pickupMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'authorized_pickups_member_fk' }),
]);
exports.classrooms = (0, pg_core_1.pgTable)('classrooms', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    name: (0, pg_core_1.text)('name').notNull(),
    ageRange: (0, pg_core_1.text)('age_range'),
    capacity: (0, pg_core_1.integer)('capacity'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('classrooms_tenant_name_uq').on(t.tenantId, t.name),
    (0, pg_core_1.unique)('classrooms_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.branchId, t.tenantId], foreignColumns: [people_1.branches.id, people_1.branches.tenantId], name: 'classrooms_branch_fk' }),
]);
exports.classroomAssignments = (0, pg_core_1.pgTable)('classroom_assignments', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    childId: (0, pg_core_1.uuid)('child_id').notNull(),
    classroomId: (0, pg_core_1.uuid)('classroom_id').notNull(),
    assignedAt: (0, pg_core_1.timestamp)('assigned_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('classroom_assignments_uq').on(t.childId, t.classroomId),
    (0, pg_core_1.foreignKey)({ columns: [t.childId, t.tenantId], foreignColumns: [exports.children.id, exports.children.tenantId], name: 'classroom_assignments_child_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.classroomId, t.tenantId], foreignColumns: [exports.classrooms.id, exports.classrooms.tenantId], name: 'classroom_assignments_classroom_fk' }),
]);
exports.childCheckins = (0, pg_core_1.pgTable)('child_checkins', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    childId: (0, pg_core_1.uuid)('child_id').notNull(),
    classroomId: (0, pg_core_1.uuid)('classroom_id'),
    sessionId: (0, pg_core_1.uuid)('session_id'),
    checkinDate: (0, pg_core_1.date)('checkin_date', { mode: 'string' }).notNull(),
    checkedInAt: (0, pg_core_1.timestamp)('checked_in_at', { withTimezone: true }).notNull().defaultNow(),
    checkedOutAt: (0, pg_core_1.timestamp)('checked_out_at', { withTimezone: true }),
    /** Verified guardian/authorized person name at pickup. */
    releasedTo: (0, pg_core_1.text)('released_to'),
    /** Staff user who performed the release (audit: who opened the door). */
    releasedByUserId: (0, pg_core_1.uuid)('released_by_user_id'),
    /** authorized_pickup | guardian | pickup_code | override | null (still checked in). */
    releaseVerification: (0, pg_core_1.text)('release_verification'),
    /** Matched authorized_pickups row when verification = authorized_pickup. */
    authorizedPickupId: (0, pg_core_1.uuid)('authorized_pickup_id'),
    /**
     * Secure check-out (one-time code): SHA-256 of `${id}:${code}`, set at
     * check-in, CLEARED on release (single use). The plaintext code is
     * returned exactly once, at check-in, to hand to the guardian.
     */
    pickupCodeHash: (0, pg_core_1.text)('pickup_code_hash'),
    pickupCodeExpiresAt: (0, pg_core_1.timestamp)('pickup_code_expires_at', { withTimezone: true }),
    /** Wrong-code attempts; the code locks after PICKUP_CODE_MAX_ATTEMPTS. */
    pickupCodeAttempts: (0, pg_core_1.integer)('pickup_code_attempts').notNull().default(0),
}, (t) => [
    (0, pg_core_1.index)('child_checkins_date_idx').on(t.tenantId, t.checkinDate),
    (0, pg_core_1.foreignKey)({ columns: [t.childId, t.tenantId], foreignColumns: [exports.children.id, exports.children.tenantId], name: 'child_checkins_child_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.classroomId, t.tenantId], foreignColumns: [exports.classrooms.id, exports.classrooms.tenantId], name: 'child_checkins_classroom_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.sessionId, t.tenantId], foreignColumns: [operations_1.attendanceSessions.id, operations_1.attendanceSessions.tenantId], name: 'child_checkins_session_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.authorizedPickupId, t.tenantId], foreignColumns: [exports.authorizedPickups.id, exports.authorizedPickups.tenantId], name: 'child_checkins_pickup_fk' }),
]);
/** Safeguarding incidents — separate permission, encrypted descriptions. */
exports.safeguardingIncidents = (0, pg_core_1.pgTable)('safeguarding_incidents', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    childId: (0, pg_core_1.uuid)('child_id'),
    reportedByMemberId: (0, pg_core_1.uuid)('reported_by_member_id'),
    /** low | medium | high | critical */
    severity: (0, pg_core_1.text)('severity').notNull().default('medium'),
    /** reported | investigating | resolved */
    status: (0, pg_core_1.text)('status').notNull().default('reported'),
    /** Encrypted incident description (AES-256-GCM). */
    encryptedDescription: (0, pg_core_1.text)('encrypted_description').notNull(),
    occurredAt: (0, pg_core_1.timestamp)('occurred_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('safeguarding_incidents_tenant_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.foreignKey)({ columns: [t.childId, t.tenantId], foreignColumns: [exports.children.id, exports.children.tenantId], name: 'safeguarding_child_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.reportedByMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'safeguarding_reporter_fk' }),
]);
exports.childMediaConsents = (0, pg_core_1.pgTable)('child_media_consents', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    childId: (0, pg_core_1.uuid)('child_id').notNull(),
    guardianMemberId: (0, pg_core_1.uuid)('guardian_member_id'),
    /** granted | denied | pending */
    consentStatus: (0, pg_core_1.text)('consent_status').notNull().default('pending'),
    notes: (0, pg_core_1.text)('notes'),
    grantedAt: (0, pg_core_1.timestamp)('granted_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('child_media_consents_uq').on(t.childId),
    (0, pg_core_1.foreignKey)({ columns: [t.childId, t.tenantId], foreignColumns: [exports.children.id, exports.children.tenantId], name: 'child_media_consents_child_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.guardianMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'child_media_consents_guardian_fk' }),
]);
