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
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './platform';
import { branches, members, services } from './people';

// ── Families ───────────────────────────────────────────────────────────────

export const families = pgTable(
  'families',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    familyName: text('family_name').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('families_tenant_idx').on(t.tenantId),
    uniqueIndex('families_tenant_name_uq').on(t.tenantId, t.familyName),
    unique('families_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const familyMembers = pgTable(
  'family_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    memberId: uuid('member_id').notNull(),
    /** head | spouse | child | other */
    relationship: text('relationship').notNull().default('other'),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('family_members_uq').on(t.familyId, t.memberId),
    index('family_members_member_idx').on(t.memberId),
    foreignKey({ columns: [t.familyId, t.tenantId], foreignColumns: [families.id, families.tenantId], name: 'family_members_family_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'family_members_member_fk' }),
  ],
);

/** Membership timeline events (joined, baptized, transferred, dedicated…). */
export const membershipEvents = pgTable(
  'membership_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id').notNull(),
    eventType: text('event_type').notNull(),
    eventDate: date('event_date', { mode: 'string' }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('membership_events_member_idx').on(t.memberId),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'membership_events_member_fk' }),
  ],
);

// ── Visitors & follow-up ──────────────────────────────────────────────────

export const visitorRecords = pgTable(
  'visitor_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id').notNull(),
    visitDate: date('visit_date', { mode: 'string' }).notNull(),
    serviceId: uuid('service_id'),
    /** how they found us: invitation, event, online, walk_in … */
    source: text('source'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('visitor_records_member_idx').on(t.memberId),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'visitor_records_member_fk' }),
    foreignKey({ columns: [t.serviceId, t.tenantId], foreignColumns: [services.id, services.tenantId], name: 'visitor_records_service_fk' }),
  ],
);

export const visitorFollowups = pgTable(
  'visitor_followups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    visitorMemberId: uuid('visitor_member_id').notNull(),
    assignedToMemberId: uuid('assigned_to_member_id'),
    /** pending | completed | cancelled */
    status: text('status').notNull().default('pending'),
    dueAt: date('due_at', { mode: 'string' }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('visitor_followups_status_idx').on(t.tenantId, t.status),
    unique('visitor_followups_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.visitorMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'visitor_followups_visitor_fk' }),
    foreignKey({ columns: [t.assignedToMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'visitor_followups_assignee_fk' }),
  ],
);

export const followupActivities = pgTable(
  'followup_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    followupId: uuid('followup_id').notNull(),
    activityType: text('activity_type').notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('followup_activities_followup_idx').on(t.followupId),
    foreignKey({ columns: [t.followupId, t.tenantId], foreignColumns: [visitorFollowups.id, visitorFollowups.tenantId], name: 'followup_activities_fk' }),
  ],
);

// ── Ministries ─────────────────────────────────────────────────────────────

export const ministries = pgTable(
  'ministries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category'),
    leaderMemberId: uuid('leader_member_id'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ministries_tenant_name_uq').on(t.tenantId, t.name),
    unique('ministries_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.branchId, t.tenantId], foreignColumns: [branches.id, branches.tenantId], name: 'ministries_branch_fk' }),
    foreignKey({ columns: [t.leaderMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'ministries_leader_fk' }),
  ],
);

export const ministryMembers = pgTable(
  'ministry_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    ministryId: uuid('ministry_id').notNull(),
    memberId: uuid('member_id').notNull(),
    /** member | leader | assistant */
    role: text('role').notNull().default('member'),
    status: text('status').notNull().default('active'),
    joinedAt: date('joined_at', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ministry_members_uq').on(t.ministryId, t.memberId),
    index('ministry_members_member_idx').on(t.memberId),
    foreignKey({ columns: [t.ministryId, t.tenantId], foreignColumns: [ministries.id, ministries.tenantId], name: 'ministry_members_ministry_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'ministry_members_member_fk' }),
  ],
);

// ── Small groups ───────────────────────────────────────────────────────────

export const smallGroups = pgTable(
  'small_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    name: text('name').notNull(),
    description: text('description'),
    leaderMemberId: uuid('leader_member_id'),
    meetingDay: integer('meeting_day'),
    meetingTime: text('meeting_time'),
    location: text('location'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('small_groups_tenant_name_uq').on(t.tenantId, t.name),
    unique('small_groups_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.branchId, t.tenantId], foreignColumns: [branches.id, branches.tenantId], name: 'small_groups_branch_fk' }),
    foreignKey({ columns: [t.leaderMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'small_groups_leader_fk' }),
  ],
);

export const groupMembers = pgTable(
  'group_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id').notNull(),
    memberId: uuid('member_id').notNull(),
    joinedAt: date('joined_at', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('group_members_uq').on(t.groupId, t.memberId),
    index('group_members_member_idx').on(t.memberId),
    foreignKey({ columns: [t.groupId, t.tenantId], foreignColumns: [smallGroups.id, smallGroups.tenantId], name: 'group_members_group_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'group_members_member_fk' }),
  ],
);

// ── Events & registrations ────────────────────────────────────────────────

export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    title: text('title').notNull(),
    description: text('description'),
    category: text('category').notNull().default('general'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    location: text('location'),
    /** draft | published | cancelled | completed */
    status: text('status').notNull().default('published'),
    isPublic: boolean('is_public').notNull().default(true),
    capacity: integer('capacity'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('events_tenant_starts_idx').on(t.tenantId, t.startsAt),
    unique('events_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.branchId, t.tenantId], foreignColumns: [branches.id, branches.tenantId], name: 'events_branch_fk' }),
  ],
);

export const eventRegistrations = pgTable(
  'event_registrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    memberId: uuid('member_id').notNull(),
    /** registered | cancelled | attended */
    status: text('status').notNull().default('registered'),
    notes: text('notes'),
    registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('event_registrations_uq').on(t.eventId, t.memberId),
    index('event_registrations_member_idx').on(t.memberId),
    foreignKey({ columns: [t.eventId, t.tenantId], foreignColumns: [events.id, events.tenantId], name: 'event_registrations_event_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'event_registrations_member_fk' }),
  ],
);

// ── Volunteers ─────────────────────────────────────────────────────────────

export const volunteers = pgTable(
  'volunteers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id').notNull(),
    ministryId: uuid('ministry_id'),
    /** active | paused | retired */
    status: text('status').notNull().default('active'),
    skills: text('skills').array(),
    notes: text('notes'),
    joinedAt: date('joined_at', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('volunteers_member_uq').on(t.tenantId, t.memberId),
    unique('volunteers_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'volunteers_member_fk' }),
    foreignKey({ columns: [t.ministryId, t.tenantId], foreignColumns: [ministries.id, ministries.tenantId], name: 'volunteers_ministry_fk' }),
  ],
);

export const volunteerShifts = pgTable(
  'volunteer_shifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    name: text('name').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    capacity: integer('capacity'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('volunteer_shifts_event_idx').on(t.eventId),
    unique('volunteer_shifts_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.eventId, t.tenantId], foreignColumns: [events.id, events.tenantId], name: 'volunteer_shifts_event_fk' }),
  ],
);

export const volunteerAssignments = pgTable(
  'volunteer_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id').notNull(),
    volunteerId: uuid('volunteer_id').notNull(),
    /** assigned | confirmed | declined */
    status: text('status').notNull().default('assigned'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('volunteer_assignments_uq').on(t.shiftId, t.volunteerId),
    foreignKey({ columns: [t.shiftId, t.tenantId], foreignColumns: [volunteerShifts.id, volunteerShifts.tenantId], name: 'volunteer_assignments_shift_fk' }),
    foreignKey({ columns: [t.volunteerId, t.tenantId], foreignColumns: [volunteers.id, volunteers.tenantId], name: 'volunteer_assignments_volunteer_fk' }),
  ],
);

// ── Attendance ─────────────────────────────────────────────────────────────

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id').notNull(),
    sessionDate: date('session_date', { mode: 'string' }).notNull(),
    /** open | closed */
    status: text('status').notNull().default('open'),
    recordedByMemberId: uuid('recorded_by_member_id'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('attendance_sessions_uq').on(t.serviceId, t.sessionDate),
    index('attendance_sessions_date_idx').on(t.tenantId, t.sessionDate),
    unique('attendance_sessions_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.serviceId, t.tenantId], foreignColumns: [services.id, services.tenantId], name: 'attendance_sessions_service_fk' }),
    foreignKey({ columns: [t.recordedByMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'attendance_sessions_recorder_fk' }),
  ],
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').notNull(),
    memberId: uuid('member_id').notNull(),
    /** manual | self_checkin | device */
    checkinMethod: text('checkin_method').notNull().default('manual'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('attendance_records_uq').on(t.sessionId, t.memberId),
    index('attendance_records_member_idx').on(t.memberId),
    foreignKey({ columns: [t.sessionId, t.tenantId], foreignColumns: [attendanceSessions.id, attendanceSessions.tenantId], name: 'attendance_records_session_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'attendance_records_member_fk' }),
  ],
);

/** Counts for attendees who are not linked member records (men, women, children, visitors). */
export const attendanceHeadcounts = pgTable(
  'attendance_headcounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').notNull(),
    category: text('category').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [
    uniqueIndex('attendance_headcounts_uq').on(t.sessionId, t.category),
    foreignKey({ columns: [t.sessionId, t.tenantId], foreignColumns: [attendanceSessions.id, attendanceSessions.tenantId], name: 'attendance_headcounts_session_fk' }),
  ],
);
