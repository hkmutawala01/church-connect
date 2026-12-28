import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  announcements,
  bibleReadingPlans,
  courseModules,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  members,
  memberReadingProgress,
  messageCampaigns,
  notifications,
  runAsTenant,
  sermonSeries,
  sermons,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { JobService } from './job.service';

/** Digital ministry: sermons, discipleship and communication. */
@Injectable()
export class DigitalService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jobs: JobService,
  ) {}

  // ── Sermons ──────────────────────────────────────────────────────────────

  async listSermons(tenantId: string, userId: string, query: { status?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(sermons.tenantId, tenantId)];
      if (query.status) filters.push(eq(sermons.status, query.status));
      const rows = await tx
        .select({
          id: sermons.id,
          title: sermons.title,
          description: sermons.description,
          scriptureRef: sermons.scriptureRef,
          preachedAt: sermons.preachedAt,
          status: sermons.status,
          publishedAt: sermons.publishedAt,
          durationSeconds: sermons.durationSeconds,
          seriesTitle: sermonSeries.title,
          speakerName: sql<string | null>`(SELECT m.first_name || ' ' || m.last_name FROM members m WHERE m.id = sermons.speaker_member_id)`,
          hasAudio: sql<boolean>`(sermons.audio_media_id IS NOT NULL)`,
        })
        .from(sermons)
        .leftJoin(sermonSeries, eq(sermonSeries.id, sermons.seriesId))
        .where(and(...filters))
        .orderBy(desc(sermons.preachedAt))
        .limit(100);
      return { items: rows };
    }, userId);
  }

  async createSermon(
    tenantId: string,
    userId: string,
    input: { title: string; description?: string; seriesId?: string; speakerMemberId?: string; scriptureRef?: string; preachedAt?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(sermons)
        .values({
          tenantId,
          title: input.title,
          description: input.description,
          seriesId: input.seriesId,
          speakerMemberId: input.speakerMemberId,
          scriptureRef: input.scriptureRef,
          preachedAt: input.preachedAt ? new Date(input.preachedAt) : new Date(),
          status: 'draft',
        })
        .returning();
      return created;
    }, userId);
  }

  async publishSermon(tenantId: string, userId: string, sermonId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(sermons)
        .set({ status: 'published', publishedAt: new Date() })
        .where(and(eq(sermons.id, sermonId), eq(sermons.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Sermon not found.');
      return updated;
    }, userId);
  }

  async updateSermon(
    tenantId: string,
    userId: string,
    sermonId: string,
    input: Partial<{ title: string; description: string; seriesId: string; speakerMemberId: string; scriptureRef: string; preachedAt: string; status: string }>,
  ) {
    const patch: Record<string, unknown> = { ...input };
    if (input.preachedAt) patch.preachedAt = new Date(input.preachedAt);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(sermons)
        .set(patch)
        .where(and(eq(sermons.id, sermonId), eq(sermons.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Sermon not found.');
      return updated;
    }, userId);
  }

  async deleteSermon(tenantId: string, userId: string, sermonId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(sermons)
        .where(and(eq(sermons.id, sermonId), eq(sermons.tenantId, tenantId)))
        .returning({ id: sermons.id });
      if (!deleted) throw new NotFoundException('Sermon not found.');
      return { ok: true };
    }, userId);
  }

  async listSeries(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: sermonSeries.id,
          title: sermonSeries.title,
          description: sermonSeries.description,
          sermonCount: sql<number>`(SELECT count(*)::int FROM sermons s WHERE s.series_id = sermon_series.id)`,
        })
        .from(sermonSeries)
        .orderBy(asc(sermonSeries.title));
      return { items: rows };
    }, userId);
  }

  // ── Discipleship: reading plans ──────────────────────────────────────────

  async listPlans(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: bibleReadingPlans.id,
          title: bibleReadingPlans.title,
          description: bibleReadingPlans.description,
          durationDays: bibleReadingPlans.durationDays,
          participants: sql<number>`(SELECT count(DISTINCT mrp.member_id)::int FROM member_reading_progress mrp WHERE mrp.plan_id = bible_reading_plans.id)`,
        })
        .from(bibleReadingPlans)
        .orderBy(asc(bibleReadingPlans.title));
      return { items: rows };
    }, userId);
  }

  async markReadingDay(tenantId: string, userId: string, input: { memberId: string; planId: string; dayNumber: number }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(memberReadingProgress)
        .values({ tenantId, ...input })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already completed' };
    }, userId);
  }

  // ── Discipleship: courses ────────────────────────────────────────────────

  async listCourses(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: courses.id,
          title: courses.title,
          description: courses.description,
          status: courses.status,
          lessonCount: sql<number>`(SELECT count(*)::int FROM lessons l JOIN course_modules cm ON cm.id = l.module_id WHERE cm.course_id = courses.id)`,
          enrolledCount: sql<number>`(SELECT count(*)::int FROM enrollments e WHERE e.course_id = courses.id)`,
        })
        .from(courses)
        .orderBy(asc(courses.title));
      return { items: rows };
    }, userId);
  }

  async courseDetail(tenantId: string, userId: string, courseId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [course] = await tx.select().from(courses).where(eq(courses.id, courseId)).limit(1);
      if (!course) throw new NotFoundException('Course not found.');
      const moduleRows = await tx
        .select()
        .from(courseModules)
        .where(eq(courseModules.courseId, courseId))
        .orderBy(asc(courseModules.position));
      const lessonRows = await tx
        .select({ id: lessons.id, moduleId: lessons.moduleId, title: lessons.title, position: lessons.position })
        .from(lessons)
        .orderBy(asc(lessons.position));
      return {
        ...course,
        modules: moduleRows.map((m) => ({
          ...m,
          lessons: lessonRows.filter((l) => l.moduleId === m.id),
        })),
      };
    }, userId);
  }

  async enroll(tenantId: string, userId: string, courseId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(enrollments)
        .values({ tenantId, courseId, memberId })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already enrolled' };
    }, userId);
  }

  // ── Communication ────────────────────────────────────────────────────────

  async listAnnouncements(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(announcements)
        .orderBy(desc(announcements.publishedAt))
        .limit(50);
      return { items: rows };
    }, userId);
  }

  async createAnnouncement(
    tenantId: string,
    userId: string,
    input: { title: string; body: string; audience: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(announcements)
        .values({ tenantId, ...input })
        .returning();
      return created;
    }, userId);
  }

  async updateAnnouncement(
    tenantId: string,
    userId: string,
    id: string,
    input: Partial<{ title: string; body: string; audience: string }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(announcements)
        .set({ ...input })
        .where(and(eq(announcements.id, id), eq(announcements.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Announcement not found.');
      return updated;
    }, userId);
  }

  async deleteAnnouncement(tenantId: string, userId: string, id: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(announcements)
        .where(and(eq(announcements.id, id), eq(announcements.tenantId, tenantId)))
        .returning({ id: announcements.id });
      if (!deleted) throw new NotFoundException('Announcement not found.');
      return { ok: true };
    }, userId);
  }

  async listCampaigns(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(messageCampaigns)
        .orderBy(desc(messageCampaigns.createdAt))
        .limit(50);
      return { items: rows };
    }, userId);
  }

  /**
   * Create a campaign and queue its dispatch. The job worker fans out
   * recipients + in-app notifications inside the tenant context — the API
   * call returns immediately.
   */
  async createCampaign(
    tenantId: string,
    userId: string,
    input: { title: string; body: string; channel?: string },
  ) {
    // H20 (audit 1): SMS has no provider integration — refuse at creation
    // instead of accepting a campaign that can never be delivered.
    if (input.channel === 'sms') {
      throw new BadRequestException(
        'SMS delivery is not configured on this deployment. Use in-app or email campaigns.',
      );
    }
    const campaign = await runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(messageCampaigns)
        .values({ tenantId, title: input.title, body: input.body, channel: input.channel ?? 'in_app', status: 'queued' })
        .returning();
      return created;
    }, userId);
    await this.jobs.enqueue(tenantId, 'campaign.dispatch', { campaignId: campaign.id });
    return campaign;
  }

  async listNotifications(tenantId: string, userId: string, memberId?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(notifications.tenantId, tenantId)];
      if (memberId) filters.push(eq(notifications.memberId, memberId));
      const rows = await tx
        .select()
        .from(notifications)
        .where(and(...filters))
        .orderBy(desc(notifications.createdAt))
        .limit(50);
      return { items: rows };
    }, userId);
  }

  async markNotificationRead(tenantId: string, userId: string, notificationId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(eq(notifications.id, notificationId), eq(notifications.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Notification not found.');
      return updated;
    }, userId);
  }

  /** Members with user accounts — notification audience helper. */
  async audienceSize(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.status, 'member')));
      return { members: row?.count ?? 0 };
    }, userId);
  }
}
