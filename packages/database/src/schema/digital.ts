/**
 * Digital ministry domain: sermons & media, discipleship (reading plans and
 * courses), communication (announcements, campaigns, notifications) and the
 * PostgreSQL-backed job queue.
 *
 * Storage: media assets live behind a storage interface; keys are
 * tenant-prefixed so file storage is tenant-isolated. The local filesystem
 * driver is the default; an S3-compatible driver can be added per
 * deployment.
 */
import {
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './platform';
import { branches, members, services } from './people';

// ── Sermons & media ───────────────────────────────────────────────────────

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Tenant-prefixed storage key — isolation in the object store. */
    storageKey: text('storage_key').notNull(),
    /** audio | video | image | document */
    mediaType: text('media_type').notNull(),
    title: text('title').notNull(),
    mimeType: text('mime_type'),
    sizeBytes: integer('size_bytes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('media_assets_id_tenant_uq').on(t.id, t.tenantId),
    index('media_assets_tenant_idx').on(t.tenantId),
  ],
);

export const sermonSeries = pgTable(
  'sermon_series',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sermon_series_tenant_title_uq').on(t.tenantId, t.title),
    unique('sermon_series_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const sermons = pgTable(
  'sermons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    seriesId: uuid('series_id'),
    title: text('title').notNull(),
    description: text('description'),
    speakerMemberId: uuid('speaker_member_id'),
    scriptureRef: text('scripture_ref'),
    preachedAt: timestamp('preached_at', { withTimezone: true }).notNull(),
    audioMediaId: uuid('audio_media_id'),
    videoUrl: text('video_url'),
    /** draft | published */
    status: text('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    durationSeconds: integer('duration_seconds'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sermons_tenant_date_idx').on(t.tenantId, t.preachedAt),
    foreignKey({ columns: [t.seriesId, t.tenantId], foreignColumns: [sermonSeries.id, sermonSeries.tenantId], name: 'sermons_series_fk' }),
    foreignKey({ columns: [t.speakerMemberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'sermons_speaker_fk' }),
    foreignKey({ columns: [t.audioMediaId, t.tenantId], foreignColumns: [mediaAssets.id, mediaAssets.tenantId], name: 'sermons_audio_fk' }),
  ],
);

// ── Discipleship ──────────────────────────────────────────────────────────

export const bibleReadingPlans = pgTable(
  'bible_reading_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    source: text('source'),
    durationDays: integer('duration_days').notNull().default(30),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reading_plans_tenant_title_uq').on(t.tenantId, t.title),
    unique('reading_plans_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const memberReadingProgress = pgTable(
  'member_reading_progress',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id').notNull(),
    planId: uuid('plan_id').notNull(),
    dayNumber: integer('day_number').notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reading_progress_uq').on(t.memberId, t.planId, t.dayNumber),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'reading_progress_member_fk' }),
    foreignKey({ columns: [t.planId, t.tenantId], foreignColumns: [bibleReadingPlans.id, bibleReadingPlans.tenantId], name: 'reading_progress_plan_fk' }),
  ],
);

export const courses = pgTable(
  'courses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    /** draft | published */
    status: text('status').notNull().default('published'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('courses_tenant_title_uq').on(t.tenantId, t.title),
    unique('courses_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const courseModules = pgTable(
  'course_modules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').notNull(),
    title: text('title').notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    unique('course_modules_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.courseId, t.tenantId], foreignColumns: [courses.id, courses.tenantId], name: 'course_modules_course_fk' }),
  ],
);

export const lessons = pgTable(
  'lessons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    moduleId: uuid('module_id').notNull(),
    title: text('title').notNull(),
    content: text('content'),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    unique('lessons_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.moduleId, t.tenantId], foreignColumns: [courseModules.id, courseModules.tenantId], name: 'lessons_module_fk' }),
  ],
);

export const enrollments = pgTable(
  'enrollments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id').notNull(),
    memberId: uuid('member_id').notNull(),
    /** active | completed */
    status: text('status').notNull().default('active'),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('enrollments_uq').on(t.courseId, t.memberId),
    unique('enrollments_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.courseId, t.tenantId], foreignColumns: [courses.id, courses.tenantId], name: 'enrollments_course_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'enrollments_member_fk' }),
  ],
);

export const lessonProgress = pgTable(
  'lesson_progress',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    enrollmentId: uuid('enrollment_id').notNull(),
    lessonId: uuid('lesson_id').notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('lesson_progress_uq').on(t.enrollmentId, t.lessonId),
    unique('lesson_progress_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.enrollmentId, t.tenantId], foreignColumns: [enrollments.id, enrollments.tenantId], name: 'lesson_progress_enrollment_fk' }),
    foreignKey({ columns: [t.lessonId, t.tenantId], foreignColumns: [lessons.id, lessons.tenantId], name: 'lesson_progress_lesson_fk' }),
  ],
);

// ── Communication ─────────────────────────────────────────────────────────

export const announcements = pgTable(
  'announcements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** all | members | leaders */
    audience: text('audience').notNull().default('all'),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (t) => [index('announcements_tenant_published_idx').on(t.tenantId, t.publishedAt)],
);

export const messageCampaigns = pgTable(
  'message_campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** in_app | email | sms (email/sms record intent; delivery adapter pending) */
    channel: text('channel').notNull().default('in_app'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** draft | queued | sending | sent | failed */
    status: text('status').notNull().default('draft'),
    recipientCount: integer('recipient_count').notNull().default(0),
    sentCount: integer('sent_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    index('message_campaigns_tenant_idx').on(t.tenantId),
    unique('message_campaigns_id_tenant_uq').on(t.id, t.tenantId),
  ],
);

export const messageRecipients = pgTable(
  'message_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    campaignId: uuid('campaign_id').notNull(),
    memberId: uuid('member_id'),
    deliveryStatus: text('delivery_status').notNull().default('pending'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    index('message_recipients_campaign_idx').on(t.campaignId),
    foreignKey({ columns: [t.campaignId, t.tenantId], foreignColumns: [messageCampaigns.id, messageCampaigns.tenantId], name: 'message_recipients_campaign_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'message_recipients_member_fk' }),
  ],
);

/** In-app notifications (member app + staff portals). */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id'),
    type: text('type').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notifications_member_idx').on(t.memberId, t.readAt)],
);

// ── Job queue (PostgreSQL SKIP LOCKED) ────────────────────────────────────

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    queue: text('queue').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    /** queued | processing | done | failed */
    status: text('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    runAt: timestamp('run_at', { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('jobs_queue_status_idx').on(t.queue, t.status, t.runAt)],
);

// ── Worship planning ──────────────────────────────────────────────────────

/** Song library shared across all service planning. */
export const worshipSongs = pgTable(
  'worship_songs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    author: text('author'),
    theme: text('theme'),
    /** Key the song is usually played in, e.g. "D". */
    usualKey: text('usual_key'),
    lyricsPreview: text('lyrics_preview'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('worship_songs_tenant_title_uq').on(t.tenantId, t.title),
    unique('worship_songs_id_tenant_uq').on(t.id, t.tenantId),
    index('worship_songs_tenant_idx').on(t.tenantId),
  ],
);

/** A service plan: date + ordered song list + team assignments. */
export const worshipPlans = pgTable(
  'worship_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    serviceId: uuid('service_id'),
    title: text('title').notNull(),
    planDate: date('plan_date').notNull(),
    /** draft | ready | completed */
    status: text('status').notNull().default('draft'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('worship_plans_tenant_date_idx').on(t.tenantId, t.planDate),
    unique('worship_plans_id_tenant_uq').on(t.id, t.tenantId),
    foreignKey({ columns: [t.branchId, t.tenantId], foreignColumns: [branches.id, branches.tenantId], name: 'worship_plans_branch_fk' }),
    foreignKey({ columns: [t.serviceId, t.tenantId], foreignColumns: [services.id, services.tenantId], name: 'worship_plans_service_fk' }),
  ],
);

export const worshipPlanSongs = pgTable(
  'worship_plan_songs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id').notNull(),
    songId: uuid('song_id').notNull(),
    position: integer('position').notNull().default(0),
    /** Transposition key for this plan, e.g. "E". */
    songKey: text('song_key'),
    notes: text('notes'),
  },
  (t) => [
    unique('worship_plan_songs_id_tenant_uq').on(t.id, t.tenantId),
    index('worship_plan_songs_plan_idx').on(t.planId),
    foreignKey({ columns: [t.planId, t.tenantId], foreignColumns: [worshipPlans.id, worshipPlans.tenantId], name: 'worship_plan_songs_plan_fk' }),
    foreignKey({ columns: [t.songId, t.tenantId], foreignColumns: [worshipSongs.id, worshipSongs.tenantId], name: 'worship_plan_songs_song_fk' }),
  ],
);

/** Team assignment for a plan (worship leader, vocalist, instruments, media…). */
export const worshipPlanTeam = pgTable(
  'worship_plan_team',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id').notNull(),
    memberId: uuid('member_id').notNull(),
    role: text('role').notNull(),
    notes: text('notes'),
  },
  (t) => [
    unique('worship_plan_team_id_tenant_uq').on(t.id, t.tenantId),
    index('worship_plan_team_plan_idx').on(t.planId),
    foreignKey({ columns: [t.planId, t.tenantId], foreignColumns: [worshipPlans.id, worshipPlans.tenantId], name: 'worship_plan_team_plan_fk' }),
    foreignKey({ columns: [t.memberId, t.tenantId], foreignColumns: [members.id, members.tenantId], name: 'worship_plan_team_member_fk' }),
  ],
);

