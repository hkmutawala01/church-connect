import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  type Db,
  announcements,
  bibleReadingPlans,
  dataSubjectRequests,
  donations,
  events,
  funds,
  members,
  ministries,
  ministryMembers,
  memberReadingProgress,
  notifications,
  prayerRequests,
  receipts,
  services,
  smallGroups,
  groupMembers,
  runAsTenant,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { GivingService } from '../finance/giving.service';
import { MpesaService } from '../finance/mpesa.service';

/**
 * Member self-service — the surface the mobile app uses. Every query runs
 * inside the member's own tenant context and is additionally restricted to
 * the member's own rows (my giving, my prayer requests, my notifications).
 */
@Injectable()
export class MeService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly giving: GivingService,
    private readonly mpesa: MpesaService,
  ) {}

  /** Resolve the member record linked to the authenticated user. */
  private async myMemberId(tenantId: string, userId: string): Promise<string> {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1);
      if (!row) throw new NotFoundException('No member record is linked to your account yet.');
      return row.id;
    }, userId);
  }

  async profile(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [member] = await tx
        .select({
          id: members.id,
          membershipNumber: members.membershipNumber,
          firstName: members.firstName,
          lastName: members.lastName,
          phone: members.phone,
          email: members.email,
          status: members.status,
          joinedAt: members.joinedAt,
        })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.userId, userId)))
        .limit(1);
      if (!member) throw new NotFoundException('No member record is linked to your account yet.');
      return member;
    }, userId);
  }

  /** Home dashboard: announcements, upcoming events, next service, unread count. */
  async summary(tenantId: string, userId: string) {
    const memberId = await this.myMemberId(tenantId, userId).catch(() => null);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const announcementRows = await tx
        .select({ id: announcements.id, title: announcements.title, body: announcements.body, publishedAt: announcements.publishedAt })
        .from(announcements)
        .where(inArray(announcements.audience, ['all', 'members']))
        .orderBy(desc(announcements.publishedAt))
        .limit(5);

      const eventRows = await tx
        .select({ id: events.id, title: events.title, startsAt: events.startsAt, location: events.location, category: events.category })
        .from(events)
        .where(
          and(
            eq(events.tenantId, tenantId),
            eq(events.isPublic, true),
            eq(events.status, 'published'),
            gte(events.startsAt, new Date()),
          ),
        )
        .orderBy(events.startsAt)
        .limit(5);

      // Next weekly service occurrence (for the home screen's "Next Service" card).
      const serviceRows = await tx
        .select({ name: services.name, dayOfWeek: services.dayOfWeek, startTime: services.startTime })
        .from(services)
        .where(eq(services.tenantId, tenantId))
        .orderBy(services.dayOfWeek, services.startTime);
      let nextService: { name: string; when: string } | null = null;
      if (serviceRows.length > 0) {
        const now = new Date();
        let best: { when: Date; name: string } | null = null;
        for (const s of serviceRows) {
          if (s.dayOfWeek == null) continue;
          const daysAhead = (s.dayOfWeek - now.getUTCDay() + 7) % 7;
          const [h, m] = (s.startTime ?? '10:00:00').split(':').map(Number);
          const when = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysAhead, h ?? 10, m ?? 0),
          );
          if (when <= now) when.setUTCDate(when.getUTCDate() + 7);
          if (!best || when < best.when) best = { when, name: s.name };
        }
        if (best) nextService = { name: best.name, when: best.when.toISOString() };
      }

      let unread = 0;
      if (memberId) {
        const [row] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(notifications)
          .where(and(eq(notifications.tenantId, tenantId), eq(notifications.memberId, memberId), sql`${notifications.readAt} IS NULL`));
        unread = row?.count ?? 0;
      }

      return { announcements: announcementRows, events: eventRows, nextService, unreadNotifications: unread };
    }, userId);
  }

  // ── Notifications ────────────────────────────────────────────────────────

  async notifications(tenantId: string, userId: string) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(notifications)
        .where(and(eq(notifications.tenantId, tenantId), eq(notifications.memberId, memberId)))
        .orderBy(desc(notifications.createdAt))
        .limit(50);
      return { items: rows };
    }, userId);
  }

  async markNotificationRead(tenantId: string, userId: string, notificationId: string) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.id, notificationId),
            eq(notifications.tenantId, tenantId),
            eq(notifications.memberId, memberId),
          ),
        )
        .returning();
      if (!updated) throw new NotFoundException('Notification not found.');
      return updated;
    }, userId);
  }

  // ── Prayer ───────────────────────────────────────────────────────────────

  async myPrayerRequests(tenantId: string, userId: string) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: prayerRequests.id,
          title: prayerRequests.title,
          content: prayerRequests.content,
          status: prayerRequests.status,
          prayedForCount: prayerRequests.prayedForCount,
          createdAt: prayerRequests.createdAt,
        })
        .from(prayerRequests)
        .where(
          and(
            eq(prayerRequests.tenantId, tenantId),
            sql`(${prayerRequests.submittedByMemberId} = ${memberId} OR ${prayerRequests.isAnonymous} = false)`,
            eq(prayerRequests.visibility, 'members'),
          ),
        )
        .orderBy(desc(prayerRequests.createdAt))
        .limit(50);
      return { items: rows };
    }, userId);
  }

  async createPrayerRequest(
    tenantId: string,
    userId: string,
    input: { title?: string; content: string; isAnonymous?: boolean },
  ) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(prayerRequests)
        .values({
          tenantId,
          submittedByMemberId: input.isAnonymous ? null : memberId,
          title: input.title?.trim() || 'Prayer request',
          content: input.content,
          visibility: 'members',
          isAnonymous: input.isAnonymous ?? false,
          status: 'open',
        })
        .returning();
      return created;
    }, userId);
  }

  // ── Giving ───────────────────────────────────────────────────────────────

  async myGiving(tenantId: string, userId: string) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const fundRows = await tx
        .select({ id: funds.id, name: funds.name, description: funds.description })
        .from(funds)
        .where(and(eq(funds.tenantId, tenantId), eq(funds.isActive, true)));

      const donationRows = await tx
        .select({
          id: donations.id,
          amount: donations.amount,
          currency: donations.currency,
          channel: donations.channel,
          donationDate: donations.donationDate,
          status: donations.status,
          fundName: funds.name,
          receiptNumber: receipts.receiptNumber,
        })
        .from(donations)
        .leftJoin(funds, eq(funds.id, donations.fundId))
        .leftJoin(receipts, eq(receipts.donationId, donations.id))
        .where(and(eq(donations.tenantId, tenantId), eq(donations.memberId, memberId)))
        .orderBy(desc(donations.donationDate))
        .limit(50);

      const yearTotal = donationRows
        .filter((d) => String(d.donationDate).slice(0, 4) === String(new Date().getFullYear()))
        .reduce((sum, d) => sum + Number(d.amount), 0);

      return { funds: fundRows, donations: donationRows, yearTotal: yearTotal.toFixed(2) };
    }, userId);
  }

  /**
   * Give as yourself. Member-initiated mobile money goes through the M-Pesa
   * STK lifecycle (pending → Safaricom callback → receipt + ledger) — the
   * member app can never mark its own gift completed. Other channels are
   * back-office-only: cash and bank gifts are recorded by finance staff who
   * physically verified the money.
   */
  async give(
    tenantId: string,
    userId: string,
    input: { fundId: string; amount: string; phone?: string; channel?: string; notes?: string },
  ) {
    const memberId = await this.myMemberId(tenantId, userId);
    if (input.channel && input.channel !== 'mobile_money') {
      throw new BadRequestException(
        'Members can give via M-Pesa. Cash and bank gifts are recorded by the church office after verification.',
      );
    }
    return this.mpesa.initiate(tenantId, userId, {
      memberId,
      fundId: input.fundId,
      amount: input.amount,
      phone: input.phone ?? '',
      notes: input.notes,
    });
  }

  // ── Community ────────────────────────────────────────────────────────────

  async myCommunity(tenantId: string, userId: string) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const groupRows = await tx
        .select({
          id: smallGroups.id,
          name: smallGroups.name,
          meetingDay: smallGroups.meetingDay,
          meetingTime: smallGroups.meetingTime,
          location: smallGroups.location,
        })
        .from(groupMembers)
        .innerJoin(smallGroups, eq(smallGroups.id, groupMembers.groupId))
        .where(and(eq(groupMembers.tenantId, tenantId), eq(groupMembers.memberId, memberId)));

      const ministryRows = await tx
        .select({
          id: ministries.id,
          name: ministries.name,
          role: ministryMembers.role,
          status: ministryMembers.status,
        })
        .from(ministryMembers)
        .innerJoin(ministries, eq(ministries.id, ministryMembers.ministryId))
        .where(and(eq(ministryMembers.tenantId, tenantId), eq(ministryMembers.memberId, memberId)));

      return { groups: groupRows, ministries: ministryRows };
    }, userId);
  }

  // ── Bible reading plans ──────────────────────────────────────────────────

  async myReadingPlans(tenantId: string, userId: string) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: bibleReadingPlans.id,
          title: bibleReadingPlans.title,
          description: bibleReadingPlans.description,
          durationDays: bibleReadingPlans.durationDays,
          completedDays: sql<number>`(
            SELECT count(*)::int FROM member_reading_progress mrp
             WHERE mrp.plan_id = bible_reading_plans.id AND mrp.member_id = ${memberId}
          )`,
        })
        .from(bibleReadingPlans)
        .orderBy(bibleReadingPlans.title);
      return { items: rows };
    }, userId);
  }

  async completeReadingDay(tenantId: string, userId: string, planId: string, dayNumber: number) {
    const memberId = await this.myMemberId(tenantId, userId);
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [plan] = await tx
        .select({ id: bibleReadingPlans.id, durationDays: bibleReadingPlans.durationDays })
        .from(bibleReadingPlans)
        .where(and(eq(bibleReadingPlans.id, planId), eq(bibleReadingPlans.tenantId, tenantId)))
        .limit(1);
      if (!plan) throw new NotFoundException('Reading plan not found.');
      if (dayNumber < 1 || dayNumber > plan.durationDays) {
        throw new NotFoundException('Day is outside this plan.');
      }
      const [created] = await tx
        .insert(memberReadingProgress)
        .values({ tenantId, memberId, planId, dayNumber, completedAt: new Date() })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already completed' };
    }, userId);
  }

  // ── Privacy: data-subject requests ───────────────────────────────────────

  async createDataRequest(tenantId: string, userId: string, requestType: 'account_deletion' | 'data_export' | 'data_correction', note?: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(dataSubjectRequests)
        .values({ tenantId, userId, requestType, note, status: 'pending' })
        .returning({ id: dataSubjectRequests.id, requestType: dataSubjectRequests.requestType, status: dataSubjectRequests.status, createdAt: dataSubjectRequests.createdAt });
      return created;
    }, userId);
  }

  async myDataRequests(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(dataSubjectRequests)
        .where(and(eq(dataSubjectRequests.tenantId, tenantId), eq(dataSubjectRequests.userId, userId)))
        .orderBy(desc(dataSubjectRequests.createdAt))
        .limit(20);
      return { items: rows };
    }, userId);
  }
}
