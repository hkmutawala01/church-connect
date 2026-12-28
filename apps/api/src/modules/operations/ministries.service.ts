import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import {
  type Db,
  groupMembers,
  members,
  ministries,
  ministryMembers,
  runAsTenant,
  smallGroups,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { pageBounds } from '@church-connect/validation';

/** Ministries & small groups (departments and fellowships). */
@Injectable()
export class MinistriesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listMinistries(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: ministries.id,
          name: ministries.name,
          description: ministries.description,
          category: ministries.category,
          isActive: ministries.isActive,
          leaderName: sql<string | null>`(SELECT m.first_name || ' ' || m.last_name FROM members m WHERE m.id = ministries.leader_member_id)`,
          memberCount: sql<number>`(SELECT count(*)::int FROM ministry_members mm WHERE mm.ministry_id = ministries.id AND mm.status = 'active')`,
        })
        .from(ministries)
        .where(eq(ministries.tenantId, tenantId))
        .orderBy(asc(ministries.name));
      return { items: rows };
    }, userId);
  }

  async ministryDetail(tenantId: string, userId: string, ministryId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [ministry] = await tx.select().from(ministries).where(eq(ministries.id, ministryId)).limit(1);
      if (!ministry) throw new NotFoundException('Ministry not found.');
      const teamRows = await tx
        .select({
          memberId: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          role: ministryMembers.role,
          status: ministryMembers.status,
          phone: members.phone,
        })
        .from(ministryMembers)
        .innerJoin(members, eq(members.id, ministryMembers.memberId))
        .where(eq(ministryMembers.ministryId, ministryId))
        .orderBy(asc(members.firstName));
      return { ...ministry, team: teamRows };
    }, userId);
  }

  async createMinistry(tenantId: string, userId: string, input: { name: string; description?: string; category?: string; leaderMemberId?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(ministries)
        .values({ tenantId, ...input })
        .returning();
      return created;
    }, userId);
  }

  async updateMinistry(
    tenantId: string,
    userId: string,
    ministryId: string,
    input: Partial<{ name: string; description: string; category: string; branchId: string; leaderMemberId: string; isActive: boolean }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(ministries)
        .set({ ...input })
        .where(and(eq(ministries.id, ministryId), eq(ministries.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Ministry not found.');
      return updated;
    }, userId);
  }

  async removeMinistry(tenantId: string, userId: string, ministryId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(ministryMembers).where(and(eq(ministryMembers.ministryId, ministryId), eq(ministryMembers.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(ministries)
        .where(and(eq(ministries.id, ministryId), eq(ministries.tenantId, tenantId)))
        .returning({ id: ministries.id });
      if (!deleted) throw new NotFoundException('Ministry not found.');
      return { ok: true };
    }, userId);
  }

  async addMinistryMember(tenantId: string, userId: string, ministryId: string, memberId: string, role = 'member') {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(ministryMembers)
        .values({ tenantId, ministryId, memberId, role, joinedAt: new Date().toISOString().slice(0, 10) })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already a member' };
    }, userId);
  }

  async removeMinistryMember(tenantId: string, userId: string, ministryId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx
        .delete(ministryMembers)
        .where(and(eq(ministryMembers.ministryId, ministryId), eq(ministryMembers.memberId, memberId)));
      return { ok: true };
    }, userId);
  }

  // ── Small groups ─────────────────────────────────────────────────────────

  async listGroups(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: smallGroups.id,
          name: smallGroups.name,
          description: smallGroups.description,
          meetingDay: smallGroups.meetingDay,
          meetingTime: smallGroups.meetingTime,
          location: smallGroups.location,
          isActive: smallGroups.isActive,
          leaderName: sql<string | null>`(SELECT m.first_name || ' ' || m.last_name FROM members m WHERE m.id = small_groups.leader_member_id)`,
          memberCount: sql<number>`(SELECT count(*)::int FROM group_members gm WHERE gm.group_id = small_groups.id)`,
        })
        .from(smallGroups)
        .where(eq(smallGroups.tenantId, tenantId))
        .orderBy(asc(smallGroups.name));
      return { items: rows };
    }, userId);
  }

  async groupDetail(tenantId: string, userId: string, groupId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [group] = await tx.select().from(smallGroups).where(eq(smallGroups.id, groupId)).limit(1);
      if (!group) throw new NotFoundException('Group not found.');
      const memberRows = await tx
        .select({
          memberId: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          phone: members.phone,
          joinedAt: groupMembers.joinedAt,
        })
        .from(groupMembers)
        .innerJoin(members, eq(members.id, groupMembers.memberId))
        .where(eq(groupMembers.groupId, groupId))
        .orderBy(asc(members.firstName));
      return { ...group, members: memberRows };
    }, userId);
  }

  async createGroup(
    tenantId: string,
    userId: string,
    input: { name: string; description?: string; meetingDay?: number; meetingTime?: string; location?: string; leaderMemberId?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx.insert(smallGroups).values({ tenantId, ...input }).returning();
      return created;
    }, userId);
  }

  async updateGroup(
    tenantId: string,
    userId: string,
    groupId: string,
    input: Partial<{ name: string; description: string; meetingDay: number; meetingTime: string; location: string; leaderMemberId: string; isActive: boolean }>,
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(smallGroups)
        .set({ ...input })
        .where(and(eq(smallGroups.id, groupId), eq(smallGroups.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Group not found.');
      return updated;
    }, userId);
  }

  async removeGroup(tenantId: string, userId: string, groupId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(smallGroups)
        .where(and(eq(smallGroups.id, groupId), eq(smallGroups.tenantId, tenantId)))
        .returning({ id: smallGroups.id });
      if (!deleted) throw new NotFoundException('Group not found.');
      return { ok: true };
    }, userId);
  }

  async addGroupMember(tenantId: string, userId: string, groupId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(groupMembers)
        .values({ tenantId, groupId, memberId, joinedAt: new Date().toISOString().slice(0, 10) })
        .onConflictDoNothing()
        .returning();
      return created ?? { ok: true, note: 'already a member' };
    }, userId);
  }

  async removeGroupMember(tenantId: string, userId: string, groupId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx
        .delete(groupMembers)
        .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.memberId, memberId)));
      return { ok: true };
    }, userId);
  }

  async searchMembers(tenantId: string, userId: string, q: string, limit = 10) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const { ilike, or } = await import('drizzle-orm');
      const pattern = `%${q}%`;
      const rows = await tx
        .select({ id: members.id, firstName: members.firstName, lastName: members.lastName, membershipNumber: members.membershipNumber })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), or(ilike(members.firstName, pattern), ilike(members.lastName, pattern))))
        .limit(limit);
      return { items: rows };
    }, userId);
  }
}

export { pageBounds };
