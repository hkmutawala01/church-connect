import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  branches,
  members,
  runAsTenant,
  services,
  worshipPlanSongs,
  worshipPlanTeam,
  worshipPlans,
  worshipSongs,
} from '@church-connect/database';
import { DB } from '../../common/tokens';

/** Worship planning: song library, service plans, plan songs and team. */
@Injectable()
export class WorshipService {
  constructor(@Inject(DB) private readonly db: Db) {}

  // ── Song library ─────────────────────────────────────────────────────────

  async listSongs(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: worshipSongs.id,
          title: worshipSongs.title,
          author: worshipSongs.author,
          theme: worshipSongs.theme,
          usualKey: worshipSongs.usualKey,
          lastUsedAt: worshipSongs.lastUsedAt,
          timesUsed: sql<number>`(SELECT count(*)::int FROM worship_plan_songs wps WHERE wps.song_id = worship_songs.id)`,
        })
        .from(worshipSongs)
        .orderBy(asc(worshipSongs.title))
        .limit(500);
      return { items: rows };
    }, userId);
  }

  async createSong(
    tenantId: string,
    userId: string,
    input: { title: string; author?: string; theme?: string; usualKey?: string; lyricsPreview?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(worshipSongs)
        .values({ tenantId, ...input })
        .returning();
      return created;
    }, userId);
  }

  async updateSong(
    tenantId: string,
    userId: string,
    songId: string,
    input: Partial<{ title: string; author: string; theme: string; usualKey: string; lyricsPreview: string }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(worshipSongs)
        .set({ ...input })
        .where(and(eq(worshipSongs.id, songId), eq(worshipSongs.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Song not found.');
      return updated;
    }, userId);
  }

  async deleteSong(tenantId: string, userId: string, songId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(worshipPlanSongs).where(and(eq(worshipPlanSongs.songId, songId), eq(worshipPlanSongs.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(worshipSongs)
        .where(and(eq(worshipSongs.id, songId), eq(worshipSongs.tenantId, tenantId)))
        .returning({ id: worshipSongs.id });
      if (!deleted) throw new NotFoundException('Song not found.');
      return { ok: true };
    }, userId);
  }

  // ── Service plans ────────────────────────────────────────────────────────

  async listPlans(tenantId: string, userId: string, query: { status?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const filters = [eq(worshipPlans.tenantId, tenantId)];
      if (query.status) filters.push(eq(worshipPlans.status, query.status));
      const rows = await tx
        .select({
          id: worshipPlans.id,
          title: worshipPlans.title,
          planDate: worshipPlans.planDate,
          status: worshipPlans.status,
          notes: worshipPlans.notes,
          branchName: branches.name,
          serviceName: services.name,
          songCount: sql<number>`(SELECT count(*)::int FROM worship_plan_songs wps WHERE wps.plan_id = worship_plans.id)`,
          teamCount: sql<number>`(SELECT count(*)::int FROM worship_plan_team wpt WHERE wpt.plan_id = worship_plans.id)`,
        })
        .from(worshipPlans)
        .leftJoin(branches, eq(branches.id, worshipPlans.branchId))
        .leftJoin(services, eq(services.id, worshipPlans.serviceId))
        .where(and(...filters))
        .orderBy(desc(worshipPlans.planDate))
        .limit(100);
      return { items: rows };
    }, userId);
  }

  async createPlan(
    tenantId: string,
    userId: string,
    input: { title: string; planDate: string; branchId?: string; serviceId?: string; notes?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(worshipPlans)
        .values({
          tenantId,
          title: input.title,
          planDate: input.planDate,
          branchId: input.branchId ?? null,
          serviceId: input.serviceId ?? null,
          notes: input.notes ?? null,
          status: 'draft',
        })
        .returning();
      return created;
    }, userId);
  }

  async planDetail(tenantId: string, userId: string, planId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [plan] = await tx
        .select({
          id: worshipPlans.id,
          title: worshipPlans.title,
          planDate: worshipPlans.planDate,
          status: worshipPlans.status,
          notes: worshipPlans.notes,
          branchName: branches.name,
          serviceName: services.name,
        })
        .from(worshipPlans)
        .leftJoin(branches, eq(branches.id, worshipPlans.branchId))
        .leftJoin(services, eq(services.id, worshipPlans.serviceId))
        .where(and(eq(worshipPlans.id, planId), eq(worshipPlans.tenantId, tenantId)))
        .limit(1);
      if (!plan) throw new NotFoundException('Plan not found.');
      const songRows = await tx
        .select({
          id: worshipPlanSongs.id,
          position: worshipPlanSongs.position,
          songKey: worshipPlanSongs.songKey,
          notes: worshipPlanSongs.notes,
          songId: worshipSongs.id,
          title: worshipSongs.title,
          author: worshipSongs.author,
          usualKey: worshipSongs.usualKey,
        })
        .from(worshipPlanSongs)
        .innerJoin(worshipSongs, eq(worshipSongs.id, worshipPlanSongs.songId))
        .where(eq(worshipPlanSongs.planId, planId))
        .orderBy(asc(worshipPlanSongs.position));
      const teamRows = await tx
        .select({
          id: worshipPlanTeam.id,
          role: worshipPlanTeam.role,
          notes: worshipPlanTeam.notes,
          memberId: worshipPlanTeam.memberId,
          memberName: sql<string>`${members.firstName} || ' ' || ${members.lastName}`,
        })
        .from(worshipPlanTeam)
        .innerJoin(members, eq(members.id, worshipPlanTeam.memberId))
        .where(eq(worshipPlanTeam.planId, planId))
        .orderBy(asc(worshipPlanTeam.role));
      return { ...plan, songs: songRows, team: teamRows };
    }, userId);
  }

  async addSongToPlan(
    tenantId: string,
    userId: string,
    planId: string,
    input: { songId: string; songKey?: string; notes?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      // Position = current max + 1 within the plan.
      const [max] = await tx
        .select({ value: sql<number>`coalesce(max(${worshipPlanSongs.position}), 0)::int` })
        .from(worshipPlanSongs)
        .where(eq(worshipPlanSongs.planId, planId));
      const [created] = await tx
        .insert(worshipPlanSongs)
        .values({
          tenantId,
          planId,
          songId: input.songId,
          position: (max?.value ?? 0) + 1,
          songKey: input.songKey ?? null,
          notes: input.notes ?? null,
        })
        .returning();
      // Touch the song's last-used marker for the library view.
      await tx
        .update(worshipSongs)
        .set({ lastUsedAt: new Date() })
        .where(and(eq(worshipSongs.id, input.songId), eq(worshipSongs.tenantId, tenantId)));
      return created;
    }, userId);
  }

  async assignTeamMember(
    tenantId: string,
    userId: string,
    planId: string,
    input: { memberId: string; role: string; notes?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(worshipPlanTeam)
        .values({ tenantId, planId, memberId: input.memberId, role: input.role, notes: input.notes ?? null })
        .returning();
      return created;
    }, userId);
  }

  async updateStatus(tenantId: string, userId: string, planId: string, status: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(worshipPlans)
        .set({ status })
        .where(and(eq(worshipPlans.id, planId), eq(worshipPlans.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Plan not found.');
      return updated;
    }, userId);
  }
}
