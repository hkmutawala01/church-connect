import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { createHash, randomInt, randomUUID } from 'node:crypto';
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

/** Pickup-code lifetime (hours): covers a full Sunday morning plus margin. */
const PICKUP_CODE_TTL_HOURS = Number(process.env.CHILD_PICKUP_CODE_TTL_HOURS ?? 14);
/** Wrong-code attempts before the check-in locks (brute-force ceiling ≈ 10⁶/5). */
const PICKUP_CODE_MAX_ATTEMPTS = 5;

/** Cryptographically random 6-digit code (000000–999999, uniform). */
function generatePickupCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Salted SHA-256: the stored value never reveals the code. */
function hashPickupCode(checkinId: string, code: string): string {
  return createHash('sha256').update(`${checkinId}:${code}`).digest('hex');
}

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

  /**
   * Check a child in and issue the guardian's one-time pickup code.
   * The plaintext code is returned EXACTLY ONCE (hand it to the guardian,
   * like a claim ticket); only its salted hash is stored.
   */
  async checkin(tenantId: string, userId: string, input: { childId: string; classroomId?: string }) {
    const pickupCode = generatePickupCode();
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + PICKUP_CODE_TTL_HOURS * 60 * 60 * 1000);
    let created;
    try {
      created = await runAsTenant(this.db, tenantId, async (tx) => {
        const [row] = await tx
          .insert(childCheckins)
          .values({
            id,
            tenantId,
            childId: input.childId,
            classroomId: input.classroomId,
            checkinDate: new Date().toISOString().slice(0, 10),
            pickupCodeHash: hashPickupCode(id, pickupCode),
            pickupCodeExpiresAt: expiresAt,
          })
          .returning();
        return row;
      }, userId);
    } catch (err) {
      // M13 (audit round 5): the partial unique index child_checkins_active_uq
      // makes a duplicate check-in impossible even under a race — two desks
      // (or a double-tap) can no longer mint two pickup codes.
      // drizzle wraps driver errors — the pg code may be on the cause.
      const pgCode =
        (err as { code?: string }).code ??
        (err as { cause?: { code?: string } }).cause?.code;
      if (pgCode === '23505') {
        throw new ConflictException('This child is already checked in today.');
      }
      throw err;
    }

    await this.audit.record({
      action: 'children.checkin',
      tenantId,
      actorId: userId,
      resourceType: 'child_checkin',
      resourceId: id,
      metadata: { childId: input.childId, codeIssued: true, codeExpiresAt: expiresAt.toISOString() },
    });

    // Never expose the hash; the code itself is shown this one time only.
    return { ...created, pickupCodeHash: undefined, pickupCode, pickupCodeExpiresAt: expiresAt };
  }

  /**
   * Secure checkout — possession of the one-time pickup CODE is the only
   * proof that releases a child.
   *
   * Knowing (or typing) an authorized pickup's name, phone number or member
   * id proves nothing about who is standing at the desk, so those are no
   * longer accepted as authorization — `collectedByName` is purely an
   * informational audit label. The code:
   *   - is issued to the guardian at check-in and never leaves this check-in;
   *   - is stored salted+hashed, so it cannot be read back;
   *   - expires (PICKUP_CODE_TTL) and locks after 5 wrong attempts;
   *   - is single-use: the hash is cleared the moment it releases a child.
   *
   * Emergencies (lost code, expired code) go through checkoutOverride with
   * the separate `children:override` permission and a mandatory reason.
   */
  async checkout(
    tenantId: string,
    userId: string,
    checkinId: string,
    input: { pickupCode: string; collectedByName?: string },
  ) {
    const releasedTo = input.collectedByName?.trim() || 'Code-verified collector';
    const candidateHash = hashPickupCode(checkinId, input.pickupCode);

    // ── ATOMIC RELEASE ─────────────────────────────────────────────────────
    // The release itself is ONE conditional UPDATE: it only matches while the
    // check-in is unreleased, the code hash is EXACTLY the presented code's
    // hash, the code is unexpired and not locked. The first request that
    // commits CLEARS the hash, so a concurrent duplicate — even with the
    // same valid code — matches zero rows. Exactly one release wins; there
    // is no read-validate-write window to race through.
    // Reserve one attempt BEFORE comparing the code, so parallel guesses
    // cannot all be tested against the same counter value.
    const reserved = await runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .update(childCheckins)
        .set({ pickupCodeAttempts: sql`${childCheckins.pickupCodeAttempts} + 1` })
        .where(
          and(
            eq(childCheckins.id, checkinId),
            eq(childCheckins.tenantId, tenantId),
            isNull(childCheckins.checkedOutAt),
            sql`${childCheckins.pickupCodeAttempts} < ${PICKUP_CODE_MAX_ATTEMPTS}`,
          ),
        )
        .returning({ id: childCheckins.id }),
    userId);

    const release = reserved.length === 0 ? null : await runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(childCheckins)
        .set({
          checkedOutAt: new Date(),
          releasedTo,
          releasedByUserId: userId,
          releaseVerification: 'pickup_code',
          pickupCodeHash: null, // single use — the code dies with this release
          pickupCodeExpiresAt: null,
        })
        .where(
          and(
            eq(childCheckins.id, checkinId),
            eq(childCheckins.tenantId, tenantId),
            isNull(childCheckins.checkedOutAt),
            eq(childCheckins.pickupCodeHash, candidateHash),
            sql`(${childCheckins.pickupCodeExpiresAt} IS NULL OR ${childCheckins.pickupCodeExpiresAt} > now())`,
          ),
        )
        .returning();
      return updated ?? null;
    }, userId);

    if (release) {
      await this.audit.record({
        action: 'children.checkout',
        tenantId,
        actorId: userId,
        resourceType: 'child_checkin',
        resourceId: checkinId,
        metadata: {
          childId: release.childId,
          releasedTo,
          verification: 'pickup_code',
        },
      });
      return release;
    }

    // The conditional update matched nothing — classify WHY (separate read)
    // and apply the side effects that must persist (attempt counting).
    const state = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({
          id: childCheckins.id,
          checkedOutAt: childCheckins.checkedOutAt,
          pickupCodeHash: childCheckins.pickupCodeHash,
          pickupCodeExpiresAt: childCheckins.pickupCodeExpiresAt,
          pickupCodeAttempts: childCheckins.pickupCodeAttempts,
        })
        .from(childCheckins)
        .where(and(eq(childCheckins.id, checkinId), eq(childCheckins.tenantId, tenantId)))
        .limit(1);
      return row ?? null;
    });

    if (!state) throw new NotFoundException('Check-in not found.');
    if (state.checkedOutAt) {
      // A concurrent request released this child first — its code is dead.
      throw new ConflictException('This check-in has already been released.');
    }
    if (!state.pickupCodeHash) {
      throw new ForbiddenException(
        'No pickup code is active for this check-in (never issued, already used, or legacy row). ' +
          "Release requires the guardian's code, or the children:override emergency flow.",
      );
    }
    if (reserved.length === 0) {
      throw new ForbiddenException('Too many wrong pickup codes — this check-in is locked. Use the children:override emergency flow.');
    }
    if (state.pickupCodeExpiresAt && state.pickupCodeExpiresAt.getTime() < Date.now()) {
      throw new ForbiddenException('The pickup code has expired. Use the children:override emergency flow.');
    }

    throw new ForbiddenException('Wrong pickup code.');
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

  // ── Authorized pickup management (registry: who MAY be given codes) ─────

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

  async updateChild(
    tenantId: string,
    userId: string,
    childId: string,
    input: { firstName?: string; lastName?: string; dateOfBirth?: string; notes?: string },
  ) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(children)
        .set({ ...input })
        .where(and(eq(children.id, childId), eq(children.tenantId, tenantId)))
        .returning();
      if (!updated) throw new NotFoundException('Child not found.');
      return updated;
    }, userId);
  }

  async deletePickup(tenantId: string, userId: string, childId: string, pickupId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const [deleted] = await tx
        .delete(authorizedPickups)
        .where(and(
          eq(authorizedPickups.id, pickupId),
          eq(authorizedPickups.childId, childId),
          eq(authorizedPickups.tenantId, tenantId),
        ))
        .returning({ id: authorizedPickups.id });
      if (!deleted) throw new NotFoundException('Authorized pickup not found.');
      return { ok: true };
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
          codeIssued: sql<boolean>`(child_checkins.pickup_code_hash IS NOT NULL AND child_checkins.pickup_code_expires_at > now())`,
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
