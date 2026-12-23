import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  type Db,
  childCheckins,
  children,
  childGuardians,
  childMediaConsents,
  classrooms,
  classroomAssignments,
  members,
  runAsTenant,
  safeguardingIncidents,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { decryptContent, encryptContent } from '@church-connect/auth';

/**
 * Children's ministry & safeguarding. Safeguarding incidents carry their own
 * permission (safeguarding:read) — a children worker sees the registry but
 * NOT incident records; incident descriptions are encrypted at rest.
 */
@Injectable()
export class ChildrenService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private get encryptionKey(): string {
    return process.env.ENCRYPTION_KEY!;
  }

  async listChildren(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: children.id,
          firstName: children.firstName,
          lastName: children.lastName,
          dateOfBirth: children.dateOfBirth,
          notes: children.notes,
          classroomName: sql<string | null>`(SELECT c.name FROM classroom_assignments ca JOIN classrooms c ON c.id = ca.classroom_id WHERE ca.child_id = children.id LIMIT 1)`,
          guardianName: sql<string | null>`(SELECT m.first_name || ' ' || m.last_name FROM child_guardians cg JOIN members m ON m.id = cg.guardian_member_id WHERE cg.child_id = children.id LIMIT 1)`,
          mediaConsent: sql<string | null>`(SELECT cmc.consent_status FROM child_media_consents cmc WHERE cmc.child_id = children.id)`,
        })
        .from(children)
        .where(eq(children.tenantId, tenantId))
        .orderBy(children.firstName);
      return { items: rows };
    }, userId);
  }

  async childDetail(tenantId: string, userId: string, childId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [child] = await tx.select().from(children).where(eq(children.id, childId)).limit(1);
      if (!child) throw new NotFoundException('Child not found.');

      const guardianRows = await tx
        .select({
          relationship: childGuardians.relationship,
          firstName: members.firstName,
          lastName: members.lastName,
          phone: members.phone,
        })
        .from(childGuardians)
        .innerJoin(members, eq(members.id, childGuardians.guardianMemberId))
        .where(eq(childGuardians.childId, childId));

      const checkinRows = await tx
        .select({
          id: childCheckins.id,
          checkinDate: childCheckins.checkinDate,
          checkedInAt: childCheckins.checkedInAt,
          checkedOutAt: childCheckins.checkedOutAt,
          releasedTo: childCheckins.releasedTo,
          classroomName: classrooms.name,
        })
        .from(childCheckins)
        .leftJoin(classrooms, eq(classrooms.id, childCheckins.classroomId))
        .where(eq(childCheckins.childId, childId))
        .orderBy(desc(childCheckins.checkinDate))
        .limit(20);

      const [consent] = await tx
        .select()
        .from(childMediaConsents)
        .where(eq(childMediaConsents.childId, childId))
        .limit(1);

      return { ...child, guardians: guardianRows, checkins: checkinRows, mediaConsent: consent ?? null };
    }, userId);
  }

  async createChild(
    tenantId: string,
    userId: string,
    input: { firstName: string; lastName: string; dateOfBirth?: string; notes?: string; guardianMemberId?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(children)
        .values({
          tenantId,
          firstName: input.firstName,
          lastName: input.lastName,
          dateOfBirth: input.dateOfBirth,
          notes: input.notes,
        })
        .returning();
      if (input.guardianMemberId) {
        await tx.insert(childGuardians).values({
          tenantId,
          childId: created.id,
          guardianMemberId: input.guardianMemberId,
          relationship: 'parent',
        });
      }
      return created;
    }, userId);
  }

  async listClassrooms(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: classrooms.id,
          name: classrooms.name,
          ageRange: classrooms.ageRange,
          capacity: classrooms.capacity,
          enrolled: sql<number>`(SELECT count(*)::int FROM classroom_assignments ca WHERE ca.classroom_id = classrooms.id)`,
        })
        .from(classrooms)
        .where(eq(classrooms.tenantId, tenantId))
        .orderBy(classrooms.name);
      return { items: rows };
    }, userId);
  }

  /** Check a child in (secure) and out with pickup verification. */
  async checkin(tenantId: string, userId: string, input: { childId: string; classroomId?: string }) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const today = new Date().toISOString().slice(0, 10);
      const [created] = await tx
        .insert(childCheckins)
        .values({
          tenantId,
          childId: input.childId,
          classroomId: input.classroomId,
          checkinDate: today,
        })
        .returning();
      return created;
    }, userId);
  }

  async checkout(tenantId: string, userId: string, checkinId: string, releasedTo: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(childCheckins)
        .set({ checkedOutAt: new Date(), releasedTo })
        .where(and(eq(childCheckins.id, checkinId), eq(childCheckins.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Check-in not found.');
      return updated;
    }, userId);
  }

  async todayCheckins(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await tx
        .select({
          id: childCheckins.id,
          checkedInAt: childCheckins.checkedInAt,
          checkedOutAt: childCheckins.checkedOutAt,
          releasedTo: childCheckins.releasedTo,
          childFirstName: children.firstName,
          childLastName: children.lastName,
          classroomName: classrooms.name,
        })
        .from(childCheckins)
        .innerJoin(children, eq(children.id, childCheckins.childId))
        .leftJoin(classrooms, eq(classrooms.id, childCheckins.classroomId))
        .where(and(eq(childCheckins.tenantId, tenantId), eq(childCheckins.checkinDate, today)))
        .orderBy(desc(childCheckins.checkedInAt));
      return { items: rows };
    }, userId);
  }

  // ── Safeguarding (separate permission, encrypted descriptions) ──────────

  async listIncidents(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: safeguardingIncidents.id,
          severity: safeguardingIncidents.severity,
          status: safeguardingIncidents.status,
          occurredAt: safeguardingIncidents.occurredAt,
          createdAt: safeguardingIncidents.createdAt,
          encryptedDescription: safeguardingIncidents.encryptedDescription,
          childFirstName: children.firstName,
          childLastName: children.lastName,
          reporterName: sql<string | null>`(SELECT m.first_name || ' ' || m.last_name FROM members m WHERE m.id = safeguarding_incidents.reported_by_member_id)`,
        })
        .from(safeguardingIncidents)
        .leftJoin(children, eq(children.id, safeguardingIncidents.childId))
        .orderBy(desc(safeguardingIncidents.createdAt));

      return {
        items: rows.map((row) => ({
          id: row.id,
          severity: row.severity,
          status: row.status,
          occurredAt: row.occurredAt,
          createdAt: row.createdAt,
          child: row.childFirstName ? `${row.childFirstName} ${row.childLastName}` : null,
          reporter: row.reporterName,
          description: decryptContent(row.encryptedDescription, this.encryptionKey),
        })),
      };
    }, userId);
  }

  async createIncident(
    tenantId: string,
    userId: string,
    input: { childId?: string; severity: string; description: string; occurredAt?: string; reportedByMemberId?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(safeguardingIncidents)
        .values({
          tenantId,
          childId: input.childId,
          reportedByMemberId: input.reportedByMemberId ?? null,
          severity: input.severity,
          status: 'reported',
          encryptedDescription: encryptContent(input.description, this.encryptionKey),
          occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
        })
        .returning({ id: safeguardingIncidents.id });
      return created;
    }, userId);
  }
}
