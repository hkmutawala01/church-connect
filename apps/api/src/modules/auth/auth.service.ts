import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  DEVELOPMENT_ENCRYPTION_KEY,
  decryptContent,
  encryptContent,
  generateBackupCodes,
  generateOpaqueToken,
  generateTotpSecret,
  hashBackupCode,
  hashPassword,
  hashToken,
  signAccessToken,
  signMfaToken,
  REFRESH_TOKEN_TTL_MS,
  ACCESS_TOKEN_TTL_SECONDS,
  totpProvisioningUri,
  verifyMfaToken,
  verifyPassword,
  verifyTotp,
} from '@church-connect/auth';
import {
  type Db,
  mfaBackupCodes,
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
  LoginResult,
  MembershipInfo,
  MfaEnrollment,
  MfaLoginResult,
  MfaStatus,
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

  private get encryptionKey(): string {
    return process.env.ENCRYPTION_KEY || DEVELOPMENT_ENCRYPTION_KEY;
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

  async login(input: { email: string; password: string; ip?: string; userAgent?: string }): Promise<LoginResult> {
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
        status: users.status,
        isPlatformUser: users.isPlatformUser,
        mfaEnabledAt: users.mfaEnabledAt,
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

    // Password correct but TOTP enabled: no session is created yet. Issue a
    // 5-minute challenge token that only grants the right to submit one code.
    if (user.mfaEnabledAt) {
      const mfaToken = await signMfaToken({ sub: user.id, email: user.email }, this.secret);
      return { mfaRequired: true, mfaToken };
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

  /**
   * Second factor: verifies the challenge token from login() plus a TOTP
   * code or a single-use backup code, and only then creates the session.
   * Rate limiting happens in the controller (per-user, per-IP).
   */
  async loginMfa(input: {
    mfaToken: string;
    code: string;
    ip?: string;
    userAgent?: string;
  }): Promise<MfaLoginResult> {
    let claims;
    try {
      claims = await verifyMfaToken(input.mfaToken, this.secret);
    } catch {
      throw new UnauthorizedException('This code request has expired. Please sign in again.');
    }

    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
        isPlatformUser: users.isPlatformUser,
        mfaSecret: users.mfaSecret,
        mfaEnabledAt: users.mfaEnabledAt,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, claims.sub))
      .limit(1);

    const user = rows[0];
    if (!user || !user.mfaEnabledAt || !user.mfaSecret) {
      throw new UnauthorizedException('Multi-factor authentication is not enabled for this account.');
    }
    if (user.status !== 'active') {
      throw new UnauthorizedException('This account is not active.');
    }

    const secret = decryptContent(user.mfaSecret, this.encryptionKey);
    const codeOk = verifyTotp(secret, input.code);
    const backupUsed = codeOk ? false : await this.redeemBackupCode(user.id, input.code);
    if (!codeOk && !backupUsed) {
      throw new UnauthorizedException('Invalid verification code.');
    }

    const issued = await this.createSession(user.id, null, input.ip, input.userAgent);
    const memberships = await this.getMemberships(user.id);
    await this.audit.record({
      action: backupUsed ? 'auth.login_mfa_backup' : 'auth.login_mfa',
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

  /** Atomically consumes a backup code; returns false when invalid/used. */
  private async redeemBackupCode(userId: string, code: string): Promise<boolean> {
    const redeemed = await this.db
      .update(mfaBackupCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(mfaBackupCodes.userId, userId),
          eq(mfaBackupCodes.codeHash, hashBackupCode(code)),
          isNull(mfaBackupCodes.usedAt),
        ),
      )
      .returning({ id: mfaBackupCodes.id });
    return redeemed.length > 0;
  }

  // ── MFA enrollment (self-service) ─────────────────────────────────────

  async mfaStatus(userId: string): Promise<MfaStatus> {
    const [row] = await this.db
      .select({
        secret: users.mfaSecret,
        enabledAt: users.mfaEnabledAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const remaining = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(mfaBackupCodes)
      .where(and(eq(mfaBackupCodes.userId, userId), isNull(mfaBackupCodes.usedAt)));
    return {
      enabled: Boolean(row?.enabledAt),
      pending: Boolean(row?.secret) && !row?.enabledAt,
      backupCodesRemaining: remaining[0]?.count ?? 0,
    };
  }

  /**
   * Step 1: generates and stores an encrypted secret in the PENDING state
   * (mfa_enabled_at stays null until the first code confirms possession).
   */
  async mfaEnroll(userId: string, userEmail: string): Promise<MfaEnrollment> {
    const [existing] = await this.db
      .select({ enabledAt: users.mfaEnabledAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (existing?.enabledAt) {
      throw new ConflictException('Multi-factor authentication is already enabled.');
    }
    const secret = generateTotpSecret();
    await this.db
      .update(users)
      .set({ mfaSecret: encryptContent(secret, this.encryptionKey), updatedAt: new Date() })
      .where(eq(users.id, userId));
    await this.audit.record({
      action: 'auth.mfa_enroll',
      actorId: userId,
      actorEmail: userEmail,
      resourceType: 'user',
      resourceId: userId,
    });
    return {
      secret,
      provisioningUri: totpProvisioningUri(secret, userEmail, 'Church Connect'),
    };
  }

  /**
   * Step 2: confirms enrollment with the code the authenticator app shows,
   * flips mfa_enabled_at, and issues one-time backup codes.
   */
  async mfaActivate(userId: string, userEmail: string, code: string): Promise<{ backupCodes: string[] }> {
    const [row] = await this.db
      .select({ secret: users.mfaSecret, enabledAt: users.mfaEnabledAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!row?.secret || row.enabledAt) {
      throw new ConflictException('Start enrollment before activating.');
    }
    if (!verifyTotp(decryptContent(row.secret, this.encryptionKey), code)) {
      throw new UnauthorizedException('That code did not match. Check the clock on your device and try again.');
    }

    await this.db
      .update(users)
      .set({ mfaEnabledAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, userId));

    const backupCodes = generateBackupCodes();
    await this.db.delete(mfaBackupCodes).where(eq(mfaBackupCodes.userId, userId));
    await this.db.insert(mfaBackupCodes).values(
      backupCodes.map((code) => ({ userId, codeHash: hashBackupCode(code) })),
    );

    await this.audit.record({
      action: 'auth.mfa_activate',
      actorId: userId,
      actorEmail: userEmail,
      resourceType: 'user',
      resourceId: userId,
    });
    return { backupCodes };
  }

  /** Turn MFA off — requires the password AND a current code (root credentials). */
  async mfaDisable(userId: string, userEmail: string, input: { password: string; code?: string }): Promise<void> {
    const [row] = await this.db
      .select({ passwordHash: users.passwordHash, secret: users.mfaSecret, enabledAt: users.mfaEnabledAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!row?.enabledAt) {
      throw new ConflictException('Multi-factor authentication is not enabled.');
    }
    const passwordOk = await verifyPassword(input.password, row.passwordHash).catch(() => false);
    if (!passwordOk) {
      throw new UnauthorizedException('Invalid email or password.');
    }
    let codeOk = false;
    if (row.secret && input.code) {
      codeOk = verifyTotp(decryptContent(row.secret, this.encryptionKey), input.code)
        || await this.redeemBackupCode(userId, input.code);
    }
    if (!codeOk) {
      throw new UnauthorizedException('A current verification code is required to turn this off.');
    }

    await this.db
      .update(users)
      .set({ mfaSecret: null, mfaEnabledAt: null, updatedAt: new Date() })
      .where(eq(users.id, userId));
    await this.db.delete(mfaBackupCodes).where(eq(mfaBackupCodes.userId, userId));
    await this.audit.record({
      action: 'auth.mfa_disable',
      actorId: userId,
      actorEmail: userEmail,
      resourceType: 'user',
      resourceId: userId,
    });
  }

  /** New backup codes — invalidates all previous ones. Password required. */
  async mfaRegenerateBackupCodes(
    userId: string,
    userEmail: string,
    password: string,
  ): Promise<{ backupCodes: string[] }> {
    const [row] = await this.db
      .select({ passwordHash: users.passwordHash, enabledAt: users.mfaEnabledAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!row?.enabledAt) {
      throw new ConflictException('Multi-factor authentication is not enabled.');
    }
    const passwordOk = await verifyPassword(password, row.passwordHash).catch(() => false);
    if (!passwordOk) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const backupCodes = generateBackupCodes();
    await this.db.delete(mfaBackupCodes).where(eq(mfaBackupCodes.userId, userId));
    await this.db.insert(mfaBackupCodes).values(
      backupCodes.map((code) => ({ userId, codeHash: hashBackupCode(code) })),
    );
    await this.audit.record({
      action: 'auth.mfa_backup_regenerate',
      actorId: userId,
      actorEmail: userEmail,
      resourceType: 'user',
      resourceId: userId,
    });
    return { backupCodes };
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
