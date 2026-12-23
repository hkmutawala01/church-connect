"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attendanceHeadcounts = exports.attendanceRecords = exports.attendanceSessions = exports.volunteerAssignments = exports.volunteerShifts = exports.volunteers = exports.eventRegistrations = exports.events = exports.groupMembers = exports.smallGroups = exports.ministryMembers = exports.ministries = exports.followupActivities = exports.visitorFollowups = exports.visitorRecords = exports.membershipEvents = exports.familyMembers = exports.families = void 0;
/**
 * Church operations domain: families, visitor follow-up, ministries, small
 * groups, events, volunteers and attendance.
 *
 * Conventions (identical to the people domain):
 * - every table carries tenant_id and is protected by the standard
 *   tenant-isolation RLS policy (see policies/0003_operations_rls.sql);
 * - references between tenant-owned tables use composite foreign keys
 *   (id, tenant_id) so cross-tenant references are impossible;
 * - money-free domain; all timestamps are timestamptz.
 */
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
const people_1 = require("./people");
// ── Families ───────────────────────────────────────────────────────────────
exports.families = (0, pg_core_1.pgTable)('families', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    familyName: (0, pg_core_1.text)('family_name').notNull(),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('families_tenant_idx').on(t.tenantId),
    (0, pg_core_1.uniqueIndex)('families_tenant_name_uq').on(t.tenantId, t.familyName),
    (0, pg_core_1.unique)('families_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.familyMembers = (0, pg_core_1.pgTable)('family_members', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    familyId: (0, pg_core_1.uuid)('family_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** head | spouse | child | other */
    relationship: (0, pg_core_1.text)('relationship').notNull().default('other'),
    isPrimary: (0, pg_core_1.boolean)('is_primary').notNull().default(false),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('family_members_uq').on(t.familyId, t.memberId),
    (0, pg_core_1.index)('family_members_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.familyId, t.tenantId], foreignColumns: [exports.families.id, exports.families.tenantId], name: 'family_members_family_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'family_members_member_fk' }),
]);
/** Membership timeline events (joined, baptized, transferred, dedicated…). */
exports.membershipEvents = (0, pg_core_1.pgTable)('membership_events', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    eventType: (0, pg_core_1.text)('event_type').notNull(),
    eventDate: (0, pg_core_1.date)('event_date', { mode: 'string' }).notNull(),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('membership_events_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'membership_events_member_fk' }),
]);
// ── Visitors & follow-up ──────────────────────────────────────────────────
exports.visitorRecords = (0, pg_core_1.pgTable)('visitor_records', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    visitDate: (0, pg_core_1.date)('visit_date', { mode: 'string' }).notNull(),
    serviceId: (0, pg_core_1.uuid)('service_id'),
    /** how they found us: invitation, event, online, walk_in … */
    source: (0, pg_core_1.text)('source'),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('visitor_records_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'visitor_records_member_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.serviceId, t.tenantId], foreignColumns: [people_1.services.id, people_1.services.tenantId], name: 'visitor_records_service_fk' }),
]);
exports.visitorFollowups = (0, pg_core_1.pgTable)('visitor_followups', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    visitorMemberId: (0, pg_core_1.uuid)('visitor_member_id').notNull(),
    assignedToMemberId: (0, pg_core_1.uuid)('assigned_to_member_id'),
    /** pending | completed | cancelled */
    status: (0, pg_core_1.text)('status').notNull().default('pending'),
    dueAt: (0, pg_core_1.date)('due_at', { mode: 'string' }),
    completedAt: (0, pg_core_1.timestamp)('completed_at', { withTimezone: true }),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('visitor_followups_status_idx').on(t.tenantId, t.status),
    (0, pg_core_1.unique)('visitor_followups_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.visitorMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'visitor_followups_visitor_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.assignedToMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'visitor_followups_assignee_fk' }),
]);
exports.followupActivities = (0, pg_core_1.pgTable)('followup_activities', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    followupId: (0, pg_core_1.uuid)('followup_id').notNull(),
    activityType: (0, pg_core_1.text)('activity_type').notNull(),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('followup_activities_followup_idx').on(t.followupId),
    (0, pg_core_1.foreignKey)({ columns: [t.followupId, t.tenantId], foreignColumns: [exports.visitorFollowups.id, exports.visitorFollowups.tenantId], name: 'followup_activities_fk' }),
]);
// ── Ministries ─────────────────────────────────────────────────────────────
exports.ministries = (0, pg_core_1.pgTable)('ministries', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    name: (0, pg_core_1.text)('name').notNull(),
    description: (0, pg_core_1.text)('description'),
    category: (0, pg_core_1.text)('category'),
    leaderMemberId: (0, pg_core_1.uuid)('leader_member_id'),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('ministries_tenant_name_uq').on(t.tenantId, t.name),
    (0, pg_core_1.unique)('ministries_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.branchId, t.tenantId], foreignColumns: [people_1.branches.id, people_1.branches.tenantId], name: 'ministries_branch_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.leaderMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'ministries_leader_fk' }),
]);
exports.ministryMembers = (0, pg_core_1.pgTable)('ministry_members', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    ministryId: (0, pg_core_1.uuid)('ministry_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** member | leader | assistant */
    role: (0, pg_core_1.text)('role').notNull().default('member'),
    status: (0, pg_core_1.text)('status').notNull().default('active'),
    joinedAt: (0, pg_core_1.date)('joined_at', { mode: 'string' }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('ministry_members_uq').on(t.ministryId, t.memberId),
    (0, pg_core_1.index)('ministry_members_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.ministryId, t.tenantId], foreignColumns: [exports.ministries.id, exports.ministries.tenantId], name: 'ministry_members_ministry_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'ministry_members_member_fk' }),
]);
// ── Small groups ───────────────────────────────────────────────────────────
exports.smallGroups = (0, pg_core_1.pgTable)('small_groups', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    name: (0, pg_core_1.text)('name').notNull(),
    description: (0, pg_core_1.text)('description'),
    leaderMemberId: (0, pg_core_1.uuid)('leader_member_id'),
    meetingDay: (0, pg_core_1.integer)('meeting_day'),
    meetingTime: (0, pg_core_1.text)('meeting_time'),
    location: (0, pg_core_1.text)('location'),
    isActive: (0, pg_core_1.boolean)('is_active').notNull().default(true),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('small_groups_tenant_name_uq').on(t.tenantId, t.name),
    (0, pg_core_1.unique)('small_groups_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.branchId, t.tenantId], foreignColumns: [people_1.branches.id, people_1.branches.tenantId], name: 'small_groups_branch_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.leaderMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'small_groups_leader_fk' }),
]);
exports.groupMembers = (0, pg_core_1.pgTable)('group_members', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    groupId: (0, pg_core_1.uuid)('group_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    joinedAt: (0, pg_core_1.date)('joined_at', { mode: 'string' }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('group_members_uq').on(t.groupId, t.memberId),
    (0, pg_core_1.index)('group_members_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.groupId, t.tenantId], foreignColumns: [exports.smallGroups.id, exports.smallGroups.tenantId], name: 'group_members_group_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'group_members_member_fk' }),
]);
// ── Events & registrations ────────────────────────────────────────────────
exports.events = (0, pg_core_1.pgTable)('events', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    title: (0, pg_core_1.text)('title').notNull(),
    description: (0, pg_core_1.text)('description'),
    category: (0, pg_core_1.text)('category').notNull().default('general'),
    startsAt: (0, pg_core_1.timestamp)('starts_at', { withTimezone: true }).notNull(),
    endsAt: (0, pg_core_1.timestamp)('ends_at', { withTimezone: true }),
    location: (0, pg_core_1.text)('location'),
    /** draft | published | cancelled | completed */
    status: (0, pg_core_1.text)('status').notNull().default('published'),
    isPublic: (0, pg_core_1.boolean)('is_public').notNull().default(true),
    capacity: (0, pg_core_1.integer)('capacity'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('events_tenant_starts_idx').on(t.tenantId, t.startsAt),
    (0, pg_core_1.unique)('events_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.branchId, t.tenantId], foreignColumns: [people_1.branches.id, people_1.branches.tenantId], name: 'events_branch_fk' }),
]);
exports.eventRegistrations = (0, pg_core_1.pgTable)('event_registrations', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    eventId: (0, pg_core_1.uuid)('event_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** registered | cancelled | attended */
    status: (0, pg_core_1.text)('status').notNull().default('registered'),
    notes: (0, pg_core_1.text)('notes'),
    registeredAt: (0, pg_core_1.timestamp)('registered_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('event_registrations_uq').on(t.eventId, t.memberId),
    (0, pg_core_1.index)('event_registrations_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.eventId, t.tenantId], foreignColumns: [exports.events.id, exports.events.tenantId], name: 'event_registrations_event_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'event_registrations_member_fk' }),
]);
// ── Volunteers ─────────────────────────────────────────────────────────────
exports.volunteers = (0, pg_core_1.pgTable)('volunteers', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    ministryId: (0, pg_core_1.uuid)('ministry_id'),
    /** active | paused | retired */
    status: (0, pg_core_1.text)('status').notNull().default('active'),
    skills: (0, pg_core_1.text)('skills').array(),
    notes: (0, pg_core_1.text)('notes'),
    joinedAt: (0, pg_core_1.date)('joined_at', { mode: 'string' }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('volunteers_member_uq').on(t.tenantId, t.memberId),
    (0, pg_core_1.unique)('volunteers_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'volunteers_member_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.ministryId, t.tenantId], foreignColumns: [exports.ministries.id, exports.ministries.tenantId], name: 'volunteers_ministry_fk' }),
]);
exports.volunteerShifts = (0, pg_core_1.pgTable)('volunteer_shifts', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    eventId: (0, pg_core_1.uuid)('event_id').notNull(),
    name: (0, pg_core_1.text)('name').notNull(),
    startsAt: (0, pg_core_1.timestamp)('starts_at', { withTimezone: true }).notNull(),
    endsAt: (0, pg_core_1.timestamp)('ends_at', { withTimezone: true }),
    capacity: (0, pg_core_1.integer)('capacity'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('volunteer_shifts_event_idx').on(t.eventId),
    (0, pg_core_1.unique)('volunteer_shifts_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.eventId, t.tenantId], foreignColumns: [exports.events.id, exports.events.tenantId], name: 'volunteer_shifts_event_fk' }),
]);
exports.volunteerAssignments = (0, pg_core_1.pgTable)('volunteer_assignments', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    shiftId: (0, pg_core_1.uuid)('shift_id').notNull(),
    volunteerId: (0, pg_core_1.uuid)('volunteer_id').notNull(),
    /** assigned | confirmed | declined */
    status: (0, pg_core_1.text)('status').notNull().default('assigned'),
    assignedAt: (0, pg_core_1.timestamp)('assigned_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('volunteer_assignments_uq').on(t.shiftId, t.volunteerId),
    (0, pg_core_1.foreignKey)({ columns: [t.shiftId, t.tenantId], foreignColumns: [exports.volunteerShifts.id, exports.volunteerShifts.tenantId], name: 'volunteer_assignments_shift_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.volunteerId, t.tenantId], foreignColumns: [exports.volunteers.id, exports.volunteers.tenantId], name: 'volunteer_assignments_volunteer_fk' }),
]);
// ── Attendance ─────────────────────────────────────────────────────────────
exports.attendanceSessions = (0, pg_core_1.pgTable)('attendance_sessions', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    serviceId: (0, pg_core_1.uuid)('service_id').notNull(),
    sessionDate: (0, pg_core_1.date)('session_date', { mode: 'string' }).notNull(),
    /** open | closed */
    status: (0, pg_core_1.text)('status').notNull().default('open'),
    recordedByMemberId: (0, pg_core_1.uuid)('recorded_by_member_id'),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('attendance_sessions_uq').on(t.serviceId, t.sessionDate),
    (0, pg_core_1.index)('attendance_sessions_date_idx').on(t.tenantId, t.sessionDate),
    (0, pg_core_1.unique)('attendance_sessions_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.serviceId, t.tenantId], foreignColumns: [people_1.services.id, people_1.services.tenantId], name: 'attendance_sessions_service_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.recordedByMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'attendance_sessions_recorder_fk' }),
]);
exports.attendanceRecords = (0, pg_core_1.pgTable)('attendance_records', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    sessionId: (0, pg_core_1.uuid)('session_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** manual | self_checkin | device */
    checkinMethod: (0, pg_core_1.text)('checkin_method').notNull().default('manual'),
    recordedAt: (0, pg_core_1.timestamp)('recorded_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('attendance_records_uq').on(t.sessionId, t.memberId),
    (0, pg_core_1.index)('attendance_records_member_idx').on(t.memberId),
    (0, pg_core_1.foreignKey)({ columns: [t.sessionId, t.tenantId], foreignColumns: [exports.attendanceSessions.id, exports.attendanceSessions.tenantId], name: 'attendance_records_session_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'attendance_records_member_fk' }),
]);
/** Counts for attendees who are not linked member records (men, women, children, visitors). */
exports.attendanceHeadcounts = (0, pg_core_1.pgTable)('attendance_headcounts', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    sessionId: (0, pg_core_1.uuid)('session_id').notNull(),
    category: (0, pg_core_1.text)('category').notNull(),
    count: (0, pg_core_1.integer)('count').notNull().default(0),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('attendance_headcounts_uq').on(t.sessionId, t.category),
    (0, pg_core_1.foreignKey)({ columns: [t.sessionId, t.tenantId], foreignColumns: [exports.attendanceSessions.id, exports.attendanceSessions.tenantId], name: 'attendance_headcounts_session_fk' }),
]);
