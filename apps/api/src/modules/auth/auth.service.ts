import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  REFRESH_TOKEN_TTL_MS,
  ACCESS_TOKEN_TTL_SECONDS,
  verifyPassword,
} from '@church-connect/auth';
import {
  type Db,
  permissions as permissionsTable,
  rolePermissions,
  roles,
  runWithContext,
  sessions,
  tenantMemberships,
  tenants,
  userProfiles,
  userRoles,
  users,
} from '@church-connect/database';
import type {
  AuthSession,
  AuthTokens,
  MembershipInfo,
  SessionUser,
} from '@church-connect/types';
import { DB } from '../../common/tokens';
import { AuditService } from '../../common/audit.service';

interface IssuedTokens {
  tokens: AuthTokens;
  sessionId: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  private get secret(): string {
    return process.env.JWT_SECRET!;
  }

  // ── Registration & login ───────────────────────────────────────────────

  async register(input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    ip?: string;
  }): Promise<{ user: SessionUser; tokens: AuthTokens }> {
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException('An account with this email already exists.');
    }

    const passwordHash = await hashPassword(input.password);
    const [user] = await this.db
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
        phone: input.phone,
        status: 'active',
      })
      .returning({ id: users.id, email: users.email });
    await this.db.insert(userProfiles).values({
      userId: user.id,
      firstName: input.firstName,
      lastName: input.lastName,
      displayName: `${input.firstName} ${input.lastName}`,
    });

    const issued = await this.createSession(user.id, null, input.ip);
    await this.audit.record({
      action: 'auth.register',
      actorId: user.id,
      actorEmail: user.email,
      resourceType: 'user',
      resourceId: user.id,
      ip: input.ip,
    });

    return {
      user: { id: user.id, email: user.email, name: `${input.firstName} ${input.lastName}`, isPlatformUser: false },
      tokens: issued.tokens,
    };
  }

  async login(input: { email: string; password: string; ip?: string; userAgent?: string }): Promise<{
    user: SessionUser;
    memberships: MembershipInfo[];
    tokens: AuthTokens;
  }> {
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
        status: users.status,
        isPlatformUser: users.isPlatformUser,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.email, input.email))
      .limit(1);

    const user = rows[0];
    const passwordOk = user
      ? await verifyPassword(input.password, user.passwordHash).catch(() => false)
      : await verifyPassword(input.password, 'scrypt$16384$8$1$AAAA$AAAA').catch(() => false);
    if (!user || !passwordOk) {
      // Uniform error — never reveal whether the email exists.
      throw new UnauthorizedException('Invalid email or password.');
    }
    if (user.status !== 'active') {
      throw new UnauthorizedException('This account is not active.');
    }

    const issued = await this.createSession(user.id, null, input.ip, input.userAgent);
    const memberships = await this.getMemberships(user.id);

    await this.audit.record({
      action: 'auth.login',
      actorId: user.id,
      actorEmail: user.email,
      resourceType: 'session',
      resourceId: issued.sessionId,
      ip: input.ip,
    });

    const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
    return {
      user: { id: user.id, email: user.email, name, isPlatformUser: user.isPlatformUser },
      memberships,
      tokens: issued.tokens,
    };
  }

  // ── Tenant selection ───────────────────────────────────────────────────

  /**
   * Selecting a tenant RE-VERIFIES the membership server-side. Only then is
   * the tenant claim signed into a fresh access token, and the session
   * remembers the active tenant for refresh flows. A user can never mint a
   * token for a church they do not belong to.
   */
  async selectTenant(
    userId: string,
    userEmail: string,
    userName: string,
    sessionId: string | null,
    input: { tenantId: string; ip?: string },
  ): Promise<{ session: AuthSession; tokens: { accessToken: string; accessExpiresAt: string } }> {
    const verified = await runWithContext(this.db, { userId }, async (tx) => {
      const rows = await tx
        .select({
          membershipStatus: tenantMemberships.status,
          tenantStatus: tenants.status,
          tenantId: tenants.id,
        })
        .from(tenantMemberships)
        .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
        .where(
          and(
            eq(tenantMemberships.userId, userId),
            eq(tenantMemberships.tenantId, input.tenantId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    });

    if (!verified || verified.membershipStatus !== 'active' || verified.tenantStatus !== 'active') {
      throw new ForbiddenException('You are not an active member of this church.');
    }

    if (sessionId) {
      await this.db
        .update(sessions)
        .set({ tenantId: verified.tenantId })
        .where(eq(sessions.id, sessionId));
    }

    const session = await this.buildSession(userId, userEmail, verified.tenantId);
    const { token, expiresAt } = await signAccessToken(
      {
        sub: userId,
        email: userEmail,
        name: userName,
        tenantId: verified.tenantId,
        sid: sessionId ?? undefined,
      },
      this.secret,
    );

    await this.audit.record({
      action: 'auth.select_tenant',
      tenantId: verified.tenantId,
      actorId: userId,
      actorEmail: userEmail,
      resourceType: 'tenant',
      resourceId: verified.tenantId,
      ip: input.ip,
    });

    return {
      session,
      tokens: { accessToken: token, accessExpiresAt: expiresAt.toISOString() },
    };
  }

  // ── Session info & refresh ─────────────────────────────────────────────

  async me(userId: string, userEmail: string, tenantId: string | null): Promise<AuthSession> {
    return this.buildSession(userId, userEmail, tenantId);
  }

  async refresh(input: { refreshToken?: string; ip?: string }): Promise<{
    user: SessionUser;
    membership: MembershipInfo | null;
    memberships: MembershipInfo[];
    tokens: AuthTokens;
  }> {
    const token = input.refreshToken;
    if (!token) throw new UnauthorizedException('No refresh token provided.');
    const tokenHash = hashToken(token);

    const rows = await this.db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        tenantId: sessions.tenantId,
        expiresAt: sessions.expiresAt,
        revokedAt: sessions.revokedAt,
        status: users.status,
        email: users.email,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        isPlatformUser: users.isPlatformUser,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(sessions.refreshTokenHash, tokenHash))
      .limit(1);

    const session = rows[0];
    if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }
    if (session.status !== 'active') {
      throw new UnauthorizedException('This account is not active.');
    }

    // Rotate the refresh token (single use).
    const newRefresh = generateOpaqueToken();
    await this.db
      .update(sessions)
      .set({ refreshTokenHash: hashToken(newRefresh), lastUsedAt: new Date() })
      .where(eq(sessions.id, session.id));

    const name =
      [session.firstName, session.lastName].filter(Boolean).join(' ') || session.email;
    const memberships = await this.getMemberships(session.userId);
    const membership =
      memberships.find((m) => m.tenant.id === session.tenantId) ?? null;

    const { token: accessToken, expiresAt } = await signAccessToken(
      {
        sub: session.userId,
        email: session.email,
        name,
        ...(session.tenantId ? { tenantId: session.tenantId } : {}),
        ...(session.isPlatformUser ? { platform: 'on' as const } : {}),
        sid: session.id,
      },
      this.secret,
    );

    return {
      user: { id: session.userId, email: session.email, name, isPlatformUser: session.isPlatformUser },
      membership,
      memberships,
      tokens: {
        accessToken,
        refreshToken: newRefresh,
        accessExpiresAt: expiresAt.toISOString(),
      },
    };
  }

  async logout(sessionId: string | null, refreshToken: string | null): Promise<void> {
    if (sessionId) {
      await this.db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.id, sessionId));
      return;
    }
    if (refreshToken) {
      await this.db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.refreshTokenHash, hashToken(refreshToken)));
    }
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async createSession(
    userId: string,
    tenantId: string | null,
    ip?: string,
    userAgent?: string,
  ): Promise<IssuedTokens> {
    const [session] = await this.db
      .insert(sessions)
      .values({
        userId,
        tenantId,
        refreshTokenHash: 'pending',
        userAgent,
        ip,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      })
      .returning({ id: sessions.id });

    const refreshToken = generateOpaqueToken();
    await this.db
      .update(sessions)
      .set({ refreshTokenHash: hashToken(refreshToken) })
      .where(eq(sessions.id, session.id));

    const tokens = await this.issueTokens(userId, tenantId, session.id);
    return { tokens: { ...tokens, refreshToken }, sessionId: session.id };
  }

  private async issueTokens(
    userId: string,
    tenantId: string | null,
    sessionId: string,
  ): Promise<{ accessToken: string; accessExpiresAt: string }> {
    const rows = await this.db
      .select({ email: users.email, isPlatformUser: users.isPlatformUser })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const user = rows[0];
    const { token, expiresAt } = await signAccessToken(
      {
        sub: userId,
        email: user.email,
        name: user.email,
        ...(tenantId ? { tenantId } : {}),
        ...(user.isPlatformUser ? { platform: 'on' as const } : {}),
        sid: sessionId,
      },
      this.secret,
      ACCESS_TOKEN_TTL_SECONDS,
    );
    return { accessToken: token, accessExpiresAt: expiresAt.toISOString() };
  }

  /** Full session snapshot: memberships, active membership and permissions. */
  private async buildSession(
    userId: string,
    userEmail: string,
    tenantId: string | null,
  ): Promise<AuthSession> {
    const [profileRow] = await this.db
      .select({
        email: users.email,
        isPlatformUser: users.isPlatformUser,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    const name =
      [profileRow?.firstName, profileRow?.lastName].filter(Boolean).join(' ') || userEmail;

    const memberships = await this.getMemberships(userId);
    const membership = tenantId
      ? (memberships.find((m) => m.tenant.id === tenantId) ?? null)
      : null;

    let permissions: string[] = [];
    if (tenantId) {
      permissions = await this.loadPermissionKeys(userId, tenantId);
    } else if (profileRow?.isPlatformUser) {
      permissions = await this.loadPlatformPermissionKeys(userId);
    }

    return {
      user: { id: userId, email: userEmail, name, isPlatformUser: profileRow?.isPlatformUser ?? false },
      membership,
      memberships,
      permissions,
    };
  }

  async getMemberships(userId: string): Promise<MembershipInfo[]> {
    return runWithContext(this.db, { userId }, async (tx) => {
      const membershipRows = await tx
        .select({
          tenantId: tenants.id,
          name: tenants.name,
          slug: tenants.slug,
          status: tenants.status,
          membershipStatus: tenantMemberships.status,
          isOwner: tenantMemberships.isOwner,
        })
        .from(tenantMemberships)
        .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
        .where(eq(tenantMemberships.userId, userId));

      const roleRows = await tx
        .select({
          tenantId: userRoles.tenantId,
          roleId: roles.id,
          roleKey: roles.key,
          roleName: roles.name,
        })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(eq(userRoles.userId, userId));

      return membershipRows.map((m) => {
        const role = roleRows.find((r) => r.tenantId === m.tenantId);
        return {
          tenant: { id: m.tenantId, name: m.name, slug: m.slug, status: m.status },
          status: m.membershipStatus,
          isOwner: m.isOwner,
          role: role ? { id: role.roleId, key: role.roleKey, name: role.roleName } : null,
        };
      });
    });
  }

  private async loadPermissionKeys(userId: string, tenantId: string): Promise<string[]> {
    const rows = await runWithContext(this.db, { userId, tenantId }, async (tx) =>
      tx
        .selectDistinct({ key: permissionsTable.key })
        .from(userRoles)
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
        .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
        .where(
          and(
            eq(userRoles.userId, userId),
            eq(userRoles.tenantId, tenantId),
          ),
        ),
    );
    return rows.map((r) => r.key);
  }

  private async loadPlatformPermissionKeys(userId: string): Promise<string[]> {
    const rows = await runWithContext(this.db, { userId }, async (tx) =>
      tx
        .selectDistinct({ key: permissionsTable.key })
        .from(userRoles)
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
        .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissions.permissionId))
        .where(
          and(
            eq(userRoles.userId, userId),
            isNull(userRoles.tenantId),
          ),
        ),
    );
    return rows.map((r) => r.key);
  }
}
