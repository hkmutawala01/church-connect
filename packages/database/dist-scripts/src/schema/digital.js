"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.worshipPlanTeam = exports.worshipPlanSongs = exports.worshipPlans = exports.worshipSongs = exports.jobs = exports.notifications = exports.messageRecipients = exports.messageCampaigns = exports.announcements = exports.lessonProgress = exports.enrollments = exports.lessons = exports.courseModules = exports.courses = exports.memberReadingProgress = exports.bibleReadingPlans = exports.sermons = exports.sermonSeries = exports.mediaAssets = void 0;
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
const pg_core_1 = require("drizzle-orm/pg-core");
const platform_1 = require("./platform");
const people_1 = require("./people");
// ── Sermons & media ───────────────────────────────────────────────────────
exports.mediaAssets = (0, pg_core_1.pgTable)('media_assets', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    /** Tenant-prefixed storage key — isolation in the object store. */
    storageKey: (0, pg_core_1.text)('storage_key').notNull(),
    /** audio | video | image | document */
    mediaType: (0, pg_core_1.text)('media_type').notNull(),
    title: (0, pg_core_1.text)('title').notNull(),
    mimeType: (0, pg_core_1.text)('mime_type'),
    sizeBytes: (0, pg_core_1.integer)('size_bytes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.unique)('media_assets_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('media_assets_tenant_idx').on(t.tenantId),
]);
exports.sermonSeries = (0, pg_core_1.pgTable)('sermon_series', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    title: (0, pg_core_1.text)('title').notNull(),
    description: (0, pg_core_1.text)('description'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('sermon_series_tenant_title_uq').on(t.tenantId, t.title),
    (0, pg_core_1.unique)('sermon_series_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.sermons = (0, pg_core_1.pgTable)('sermons', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    seriesId: (0, pg_core_1.uuid)('series_id'),
    title: (0, pg_core_1.text)('title').notNull(),
    description: (0, pg_core_1.text)('description'),
    speakerMemberId: (0, pg_core_1.uuid)('speaker_member_id'),
    scriptureRef: (0, pg_core_1.text)('scripture_ref'),
    preachedAt: (0, pg_core_1.timestamp)('preached_at', { withTimezone: true }).notNull(),
    audioMediaId: (0, pg_core_1.uuid)('audio_media_id'),
    videoUrl: (0, pg_core_1.text)('video_url'),
    /** draft | published */
    status: (0, pg_core_1.text)('status').notNull().default('draft'),
    publishedAt: (0, pg_core_1.timestamp)('published_at', { withTimezone: true }),
    durationSeconds: (0, pg_core_1.integer)('duration_seconds'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('sermons_tenant_date_idx').on(t.tenantId, t.preachedAt),
    (0, pg_core_1.foreignKey)({ columns: [t.seriesId, t.tenantId], foreignColumns: [exports.sermonSeries.id, exports.sermonSeries.tenantId], name: 'sermons_series_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.speakerMemberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'sermons_speaker_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.audioMediaId, t.tenantId], foreignColumns: [exports.mediaAssets.id, exports.mediaAssets.tenantId], name: 'sermons_audio_fk' }),
]);
// ── Discipleship ──────────────────────────────────────────────────────────
exports.bibleReadingPlans = (0, pg_core_1.pgTable)('bible_reading_plans', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    title: (0, pg_core_1.text)('title').notNull(),
    description: (0, pg_core_1.text)('description'),
    source: (0, pg_core_1.text)('source'),
    durationDays: (0, pg_core_1.integer)('duration_days').notNull().default(30),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('reading_plans_tenant_title_uq').on(t.tenantId, t.title),
    (0, pg_core_1.unique)('reading_plans_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.memberReadingProgress = (0, pg_core_1.pgTable)('member_reading_progress', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    planId: (0, pg_core_1.uuid)('plan_id').notNull(),
    dayNumber: (0, pg_core_1.integer)('day_number').notNull(),
    completedAt: (0, pg_core_1.timestamp)('completed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('reading_progress_uq').on(t.memberId, t.planId, t.dayNumber),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'reading_progress_member_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.planId, t.tenantId], foreignColumns: [exports.bibleReadingPlans.id, exports.bibleReadingPlans.tenantId], name: 'reading_progress_plan_fk' }),
]);
exports.courses = (0, pg_core_1.pgTable)('courses', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    title: (0, pg_core_1.text)('title').notNull(),
    description: (0, pg_core_1.text)('description'),
    /** draft | published */
    status: (0, pg_core_1.text)('status').notNull().default('published'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('courses_tenant_title_uq').on(t.tenantId, t.title),
    (0, pg_core_1.unique)('courses_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.courseModules = (0, pg_core_1.pgTable)('course_modules', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    courseId: (0, pg_core_1.uuid)('course_id').notNull(),
    title: (0, pg_core_1.text)('title').notNull(),
    position: (0, pg_core_1.integer)('position').notNull().default(0),
}, (t) => [
    (0, pg_core_1.unique)('course_modules_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.courseId, t.tenantId], foreignColumns: [exports.courses.id, exports.courses.tenantId], name: 'course_modules_course_fk' }),
]);
exports.lessons = (0, pg_core_1.pgTable)('lessons', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    moduleId: (0, pg_core_1.uuid)('module_id').notNull(),
    title: (0, pg_core_1.text)('title').notNull(),
    content: (0, pg_core_1.text)('content'),
    position: (0, pg_core_1.integer)('position').notNull().default(0),
}, (t) => [
    (0, pg_core_1.unique)('lessons_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.moduleId, t.tenantId], foreignColumns: [exports.courseModules.id, exports.courseModules.tenantId], name: 'lessons_module_fk' }),
]);
exports.enrollments = (0, pg_core_1.pgTable)('enrollments', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    courseId: (0, pg_core_1.uuid)('course_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    /** active | completed */
    status: (0, pg_core_1.text)('status').notNull().default('active'),
    enrolledAt: (0, pg_core_1.timestamp)('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: (0, pg_core_1.timestamp)('completed_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('enrollments_uq').on(t.courseId, t.memberId),
    (0, pg_core_1.unique)('enrollments_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.courseId, t.tenantId], foreignColumns: [exports.courses.id, exports.courses.tenantId], name: 'enrollments_course_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'enrollments_member_fk' }),
]);
exports.lessonProgress = (0, pg_core_1.pgTable)('lesson_progress', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    enrollmentId: (0, pg_core_1.uuid)('enrollment_id').notNull(),
    lessonId: (0, pg_core_1.uuid)('lesson_id').notNull(),
    completedAt: (0, pg_core_1.timestamp)('completed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('lesson_progress_uq').on(t.enrollmentId, t.lessonId),
    (0, pg_core_1.unique)('lesson_progress_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.enrollmentId, t.tenantId], foreignColumns: [exports.enrollments.id, exports.enrollments.tenantId], name: 'lesson_progress_enrollment_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.lessonId, t.tenantId], foreignColumns: [exports.lessons.id, exports.lessons.tenantId], name: 'lesson_progress_lesson_fk' }),
]);
// ── Communication ─────────────────────────────────────────────────────────
exports.announcements = (0, pg_core_1.pgTable)('announcements', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    title: (0, pg_core_1.text)('title').notNull(),
    body: (0, pg_core_1.text)('body').notNull(),
    /** all | members | leaders */
    audience: (0, pg_core_1.text)('audience').notNull().default('all'),
    publishedAt: (0, pg_core_1.timestamp)('published_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: (0, pg_core_1.timestamp)('expires_at', { withTimezone: true }),
}, (t) => [(0, pg_core_1.index)('announcements_tenant_published_idx').on(t.tenantId, t.publishedAt)]);
exports.messageCampaigns = (0, pg_core_1.pgTable)('message_campaigns', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    /** in_app | email | sms (email/sms record intent; delivery adapter pending) */
    channel: (0, pg_core_1.text)('channel').notNull().default('in_app'),
    title: (0, pg_core_1.text)('title').notNull(),
    body: (0, pg_core_1.text)('body').notNull(),
    /** draft | queued | sending | sent | failed */
    status: (0, pg_core_1.text)('status').notNull().default('draft'),
    recipientCount: (0, pg_core_1.integer)('recipient_count').notNull().default(0),
    sentCount: (0, pg_core_1.integer)('sent_count').notNull().default(0),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: (0, pg_core_1.timestamp)('sent_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.index)('message_campaigns_tenant_idx').on(t.tenantId),
    (0, pg_core_1.unique)('message_campaigns_id_tenant_uq').on(t.id, t.tenantId),
]);
exports.messageRecipients = (0, pg_core_1.pgTable)('message_recipients', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    campaignId: (0, pg_core_1.uuid)('campaign_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id'),
    deliveryStatus: (0, pg_core_1.text)('delivery_status').notNull().default('pending'),
    sentAt: (0, pg_core_1.timestamp)('sent_at', { withTimezone: true }),
}, (t) => [
    (0, pg_core_1.index)('message_recipients_campaign_idx').on(t.campaignId),
    (0, pg_core_1.foreignKey)({ columns: [t.campaignId, t.tenantId], foreignColumns: [exports.messageCampaigns.id, exports.messageCampaigns.tenantId], name: 'message_recipients_campaign_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'message_recipients_member_fk' }),
]);
/** In-app notifications (member app + staff portals). */
exports.notifications = (0, pg_core_1.pgTable)('notifications', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    memberId: (0, pg_core_1.uuid)('member_id'),
    type: (0, pg_core_1.text)('type').notNull(),
    title: (0, pg_core_1.text)('title').notNull(),
    body: (0, pg_core_1.text)('body'),
    readAt: (0, pg_core_1.timestamp)('read_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.index)('notifications_member_idx').on(t.memberId, t.readAt)]);
// ── Job queue (PostgreSQL SKIP LOCKED) ────────────────────────────────────
exports.jobs = (0, pg_core_1.pgTable)('jobs', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id').references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    queue: (0, pg_core_1.text)('queue').notNull(),
    payload: (0, pg_core_1.jsonb)('payload').$type().notNull().default({}),
    /** queued | processing | done | failed */
    status: (0, pg_core_1.text)('status').notNull().default('queued'),
    attempts: (0, pg_core_1.integer)('attempts').notNull().default(0),
    runAt: (0, pg_core_1.timestamp)('run_at', { withTimezone: true }).notNull().defaultNow(),
    lockedAt: (0, pg_core_1.timestamp)('locked_at', { withTimezone: true }),
    finishedAt: (0, pg_core_1.timestamp)('finished_at', { withTimezone: true }),
    error: (0, pg_core_1.text)('error'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [(0, pg_core_1.index)('jobs_queue_status_idx').on(t.queue, t.status, t.runAt)]);
// ── Worship planning ──────────────────────────────────────────────────────
/** Song library shared across all service planning. */
exports.worshipSongs = (0, pg_core_1.pgTable)('worship_songs', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    title: (0, pg_core_1.text)('title').notNull(),
    author: (0, pg_core_1.text)('author'),
    theme: (0, pg_core_1.text)('theme'),
    /** Key the song is usually played in, e.g. "D". */
    usualKey: (0, pg_core_1.text)('usual_key'),
    lyricsPreview: (0, pg_core_1.text)('lyrics_preview'),
    lastUsedAt: (0, pg_core_1.timestamp)('last_used_at', { withTimezone: true }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.uniqueIndex)('worship_songs_tenant_title_uq').on(t.tenantId, t.title),
    (0, pg_core_1.unique)('worship_songs_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('worship_songs_tenant_idx').on(t.tenantId),
]);
/** A service plan: date + ordered song list + team assignments. */
exports.worshipPlans = (0, pg_core_1.pgTable)('worship_plans', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    branchId: (0, pg_core_1.uuid)('branch_id'),
    serviceId: (0, pg_core_1.uuid)('service_id'),
    title: (0, pg_core_1.text)('title').notNull(),
    planDate: (0, pg_core_1.date)('plan_date').notNull(),
    /** draft | ready | completed */
    status: (0, pg_core_1.text)('status').notNull().default('draft'),
    notes: (0, pg_core_1.text)('notes'),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
    (0, pg_core_1.index)('worship_plans_tenant_date_idx').on(t.tenantId, t.planDate),
    (0, pg_core_1.unique)('worship_plans_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.foreignKey)({ columns: [t.branchId, t.tenantId], foreignColumns: [people_1.branches.id, people_1.branches.tenantId], name: 'worship_plans_branch_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.serviceId, t.tenantId], foreignColumns: [people_1.services.id, people_1.services.tenantId], name: 'worship_plans_service_fk' }),
]);
exports.worshipPlanSongs = (0, pg_core_1.pgTable)('worship_plan_songs', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    planId: (0, pg_core_1.uuid)('plan_id').notNull(),
    songId: (0, pg_core_1.uuid)('song_id').notNull(),
    position: (0, pg_core_1.integer)('position').notNull().default(0),
    /** Transposition key for this plan, e.g. "E". */
    songKey: (0, pg_core_1.text)('song_key'),
    notes: (0, pg_core_1.text)('notes'),
}, (t) => [
    (0, pg_core_1.unique)('worship_plan_songs_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('worship_plan_songs_plan_idx').on(t.planId),
    (0, pg_core_1.foreignKey)({ columns: [t.planId, t.tenantId], foreignColumns: [exports.worshipPlans.id, exports.worshipPlans.tenantId], name: 'worship_plan_songs_plan_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.songId, t.tenantId], foreignColumns: [exports.worshipSongs.id, exports.worshipSongs.tenantId], name: 'worship_plan_songs_song_fk' }),
]);
/** Team assignment for a plan (worship leader, vocalist, instruments, media…). */
exports.worshipPlanTeam = (0, pg_core_1.pgTable)('worship_plan_team', {
    id: (0, pg_core_1.uuid)('id').primaryKey().defaultRandom(),
    tenantId: (0, pg_core_1.uuid)('tenant_id')
        .notNull()
        .references(() => platform_1.tenants.id, { onDelete: 'cascade' }),
    planId: (0, pg_core_1.uuid)('plan_id').notNull(),
    memberId: (0, pg_core_1.uuid)('member_id').notNull(),
    role: (0, pg_core_1.text)('role').notNull(),
    notes: (0, pg_core_1.text)('notes'),
}, (t) => [
    (0, pg_core_1.unique)('worship_plan_team_id_tenant_uq').on(t.id, t.tenantId),
    (0, pg_core_1.index)('worship_plan_team_plan_idx').on(t.planId),
    (0, pg_core_1.foreignKey)({ columns: [t.planId, t.tenantId], foreignColumns: [exports.worshipPlans.id, exports.worshipPlans.tenantId], name: 'worship_plan_team_plan_fk' }),
    (0, pg_core_1.foreignKey)({ columns: [t.memberId, t.tenantId], foreignColumns: [people_1.members.id, people_1.members.tenantId], name: 'worship_plan_team_member_fk' }),
]);
