import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
} from '@church-connect/auth';
import {
  type Db,
  invitations,
  permissions as permissionsTable,
  rolePermissions,
  roles,
  runAsTenant,
  runWithContext,
  sessions,
  tenantMemberships,
  userProfiles,
  userRoles,
  users,
  tenants,
  dataSubjectRequests,
} from '@church-connect/database';
import { permissions as permKeys, rolePermissions as rolePermJoin, roles as rolesTable } from '@church-connect/database';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';
import { MailService, staffInviteMessage } from '../../common/mail.service';

/** Invitation lifetime: one week (audit round 3, C8). */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Staff management (audit round 3, C8): a church must be able to ADD a
 * treasurer and CUT OFF a departed staff member through the product, not
 * only through the onboarding script. Flows: invite (hashed single-use
 * token) → accept (password + role + membership) → role assignment →
 * suspend/deactivate (sessions die immediately).
 */
@Injectable()
export class StaffService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  private get secret(): string {
    return process.env.JWT_SECRET!;
  }

  /** Staff listing: every active/suspended membership with its user + role. */
  async list(tenantId: string, userId: string) {
    return runWithContext(this.db, { userId, tenantId }, async (tx) => {
      const membershipRows = await tx
        .select({
          userId: tenantMemberships.userId,
          status: tenantMemberships.status,
          isOwner: tenantMemberships.isOwner,
          email: users.email,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
          accountStatus: users.status,
          mfaEnabledAt: users.mfaEnabledAt,
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
        .where(eq(tenantMemberships.tenantId, tenantId))
        .orderBy(desc(tenantMemberships.joinedAt));

      const roleRows = await tx
        .select({
          userId: userRoles.userId,
          roleKey: roles.key,
          roleName: roles.name,
        })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(eq(userRoles.tenantId, tenantId));

      return membershipRows.map((m) => {
        const role = roleRows.find((r) => r.userId === m.userId);
        return {
          userId: m.userId,
          email: m.email,
          name: [m.firstName, m.lastName].filter(Boolean).join(' ') || m.email,
          membershipStatus: m.status,
          accountStatus: m.accountStatus,
          isOwner: m.isOwner,
          mfaEnabled: Boolean(m.mfaEnabledAt),
          role: role ? { key: role.roleKey, name: role.roleName } : null,
        };
      });
    });
  }

  /** Outstanding (unaccepted, unexpired) invitations for this tenant. */
  async listInvites(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .select({
          id: invitations.id,
          email: invitations.email,
          roleKey: roles.key,
          invitedBy: invitations.invitedBy,
          expiresAt: invitations.expiresAt,
          createdAt: invitations.createdAt,
        })
        .from(invitations)
        .leftJoin(roles, eq(roles.id, invitations.roleId))
        .where(
          and(
            eq(invitations.tenantId, tenantId),
            isNull(invitations.acceptedAt),
            sql`${invitations.expiresAt} > now()`,
          ),
        )
        .orderBy(desc(invitations.createdAt)),
    );
  }

  /**
   * Create a staff invitation. Only the token HASH is stored; the raw token
   * goes to the invitee's email (dev/demo: also in the response). The role
   * must exist in this tenant's role catalog.
   */
  /**
   * Audit round 4, N3: privilege containment — the actor may only invite
   * for roles whose permissions they ALREADY hold. Ownership is never
   * grantable through staff routes (it is the tenant's trust anchor).
   */
  private async assertGrantableRole(
    tenantId: string,
    roleKey: string,
    actorPermissions: Set<string>,
  ): Promise<{ id: string; key: string }> {
    if (roleKey === 'church_owner') {
      throw new ForbiddenException(
        'Ownership cannot be granted through staff management — use the platform onboarding/transfer process.',
      );
    }
    const role = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ id: roles.id, key: roles.key })
        .from(roles)
        .where(and(eq(roles.tenantId, tenantId), eq(roles.key, roleKey)))
        .limit(1);
      if (!row) return null;
      const perms = await tx
        .select({ key: permissionsTable.key })
        .from(rolePermissions)
        .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
        .where(eq(rolePermissions.roleId, row.id));
      return { ...row, permissions: perms.map((perm) => perm.key) };
    });
    if (!role) {
      throw new NotFoundException(`Role "${roleKey}" does not exist in this church.`);
    }
    const missing = role.permissions.filter((key) => !actorPermissions.has(key));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `You may only grant roles whose permissions you already hold (this role adds ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}).`,
      );
    }
    return { id: role.id, key: role.key };
  }

  async createInvite(
    tenantId: string,
    userId: string,
    input: { email: string; roleKey: string },
    actorPermissions: Set<string>,
  ): Promise<{ id: string; email: string; roleKey: string; expiresAt: string; token?: string }> {
    // N4 (re-audit): production refuses to mint an invitation that could
    // never reach its recipient.
    this.mail.assertConfiguredForProduction();
    const role = await this.assertGrantableRole(tenantId, input.roleKey, actorPermissions);

    // One outstanding invitation per email per tenant.
    const existing = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ id: invitations.id })
        .from(invitations)
        .where(
          and(
            eq(invitations.tenantId, tenantId),
            eq(invitations.email, input.email.toLowerCase()),
            isNull(invitations.acceptedAt),
            sql`${invitations.expiresAt} > now()`,
          ),
        )
        .limit(1);
      return row ?? null;
    });
    if (existing) throw new ConflictException('An outstanding invitation for this email already exists (revoke it first).');

    const token = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const [invite] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .insert(invitations)
        .values({
          tenantId,
          email: input.email.toLowerCase(),
          roleId: role.id,
          invitedBy: userId,
          token: hashToken(token), // sha256 — the raw token never touches the database
          expiresAt,
        })
        .returning({ id: invitations.id }),
    );

    await this.audit.record({
      action: 'staff.invite_created',
      tenantId,
      actorId: userId,
      resourceType: 'invitation',
      resourceId: invite.id,
      metadata: { email: input.email, roleKey: input.roleKey, expiresAt: expiresAt.toISOString() },
    });

    // N4 (re-audit): the invitation is DELIVERED — the token reaches the
    // invitee by email (SMTP in production, injected transport in tests,
    // logged in development).
    const [church] = await runAsTenant(this.db, tenantId, async (tx) =>
      tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    );
    await this.mail.send(staffInviteMessage(input.email.toLowerCase(), church?.name ?? 'your church', token));

    return {
      id: invite.id,
      email: input.email,
      roleKey: input.roleKey,
      expiresAt: expiresAt.toISOString(),
      // Dev/demo only: production delivers the link by email and NEVER
      // returns the token in a response.
      ...(process.env.NODE_ENV !== 'production' ? { token } : {}),
    };
  }

  /** Revoke (cancel) an outstanding invitation. */
  async revokeInvite(tenantId: string, userId: string, inviteId: string): Promise<void> {
    const revoked = await runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .update(invitations)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(
          and(
            eq(invitations.id, inviteId),
            eq(invitations.tenantId, tenantId),
            isNull(invitations.acceptedAt),
          ),
        )
        .returning({ id: invitations.id }),
    );
    if (revoked.length === 0) throw new NotFoundException('Invitation not found or already used.');
    await this.audit.record({
      action: 'staff.invite_revoked',
      tenantId,
      actorId: userId,
      resourceType: 'invitation',
      resourceId: inviteId,
    });
  }

  /**
   * Accept an invitation (public route, single-use token). The invitee sets
   * their own password. Email control is proven by holding the token, so
   * the account is created verified. Existing accounts are linked, not
   * duplicated. Returns a fresh session so they land signed in.
   *
   * The token handshake goes through SECURITY DEFINER functions
   * (policy 0014): the invitations table is tenant-RLS-scoped for staff
   * routes, but the accept flow has NO tenant context yet — possession of
   * the unguessable 256-bit token hash is the authorization, and the
   * consume step is atomic (exactly one accept wins).
   */
  async acceptInvite(
    input: { token: string; password: string; firstName: string; lastName: string },
    ip?: string,
  ): Promise<
    | { userId: string; email: string; tenantId: string; linked: true; mustSignIn: true }
    | { userId: string; email: string; tenantId: string; linked: false; mustSignIn: false; accessToken: string; refreshToken: string }
  > {
    const tokenHash = hashToken(input.token);
    const lookup = await this.db.execute(
      sql`SELECT * FROM lookup_invitation_by_token(${tokenHash})`,
    );
    const rows = (lookup as unknown as { rows: { id: string; tenant_id: string; email: string; role_id: string | null; expires_at: string }[] }).rows ?? [];
    const inv = rows[0];
    if (!inv) {
      throw new UnauthorizedException('This invitation is invalid, already used or expired. Ask your administrator for a new one.');
    }
    const invTenantId: string = inv.tenant_id;
    const invEmail: string = inv.email;

    // Find the account (created below if it does not exist).
    const existing = await this.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, invEmail))
      .limit(1);
    let userRow = existing[0];

    // For an EXISTING account, ownership is proven BEFORE the invitation is
    // consumed — a wrong first attempt must not burn the invite (audit
    // round 4, N4 flow bug).
    if (userRow) {
      const passwordOk = await verifyPassword(input.password, userRow.passwordHash).catch(() => false);
      if (!passwordOk) {
        throw new UnauthorizedException(
          'An account with this email already exists — provide ITS password to link your church membership, or sign in instead.',
        );
      }
      const already = await this.db
        .select({ id: tenantMemberships.id })
        .from(tenantMemberships)
        .where(and(eq(tenantMemberships.userId, userRow.id), eq(tenantMemberships.tenantId, invTenantId)))
        .limit(1);
      if (already.length > 0) {
        throw new ConflictException('This account already belongs to the church. Sign in instead.');
      }
    }

    // Atomically consume the invitation — exactly one accept wins.
    const consumed = await this.db.execute(sql`SELECT consume_invitation(${tokenHash}) AS ok`);
    const ok = ((consumed as unknown as { rows: { ok: boolean }[] }).rows ?? [])[0]?.ok;
    if (!ok) {
      throw new ConflictException('This invitation was just used. Please sign in instead.');
    }

    if (userRow) {
      // N4: ownership proven above; membership is linked and NO session is
      // handed out — possession of an invitation token must never sign you
      // into someone else's account (or skip their MFA). They sign in
      // through the normal flow afterwards.
      await this.db
        .update(users)
        .set({ emailVerifiedAt: sql`COALESCE(${users.emailVerifiedAt}, now())`, updatedAt: new Date() })
        .where(eq(users.id, userRow.id));
      await this.db
        .update(userProfiles)
        .set({
          firstName: sql`COALESCE(NULLIF(${userProfiles.firstName}, ''), ${input.firstName})`,
          lastName: sql`COALESCE(NULLIF(${userProfiles.lastName}, ''), ${input.lastName})`,
        })
        .where(eq(userProfiles.userId, userRow.id));
    } else {
      const passwordHash = await hashPassword(input.password);
      const [created] = await this.db
        .insert(users)
        .values({
          email: invEmail,
          passwordHash,
          status: 'active',
          emailVerifiedAt: new Date(),
          passwordChangedAt: new Date(),
        })
        .returning({ id: users.id, email: users.email, passwordHash: users.passwordHash });
      userRow = created;
      await this.db.insert(userProfiles).values({
        userId: userRow.id,
        firstName: input.firstName,
        lastName: input.lastName,
        displayName: `${input.firstName} ${input.lastName}`,
      });
    }

    // Membership + role.
    await runAsTenant(this.db, invTenantId, async (tx) => {
      await tx.insert(tenantMemberships).values({
        userId: userRow.id,
        tenantId: invTenantId,
        status: 'active',
        isOwner: false,
      });
      if (inv.role_id) {
        await tx.insert(userRoles).values({
          userId: userRow.id,
          roleId: inv.role_id,
          tenantId: invTenantId,
          grantedBy: null,
        });
      }
    }, userRow.id);

    await this.audit.record({
      action: 'staff.invite_accepted',
      tenantId: invTenantId,
      actorId: userRow.id,
      actorEmail: userRow.email,
      resourceType: 'invitation',
      resourceId: inv.id,
      ip,
    });

    if (existing.length > 0) {
      // N4: existing account — membership linked, but NO session: sign in
      // normally (password + MFA apply).
      return {
        userId: userRow.id,
        email: userRow.email,
        tenantId: invTenantId,
        linked: true as const,
        mustSignIn: true as const,
      };
    }

    // New account: the token proved email control, so the account is
    // created verified and lands signed in (they just set the password).
    const refreshToken = generateOpaqueToken();
    const [session] = await this.db
      .insert(sessions)
      .values({
        userId: userRow.id,
        tenantId: invTenantId,
        refreshTokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      })
      .returning({ id: sessions.id });
    const { token } = await signAccessToken(
      {
        sub: userRow.id,
        email: userRow.email,
        name: `${input.firstName} ${input.lastName}`,
        tenantId: invTenantId,
        sid: session.id,
      },
      this.secret,
    );

    return {
      userId: userRow.id,
      email: userRow.email,
      tenantId: invTenantId,
      linked: false as const,
      mustSignIn: false as const,
      accessToken: token,
      refreshToken,
    };
  }

  /**
   * Change a staff member's role (their single tenant role is replaced).
   * Owners cannot have their role changed by non-owner flows — ownership is
   * the bootstrap trust anchor.
   */
  async changeRole(
    tenantId: string,
    actorId: string,
    targetUserId: string,
    input: { roleKey: string },
    actorPermissions: Set<string>,
  ): Promise<void> {
    // Audit round 4, N3: never edit your own access.
    if (actorId === targetUserId) {
      throw new ForbiddenException('You cannot change your own role — ask another owner/administrator.');
    }
    const target = await runWithContext(this.db, { userId: actorId, tenantId }, async (tx) => {
      const [row] = await tx
        .select({ isOwner: tenantMemberships.isOwner, userId: tenantMemberships.userId })
        .from(tenantMemberships)
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.userId, targetUserId)))
        .limit(1);
      return row ?? null;
    });
    if (!target) throw new NotFoundException('This person is not a staff member of this church.');
    if (target.isOwner) {
      throw new ForbiddenException('The owner role is tied to church ownership and cannot be reassigned here.');
    }

    // N3: containment — only roles whose permissions the actor already holds.
    const role = await this.assertGrantableRole(tenantId, input.roleKey, actorPermissions);

    // Re-audit (demotion guard): the actor must also hold every permission
    // of the target's CURRENT role. The old check covered only the new role,
    // so an administrator could demote a senior pastor — changing someone
    // whose pastoral and safeguarding access exceeded their own.
    const currentPerms = await runWithContext(this.db, { userId: actorId, tenantId }, async (tx) =>
      tx
        .selectDistinct({ key: permKeys.key })
        .from(userRoles)
        .innerJoin(rolesTable, eq(rolesTable.id, userRoles.roleId))
        .innerJoin(rolePermJoin, eq(rolePermJoin.roleId, rolesTable.id))
        .innerJoin(permKeys, eq(permKeys.id, rolePermJoin.permissionId))
        .where(and(eq(userRoles.tenantId, tenantId), eq(userRoles.userId, targetUserId))),
    );
    const exceeding = currentPerms.map((r) => r.key).filter((key) => !actorPermissions.has(key));
    if (exceeding.length > 0) {
      throw new ForbiddenException(
        "This person's current role has permissions you do not hold (e.g. pastoral, welfare or " +
          "safeguarding access) — another owner or administrator must make this change.",
      );
    }

    await runAsTenant(this.db, tenantId, async (tx) => {
      // Replace their single role for this tenant (audit the change).
      await tx
        .delete(userRoles)
        .where(and(eq(userRoles.tenantId, tenantId), eq(userRoles.userId, targetUserId)));
      await tx.insert(userRoles).values({
        userId: targetUserId,
        roleId: role.id,
        tenantId,
        grantedBy: actorId,
      });
    }, actorId);

    await this.audit.record({
      action: 'staff.role_changed',
      tenantId,
      actorId,
      resourceType: 'user',
      resourceId: targetUserId,
      metadata: { newRoleKey: input.roleKey },
    });
  }

  /**
   * Suspend or re-activate a staff member's MEMBERSHIP. Suspending revokes
   * all their sessions immediately (H4's per-request check makes the cut-off
   * instant) and blocks tenant access; their account (and login to other
   * churches) is untouched.
   */
  async setMembershipStatus(
    tenantId: string,
    actorId: string,
    targetUserId: string,
    input: { status: 'active' | 'suspended' },
  ): Promise<void> {
    if (actorId === targetUserId && input.status === 'suspended') {
      throw new ForbiddenException('You cannot suspend your own membership.');
    }
    const updated = await runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .update(tenantMemberships)
        .set({ status: input.status })
        .where(
          and(
            eq(tenantMemberships.tenantId, tenantId),
            eq(tenantMemberships.userId, targetUserId),
            eq(tenantMemberships.isOwner, false),
          ),
        )
        .returning({ userId: tenantMemberships.userId }),
    );
    if (updated.length === 0) {
      throw targetUserId === actorId
        ? new ForbiddenException('You cannot suspend your own membership.')
        : new NotFoundException('Staff member not found (owners cannot be suspended here).');
    }

    if (input.status === 'suspended') {
      await this.db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, targetUserId), isNull(sessions.revokedAt)));
    }

    await this.audit.record({
      action: input.status === 'suspended' ? 'staff.suspended' : 'staff.reactivated',
      tenantId,
      actorId,
      resourceType: 'user',
      resourceId: targetUserId,
      metadata: { membershipStatus: input.status, sessionsRevoked: input.status === 'suspended' },
    });
  }

  /**
   * Remove a departed staff member from THIS church (audit round 4, N7):
   * the membership and its roles are removed and their sessions die — but
   * the ACCOUNT itself is untouched, so one church's decision never locks a
   * person out of their other churches. Owner memberships are protected.
   */
  async deactivateAccount(tenantId: string, actorId: string, targetUserId: string): Promise<void> {
    if (targetUserId === actorId) {
      throw new ForbiddenException('You cannot remove your own membership — transfer ownership first.');
    }
    const target = await runWithContext(this.db, { userId: actorId, tenantId }, async (tx) => {
      const [row] = await tx
        .select({ isOwner: tenantMemberships.isOwner, userId: tenantMemberships.userId })
        .from(tenantMemberships)
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.userId, targetUserId)))
        .limit(1);
      return row ?? null;
    });
    if (!target) throw new NotFoundException('Staff member not found.');
    if (target.isOwner) throw new ForbiddenException('Owner memberships cannot be removed through staff management.');

    await runAsTenant(this.db, tenantId, async (tx) => {
      await tx
        .delete(userRoles)
        .where(and(eq(userRoles.tenantId, tenantId), eq(userRoles.userId, targetUserId)));
      await tx
        .delete(tenantMemberships)
        .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.userId, targetUserId)));
    }, actorId);

    // Access dies now (H4): the per-request session check plus revoked
    // sessions end their church access immediately.
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, targetUserId), isNull(sessions.revokedAt)));

    await this.audit.record({
      action: 'staff.removed_from_church',
      tenantId,
      actorId,
      resourceType: 'user',
      resourceId: targetUserId,
      metadata: { membershipRemoved: true, rolesRemoved: true, allSessionsRevoked: true, accountUntouched: true },
    });
  }

  /** The tenant's role catalog (for pickers + validation). */
  async listRoles(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) =>
      tx
        .select({ key: roles.key, name: roles.name, description: roles.description })
        .from(roles)
        .where(eq(roles.tenantId, tenantId))
        .orderBy(roles.name),
    );
  }
  // ── H9 (audit 1): data-subject request processing ──────────────────────

  /** Staff view of every data-subject request in this church (Kenya DPA). */
  async listDataSubjectRequests(tenantId: string, userId: string) {
    return runAsTenant(this.db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          id: dataSubjectRequests.id,
          requestType: dataSubjectRequests.requestType,
          status: dataSubjectRequests.status,
          note: dataSubjectRequests.note,
          createdAt: dataSubjectRequests.createdAt,
          resolvedAt: dataSubjectRequests.resolvedAt,
          memberName: sql<string | null>`(
            SELECT m.first_name || ' ' || m.last_name FROM members m
             WHERE m.user_id = ${dataSubjectRequests.userId} AND m.tenant_id = ${tenantId} LIMIT 1
          )`,
        })
        .from(dataSubjectRequests)
        .where(eq(dataSubjectRequests.tenantId, tenantId))
        .orderBy(desc(dataSubjectRequests.createdAt))
        .limit(200);
      return { items: rows };
    }, userId);
  }

  /**
   * H9: resolve a request (completed / rejected / back to in_progress).
   * The member sees the new status through their own /me/data-requests.
   */
  async resolveDataSubjectRequest(
    tenantId: string,
    userId: string,
    requestId: string,
    decision: { status: 'in_progress' | 'completed' | 'rejected'; note?: string },
  ) {
    const updated = await runAsTenant(this.db, tenantId, async (tx) => {
      const [row] = await tx
        .update(dataSubjectRequests)
        .set({
          status: decision.status,
          resolvedAt: decision.status === 'completed' || decision.status === 'rejected' ? new Date() : null,
        })
        .where(and(eq(dataSubjectRequests.id, requestId), eq(dataSubjectRequests.tenantId, tenantId)))
        .returning();
      return row ?? null;
    }, userId);
    if (!updated) throw new NotFoundException('Data-subject request not found.');
    await this.audit.record({
      action: 'compliance.data_subject_request_resolved',
      tenantId,
      actorId: userId,
      resourceType: 'data_subject_request',
      resourceId: requestId,
      metadata: { status: decision.status, note: decision.note ?? null },
    });
    return updated;
  }

}
