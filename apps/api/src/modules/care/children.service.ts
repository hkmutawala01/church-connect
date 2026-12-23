import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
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
  authorizedPickups,
} from '@church-connect/database';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';
import { decryptContent, encryptContent } from '@church-connect/auth';

/**
 * Children's ministry & safeguarding. Safeguarding incidents carry their own
 * permission (safeguarding:read) — a children worker sees the registry but
 * NOT incident records; incident descriptions are encrypted at rest.
 */
@Injectable()
export class ChildrenService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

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
          releaseVerification: childCheckins.releaseVerification,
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

  /**
   * Secure checkout — the collector MUST be verifiable.
   *
   * Authorization is resolved against (in order):
   *   1. a VERIFIED `authorized_pickups` row for this child (by linked
   *      member, normalized full name, or phone number),
   *   2. a recorded guardian in `child_guardians`.
   *
   * A typed name is NEVER accepted as proof. When no match is found the
   * release is refused (403); releasing anyway requires the separate
   * `children:override` permission and is recorded as an audited override
   * (see checkoutOverride). Every release records who collected the child,
   * which staff user released them and how authorization was established.
   */
  async checkout(
    tenantId: string,
    userId: string,
    checkinId: string,
    input: { pickupMemberId?: string; pickupName?: string; pickupPhone?: string },
  ) {
    if (!input.pickupMemberId && !input.pickupName && !input.pickupPhone) {
      throw new ForbiddenException(
        'Pickup verification required: provide pickupMemberId, pickupName or pickupPhone of a verified authorized pickup.',
      );
    }

    const release = await runAsTenant(this.db, tenantId, async (tx) => {
      const [checkin] = await tx
        .select({ id: childCheckins.id, childId: childCheckins.childId, checkedOutAt: childCheckins.checkedOutAt })
        .from(childCheckins)
        .where(and(eq(childCheckins.id, checkinId), eq(childCheckins.tenantId, tenantId)))
        .limit(1);
      if (!checkin) throw new NotFoundException('Check-in not found.');
      if (checkin.checkedOutAt) throw new ConflictException('This check-in has already been released.');

      const match = await this.resolvePickupAuthorization(tx, checkin.childId, input);
      if (!match) {
        throw new ForbiddenException(
          'Pickup person is not a verified authorized pickup or guardian for this child. ' +
            'Release refused — an override requires the children:override permission.',
        );
      }

      const [updated] = await tx
        .update(childCheckins)
        .set({
          checkedOutAt: new Date(),
          releasedTo: match.releasedTo,
          releasedByUserId: userId,
          releaseVerification: match.verification,
          authorizedPickupId: match.authorizedPickupId ?? null,
        })
        .where(and(eq(childCheckins.id, checkinId), eq(childCheckins.tenantId, tenantId)))
        .returning();
      return { updated, childId: checkin.childId, match };
    }, userId);

    await this.audit.record({
      action: 'children.checkout',
      tenantId,
      actorId: userId,
      resourceType: 'child_checkin',
      resourceId: checkinId,
      metadata: {
        childId: release.childId,
        releasedTo: release.match.releasedTo,
        verification: release.match.verification,
      },
    });

    return release.updated;
  }

  /**
   * Emergency override — requires `children:override` (route guard) and a
   * mandatory reason. Always audit-logged with both the collector identity
   * supplied by staff and the reason.
   */
  async checkoutOverride(
    tenantId: string,
    userId: string,
    checkinId: string,
    input: { releasedTo: string; reason: string },
  ) {
    const release = await runAsTenant(this.db, tenantId, async (tx) => {
      const [checkin] = await tx
        .select({ id: childCheckins.id, childId: childCheckins.childId, checkedOutAt: childCheckins.checkedOutAt })
        .from(childCheckins)
        .where(and(eq(childCheckins.id, checkinId), eq(childCheckins.tenantId, tenantId)))
        .limit(1);
      if (!checkin) throw new NotFoundException('Check-in not found.');
      if (checkin.checkedOutAt) throw new ConflictException('This check-in has already been released.');

      const [updated] = await tx
        .update(childCheckins)
        .set({
          checkedOutAt: new Date(),
          releasedTo: input.releasedTo,
          releasedByUserId: userId,
          releaseVerification: 'override',
        })
        .where(and(eq(childCheckins.id, checkinId), eq(childCheckins.tenantId, tenantId)))
        .returning();
      return { updated, childId: checkin.childId };
    }, userId);

    await this.audit.record({
      action: 'children.checkout.override',
      tenantId,
      actorId: userId,
      resourceType: 'child_checkin',
      resourceId: checkinId,
      metadata: { childId: release.childId, releasedTo: input.releasedTo, reason: input.reason },
    });

    return release.updated;
  }

  /** Resolve a collector against verified authorized pickups and guardians. */
  private async resolvePickupAuthorization(
    tx: Parameters<Parameters<typeof runAsTenant>[2]>[0],
    childId: string,
    input: { pickupMemberId?: string; pickupName?: string; pickupPhone?: string },
  ): Promise<{ verification: 'authorized_pickup' | 'guardian'; releasedTo: string; authorizedPickupId?: string } | null> {
    // 1. Linked-member match — verified authorized pickup first, then guardian.
    if (input.pickupMemberId) {
      const [pickup] = await tx
        .select({ id: authorizedPickups.id, fullName: authorizedPickups.fullName })
        .from(authorizedPickups)
        .where(
          and(
            eq(authorizedPickups.childId, childId),
            eq(authorizedPickups.pickupMemberId, input.pickupMemberId),
            eq(authorizedPickups.verificationStatus, 'verified'),
          ),
        )
        .limit(1);
      if (pickup) {
        const [m] = await tx
          .select({ firstName: members.firstName, lastName: members.lastName })
          .from(members)
          .where(eq(members.id, input.pickupMemberId))
          .limit(1);
        return {
          verification: 'authorized_pickup',
          releasedTo: m ? `${m.firstName} ${m.lastName}` : (pickup.fullName ?? 'Authorized pickup'),
          authorizedPickupId: pickup.id,
        };
      }

      const [guardian] = await tx
        .select({ firstName: members.firstName, lastName: members.lastName })
        .from(childGuardians)
        .innerJoin(members, eq(members.id, childGuardians.guardianMemberId))
        .where(and(eq(childGuardians.childId, childId), eq(childGuardians.guardianMemberId, input.pickupMemberId)))
        .limit(1);
      if (guardian) {
        return { verification: 'guardian', releasedTo: `${guardian.firstName} ${guardian.lastName}` };
      }
      return null;
    }

    // 2. Named-contact / phone match against VERIFIED authorized pickups.
    const normaliseName = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
    const digits = (v: string) => v.replace(/\D+/g, '');

    const candidates = await tx
      .select({
        id: authorizedPickups.id,
        fullName: authorizedPickups.fullName,
        phone: authorizedPickups.phone,
        pickupMemberId: authorizedPickups.pickupMemberId,
      })
      .from(authorizedPickups)
      .where(and(eq(authorizedPickups.childId, childId), eq(authorizedPickups.verificationStatus, 'verified')));

    for (const candidate of candidates) {
      if (input.pickupName && candidate.fullName && normaliseName(input.pickupName) === normaliseName(candidate.fullName)) {
        return { verification: 'authorized_pickup', releasedTo: candidate.fullName, authorizedPickupId: candidate.id };
      }
      if (input.pickupPhone && candidate.phone) {
        const a = digits(input.pickupPhone);
        const b = digits(candidate.phone);
        // Exact match, or same number with/without country prefix (2547… vs 07…).
        if (a.length >= 9 && b.length >= 9 && (a === b || a.slice(-9) === b.slice(-9))) {
          return {
            verification: 'authorized_pickup',
            releasedTo: candidate.fullName ?? input.pickupPhone,
            authorizedPickupId: candidate.id,
          };
        }
      }
      // Named member pickups can also be matched by their member name.
      if (input.pickupName && candidate.pickupMemberId) {
        const [m] = await tx
          .select({ firstName: members.firstName, lastName: members.lastName })
          .from(members)
          .where(eq(members.id, candidate.pickupMemberId))
          .limit(1);
        if (m && normaliseName(input.pickupName) === normaliseName(`${m.firstName} ${m.lastName}`)) {
          return { verification: 'authorized_pickup', releasedTo: `${m.firstName} ${m.lastName}`, authorizedPickupId: candidate.id };
        }
      }
    }

    // 3. Guardian by name.
    if (input.pickupName) {
      const guardians = await tx
        .select({ firstName: members.firstName, lastName: members.lastName })
        .from(childGuardians)
        .innerJoin(members, eq(members.id, childGuardians.guardianMemberId))
        .where(eq(childGuardians.childId, childId));
      const wanted = normaliseName(input.pickupName);
      const guardian = guardians.find((g) => normaliseName(`${g.firstName} ${g.lastName}`) === wanted);
      if (guardian) {
        return { verification: 'guardian', releasedTo: `${guardian.firstName} ${guardian.lastName}` };
      }
    }

    return null;
  }

  // ── Authorized pickup management ─────────────────────────────────────────

  async listPickups(tenantId: string, userId: string, childId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: authorizedPickups.id,
          pickupMemberId: authorizedPickups.pickupMemberId,
          fullName: authorizedPickups.fullName,
          phone: authorizedPickups.phone,
          verificationStatus: authorizedPickups.verificationStatus,
          verifiedAt: authorizedPickups.verifiedAt,
          memberFirstName: members.firstName,
          memberLastName: members.lastName,
        })
        .from(authorizedPickups)
        .leftJoin(members, eq(members.id, authorizedPickups.pickupMemberId))
        .where(eq(authorizedPickups.childId, childId))
        .orderBy(desc(authorizedPickups.verifiedAt));
      return {
        items: rows.map((r) => ({
          ...r,
          displayName: r.memberFirstName ? `${r.memberFirstName} ${r.memberLastName}` : r.fullName,
        })),
      };
    }, userId);
  }

  async addPickup(
    tenantId: string,
    userId: string,
    childId: string,
    input: { pickupMemberId?: string; fullName?: string; phone?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [created] = await tx
        .insert(authorizedPickups)
        .values({
          tenantId,
          childId,
          pickupMemberId: input.pickupMemberId,
          fullName: input.fullName,
          phone: input.phone,
          verificationStatus: 'pending',
        })
        .returning();
      return created;
    }, userId);
  }

  /** Mark identity as verified (guardian confirmed in person / by phone). */
  async verifyPickup(tenantId: string, userId: string, pickupId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(authorizedPickups)
        .set({ verificationStatus: 'verified', verifiedAt: new Date() })
        .where(and(eq(authorizedPickups.id, pickupId), eq(authorizedPickups.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Authorized pickup not found.');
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
          releaseVerification: childCheckins.releaseVerification,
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
