import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq } from 'drizzle-orm';
import {
  type Db,
  families,
  familyMembers,
  members,
  runAsTenant,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { pageBounds } from '@church-connect/validation';

@Injectable()
export class FamiliesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(tenantId: string, userId: string, query: { page: number; pageSize: number; q?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const where = query.q
        ? and(eq(families.tenantId, tenantId))
        : eq(families.tenantId, tenantId);
      const { limit, offset } = pageBounds(query);
      const rows = await tx
        .select()
        .from(families)
        .where(where)
        .orderBy(asc(families.familyName))
        .limit(limit)
        .offset(offset);
      const [{ value: total }] = await tx.select({ value: count() }).from(families);
      return { items: rows, total: Number(total), page: query.page, pageSize: query.pageSize };
    }, userId);
  }

  async detail(tenantId: string, userId: string, familyId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [family] = await tx.select().from(families).where(eq(families.id, familyId)).limit(1);
      if (!family) throw new NotFoundException('Family not found.');
      const memberRows = await tx
        .select({
          id: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
          status: members.status,
          phone: members.phone,
          relationship: familyMembers.relationship,
          isPrimary: familyMembers.isPrimary,
        })
        .from(familyMembers)
        .innerJoin(members, eq(members.id, familyMembers.memberId))
        .where(eq(familyMembers.familyId, familyId));
      return { ...family, members: memberRows };
    }, userId);
  }

  async create(tenantId: string, userId: string, input: { familyName: string; notes?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(families)
        .values({ tenantId, familyName: input.familyName, notes: input.notes })
        .returning();
      return created;
    }, userId);
  }

  async update(tenantId: string, userId: string, familyId: string, input: { familyName?: string; notes?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(families)
        .set({ ...input })
        .where(and(eq(families.id, familyId), eq(families.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Family not found.');
      return updated;
    }, userId);
  }

  async remove(tenantId: string, userId: string, familyId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx.delete(familyMembers).where(and(eq(familyMembers.familyId, familyId), eq(familyMembers.tenantId, tenantId)));
      const [deleted] = await tx
        .delete(families)
        .where(and(eq(families.id, familyId), eq(families.tenantId, tenantId)))
        .returning({ id: families.id });
      if (!deleted) throw new NotFoundException('Family not found.');
      return { ok: true };
    }, userId);
  }

  async addMember(
    tenantId: string,
    userId: string,
    familyId: string,
    input: { memberId: string; relationship: string; isPrimary: boolean },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(familyMembers)
        .values({
          tenantId,
          familyId,
          memberId: input.memberId,
          relationship: input.relationship,
          isPrimary: input.isPrimary,
        })
        .returning();
      return created;
    }, userId);
  }

  async removeMember(tenantId: string, userId: string, familyId: string, memberId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      await tx
        .delete(familyMembers)
        .where(
          and(eq(familyMembers.familyId, familyId), eq(familyMembers.memberId, memberId)),
        );
      return { ok: true };
    }, userId);
  }
}
