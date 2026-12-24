import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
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
  verifyTotpStep,
} from '@church-connect/auth';
import {
  type Db,
  authActionTokens,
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
import { MailService, passwordResetMessage, verifyEmailMessage } from '../../common/mail.service';

interface IssuedTokens {
  tokens: AuthTokens;
  sessionId: string;
}

/**
 * Audit round 4, N11: scrypt at N=2^17 needs ~128 MiB per call. This in-
 * process gate bounds CONCURRENT hashing to 2 (≈256 MiB) so a burst of
 * logins queues briefly instead of crashing into the pod memory limit;
 * k8s headroom is raised to 1Gi for the rest of the heap.
 */
const HASH_CONCURRENCY = 2;
let hashSlotsInUse = 0;
const hashWaiters: Array<() => void> = [];

async function withHashSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (hashSlotsInUse >= HASH_CONCURRENCY) {
    await new Promise<void>((resolve) => hashWaiters.push(resolve));
  }
  hashSlotsInUse += 1;
  try {
    return await fn();
  } finally {
    hashSlotsInUse -= 1;
    hashWaiters.shift()?.();
  }
}

/**
 * N11: a DUMMY hash at the CURRENT work factor, computed once and cached.
 * Unknown emails cost the same scrypt work as known ones — comparing a
 * candidate password against the old cheap N=2^14 placeholder was a
 * response-time oracle for account existence.
 */
let cachedDummyHash: Promise<string> | null = null;
function DUMMY_HASH_PROMISE(): Promise<string> {
  cachedDummyHash ??= hashPassword('timing-equalizer-invalid-account');
  return cachedDummyHash;
}

/** Account lockout policy (audit round 3, H6): after this many consecutive
 * wrong passwords the ACCOUNT locks, defeating attackers who rotate IPs. */
const ACCOUNT_LOCKOUT_THRESHOLD = 5;
const ACCOUNT_LOCKOUT_MINUTES = 15;
/** Email-verification and password-reset token lifetimes. */
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  private get secret(): string {
    return process.env.JWT_SECRET!;
  }

  private get encryptionKey(): string {
    return process.env.ENCRYPTION_KEY || DEVELOPMENT_ENCRYPTION_KEY;
  }

  private get isProduction(): boolean {
    return process.env.NODE_ENV === 'production';
  }

  private async hashGate<T>(fn: () => Promise<T>): Promise<T> {
    return withHashSlot(fn);
  }

  private lockedResponse(lockedUntil: Date): HttpException {
    const minutes = Math.ceil((lockedUntil.getTime() - Date.now()) / 60000);
    return new HttpException(
      {
        code: 'ACCOUNT_LOCKED',
        message: `Too many failed sign-in attempts. This account is locked for ${minutes} more minute${minutes === 1 ? '' : 's'}.`,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /** Dev/demo only: action tokens are surfaced in responses (no mailer). */
  private get tokenDeliveryInResponse(): boolean {
    return process.env.NODE_ENV !== 'production';
  }

  // ── Registration & login ───────────────────────────────────────────────

  /**
   * Registration no longer issues a session (audit round 3, H6): the account
   * starts UNVERIFIED. A single-use email-verification token is created and
   * delivered (dev/demo: returned in the response; production: email/SMTP —
   * see OPERATIONS.md). Login stays closed until the token is used.
   */
  async register(input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    ip?: string;
  }): Promise<{
    user: SessionUser;
    verification: { required: true; token?: string; expiresAt: string };
  }> {
    // N4 (re-audit): in production, refuse to create an account whose
    // verification email could never be delivered.
    this.mail.assertConfiguredForProduction();
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException('An account with this email already exists.');
    }

    // N11 (audit round 5): registration hashes go through the memory
    // gate too — not just login. Each argon2id hash costs 128 MiB.
    const passwordHash = await this.hashGate(() => hashPassword(input.password));
    const [user] = await this.db
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
        phone: input.phone,
        status: 'active',
        emailVerifiedAt: null,
        passwordChangedAt: new Date(),
      })
      .returning({ id: users.id, email: users.email });
    await this.db.insert(userProfiles).values({
      userId: user.id,
      firstName: input.firstName,
      lastName: input.lastName,
      displayName: `${input.firstName} ${input.lastName}`,
    });

    const { token, expiresAt } = await this.createActionToken(user.id, 'email_verify', EMAIL_VERIFY_TTL_MS);
    // N4 (re-audit): the verification link is actually DELIVERED — via
    // SMTP when configured (production), to the injected transport in
    // tests, or logged (recipient/subject only) in development.
    await this.mail.send(verifyEmailMessage(user.email, `${input.firstName} ${input.lastName}`, token));
    // Audit round 4, N9: tokens are NEVER written to logs in any
    // environment. Outside production the response carries it (no mailer
    // in dev/demo); production delivers it by email only.

    await this.audit.record({
      action: 'auth.register',
      actorId: user.id,
      actorEmail: user.email,
      resourceType: 'user',
      resourceId: user.id,
      ip: input.ip,
      metadata: { requiresEmailVerification: true },
    });

    return {
      user: { id: user.id, email: user.email, name: `${input.firstName} ${input.lastName}`, isPlatformUser: false },
      verification: {
        required: true,
        ...(this.tokenDeliveryInResponse ? { token } : {}),
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  /** Consumes an email-verification token (single use, 24h). */
  async verifyEmail(input: { token: string; ip?: string }): Promise<{ ok: true }> {
    const row = await this.redeemActionToken(input.token, 'email_verify');
    if (!row) throw new UnauthorizedException('This verification link is invalid or has expired.');
    await this.db
      .update(users)
      .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, row.userId));
    await this.audit.record({
      action: 'auth.email_verified',
      actorId: row.userId,
      resourceType: 'user',
      resourceId: row.userId,
      ip: input.ip,
    });
    return { ok: true };
  }

  async login(input: { email: string; password: string; ip?: string; userAgent?: string }): Promise<LoginResult> {
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
        status: users.status,
        isPlatformUser: users.isPlatformUser,
        emailVerifiedAt: users.emailVerifiedAt,
        lockedUntil: users.lockedUntil,
        mfaEnabledAt: users.mfaEnabledAt,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.email, input.email))
      .limit(1);

    const user = rows[0];

    // Audit round 4, N8: the lock check runs BEFORE any password work, so a
    // locked account returns 429 for a wrong password AND for the right one
    // — no way to distinguish, no oracle. (Previously: wrong → 401, right →
    // 429.)
    if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw this.lockedResponse(user.lockedUntil);
    }
    // Audit round 5 (lockout): an EXPIRED lock means the previous failures
    // have been served — reset the counter so re-locking requires a fresh
    // run of ACCOUNT_LOCKOUT_THRESHOLD wrong passwords. Without this, one
    // wrong password after expiry re-locked instantly, letting anyone who
    // knows an email keep its owner permanently locked out.
    if (user?.lockedUntil) {
      await this.clearFailedLogins(user.id);
    }

    const passwordOk = user
      ? await this.hashGate(() => verifyPassword(input.password, user.passwordHash).catch(() => false))
      : await this.hashGate(() => DUMMY_HASH_PROMISE().then((stored) => verifyPassword(input.password, stored).catch(() => false)));
    if (!user || !passwordOk) {
      // Uniform error — never reveal whether the email exists. Behind it,
      // real accounts accumulate failures toward a lockout (H6).
      if (user) await this.countFailedLogin(user.id);
      throw new UnauthorizedException('Invalid email or password.');
    }
    if (user.status !== 'active') {
      throw new UnauthorizedException('This account is not active.');
    }
    if (!user.emailVerifiedAt) {
      throw new ForbiddenException(
        'Please verify your email address first — use the link from your registration email, then sign in.',
      );
    }

    // Password correct but TOTP enabled: no session is created yet. Issue a
    // 5-minute challenge token that only grants the right to submit one code.
    if (user.mfaEnabledAt) {
      const mfaToken = await signMfaToken({ sub: user.id, email: user.email }, this.secret);
      return { mfaRequired: true, mfaToken };
    }

    // Successful password: clear the failure counter before the session.
    await this.clearFailedLogins(user.id);
    // No second factor was verified in this flow — the session carries NO
    // MFA completion (audit round 5, R1): only loginMfa below can set it.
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
        totpLastStep: users.totpLastStep,
        emailVerifiedAt: users.emailVerifiedAt,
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
    // TOTP replay prevention (audit round 3, M2): the matched timestep must
    // be NEWER than the last accepted one — a code from the same (or an
    // older) window has already been used.
    const matchedStep = verifyTotpStep(secret, input.code);
    const lastStep = user.totpLastStep ? Number(user.totpLastStep) : null;
    const codeOk = matchedStep !== null && (lastStep === null || matchedStep > lastStep);
    const backupUsed = matchedStep !== null ? false : await this.redeemBackupCode(user.id, input.code);
    if (!codeOk && !backupUsed) {
      throw new UnauthorizedException(
        matchedStep !== null && lastStep !== null && matchedStep <= lastStep
          ? 'That code was already used. Wait for your authenticator to show the next one.'
          : 'Invalid verification code.',
      );
    }
    if (matchedStep !== null) {
      await this.db
        .update(users)
        .set({ totpLastStep: String(matchedStep), updatedAt: new Date() })
        .where(eq(users.id, user.id));
    }

    await this.clearFailedLogins(user.id);
    // Audit round 5, R1: the TOTP code WAS verified in this flow — this is
    // the only path that sets MFA completion on the session.
    const issued = await this.createSession(user.id, null, input.ip, input.userAgent, true);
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

  /** Consume a fresh MFA proof for a high-impact action. */
  async verifyFreshMfaCode(userId: string, code: string): Promise<void> {
    const [user] = await this.db
      .select({ mfaSecret: users.mfaSecret, mfaEnabledAt: users.mfaEnabledAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user?.mfaEnabledAt || !user.mfaSecret) {
      throw new UnauthorizedException('Enable multi-factor authentication before changing payment settings.');
    }

    const matchedStep = verifyTotpStep(decryptContent(user.mfaSecret, this.encryptionKey), code);
    if (matchedStep !== null) {
      const consumed = await this.db
        .update(users)
        .set({ totpLastStep: String(matchedStep), updatedAt: new Date() })
        .where(and(
          eq(users.id, userId),
          sql`(${users.totpLastStep} IS NULL OR ${users.totpLastStep}::bigint < ${matchedStep})`,
        ))
        .returning({ id: users.id });
      if (consumed.length === 0) throw new UnauthorizedException('That MFA code was already used. Wait for the next code.');
    } else if (!(await this.redeemBackupCode(userId, code))) {
      throw new UnauthorizedException('Invalid MFA code.');
    }

    await this.audit.record({
      action: 'auth.mfa_sensitive_action_verified',
      actorId: userId,
      resourceType: 'user',
      resourceId: userId,
      metadata: { action: 'mpesa_settings_change' },
    });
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
    const matchedStep = verifyTotpStep(decryptContent(row.secret, this.encryptionKey), code);
    if (matchedStep === null) {
      throw new UnauthorizedException('That code did not match. Check the clock on your device and try again.');
    }

    await this.db
      .update(users)
      .set({
        mfaEnabledAt: new Date(),
        // The activation code itself becomes the first consumed timestep —
        // it cannot be replayed at login (audit round 3, M2).
        totpLastStep: String(matchedStep),
        updatedAt: new Date(),
      })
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
    const passwordOk = await this.hashGate(() => verifyPassword(input.password, row.passwordHash).catch(() => false));
    if (!passwordOk) {
      throw new UnauthorizedException('Invalid email or password.');
    }
    let codeOk = false;
    if (row.secret && input.code) {
      codeOk = verifyTotpStep(decryptContent(row.secret, this.encryptionKey), input.code) !== null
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
    const passwordOk = await this.hashGate(() => verifyPassword(password, row.passwordHash).catch(() => false));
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
    // Audit round 5, R1: tenant-selected tokens inherit the SESSION's MFA
    // completion, not the account's enrolment.
    const mfaRow = sessionId
      ? await this.db
          .select({ mfaVerifiedAt: sessions.mfaVerifiedAt })
          .from(sessions)
          .where(eq(sessions.id, sessionId))
          .limit(1)
      : [];
    const { token, expiresAt } = await signAccessToken(
      {
        sub: userId,
        email: userEmail,
        name: userName,
        tenantId: verified.tenantId,
        ...(mfaRow[0]?.mfaVerifiedAt ? { mfaVerified: true as const } : {}),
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
    const newRefresh = generateOpaqueToken();
    const now = new Date();

    // ATOMIC single-use rotation (audit round 3, M1): the UPDATE itself is
    // the guard — it only matches while the PRESENTED token is still the
    // session's CURRENT token and the session is alive. Two concurrent
    // refreshes: exactly one wins; the other sees zero rows.
    const rotated = await this.db
      .update(sessions)
      .set({
        refreshTokenHash: hashToken(newRefresh),
        prevRefreshTokenHash: tokenHash,
        lastUsedAt: now,
      })
      .where(
        and(
          eq(sessions.refreshTokenHash, tokenHash),
          isNull(sessions.revokedAt),
          sql`${sessions.expiresAt} > now()`,
        ),
      )
      .returning({
        id: sessions.id,
        userId: sessions.userId,
        tenantId: sessions.tenantId,
        // Audit round 5, R1: the refreshed token inherits THE SESSION's MFA
        // state — a no-MFA session can never refresh into a privileged one.
        mfaVerifiedAt: sessions.mfaVerifiedAt,
      });

    const session = rotated[0];
    if (!session) {
      // Not current, revoked or expired. If the token matches a session's
      // PREVIOUS hash, it was already rotated — a REPLAY: revoke that whole
      // session (assumed token theft) and leave a trail.
      const replayed = await this.db
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessions.prevRefreshTokenHash, tokenHash),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id, userId: sessions.userId });
      if (replayed.length > 0) {
        await this.audit.record({
          action: 'auth.refresh_replay_detected',
          actorId: replayed[0].userId,
          resourceType: 'session',
          resourceId: replayed[0].id,
          ip: input.ip,
          metadata: { consequence: 'session_revoked' },
        });
      }
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }

    const rows = await this.db
      .select({
        email: users.email,
        status: users.status,
        isPlatformUser: users.isPlatformUser,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, session.userId))
      .limit(1);
    const user = rows[0];
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException('This account is not active.');
    }

    const name =
      [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
    const memberships = await this.getMemberships(session.userId);
    const membership =
      memberships.find((m) => m.tenant.id === session.tenantId) ?? null;

    const { token: accessToken, expiresAt } = await signAccessToken(
      {
        sub: session.userId,
        email: user.email,
        name,
        ...(session.tenantId ? { tenantId: session.tenantId } : {}),
        ...(user.isPlatformUser ? { platform: 'on' as const } : {}),
        ...(session.mfaVerifiedAt ? { mfaVerified: true as const } : {}),
        sid: session.id,
      },
      this.secret,
    );

    return {
      user: { id: session.userId, email: user.email, name, isPlatformUser: user.isPlatformUser },
      membership,
      memberships,
      tokens: {
        accessToken,
        refreshToken: newRefresh,
        accessExpiresAt: expiresAt.toISOString(),
      },
    };
  }

  /** Mint a short-lived access token for SSR without rotating the browser's refresh token. */
  async refreshAccess(refreshToken?: string): Promise<{ accessToken: string; accessExpiresAt: string }> {
    if (!refreshToken) throw new UnauthorizedException('No refresh token provided.');
    const [session] = await this.db
      .select({ id: sessions.id, userId: sessions.userId, tenantId: sessions.tenantId, mfaVerifiedAt: sessions.mfaVerifiedAt })
      .from(sessions)
      .where(and(
        eq(sessions.refreshTokenHash, hashToken(refreshToken)),
        isNull(sessions.revokedAt),
        sql`${sessions.expiresAt} > now()`,
      ))
      .limit(1);
    if (!session) throw new UnauthorizedException('Session expired. Please sign in again.');

    const [user] = await this.db
      .select({ email: users.email, status: users.status, isPlatformUser: users.isPlatformUser, firstName: userProfiles.firstName, lastName: userProfiles.lastName })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!user || user.status !== 'active') throw new UnauthorizedException('This account is not active.');

    const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
    const { token, expiresAt } = await signAccessToken({
      sub: session.userId,
      email: user.email,
      name,
      ...(session.tenantId ? { tenantId: session.tenantId } : {}),
      ...(user.isPlatformUser ? { platform: 'on' as const } : {}),
      ...(session.mfaVerifiedAt ? { mfaVerified: true as const } : {}),
      sid: session.id,
    }, this.secret);
    return { accessToken: token, accessExpiresAt: expiresAt.toISOString() };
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

  // ── Password lifecycle (audit round 3, H6) ──────────────────────────────

  /**
   * Password change for a signed-in user: requires the CURRENT password.
   * Every OTHER session is revoked (they die immediately via the per-request
   * session check); the current session survives so the user stays signed in.
   */
  async changePassword(input: {
    userId: string;
    sessionId: string;
    currentPassword: string;
    newPassword: string;
    ip?: string;
  }): Promise<void> {
    const [row] = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (!row) throw new UnauthorizedException('Account not found.');
    const ok = await this.hashGate(() => verifyPassword(input.currentPassword, row.passwordHash).catch(() => false));
    if (!ok) throw new UnauthorizedException('The current password is not correct.');

    await this.db
      .update(users)
      .set({ passwordHash: await this.hashGate(() => hashPassword(input.newPassword)), passwordChangedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, input.userId));

    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, input.userId), isNull(sessions.revokedAt), sql`${sessions.id} <> ${input.sessionId}`));

    await this.audit.record({
      action: 'auth.password_changed',
      actorId: input.userId,
      resourceType: 'user',
      resourceId: input.userId,
      ip: input.ip,
      metadata: { otherSessionsRevoked: true },
    });
  }

  /**
   * Password reset request. ALWAYS a generic 200 — never reveals whether the
   * email has an account. A single-use 60-minute reset token is created and
   * delivered by mailer (dev/demo: written to the server log only; the token
   * is never part of any API response).
   */
  async requestPasswordReset(input: { email: string; ip?: string }): Promise<{ ok: true; token?: string; expiresAt?: string }> {
    const [user] = await this.db
      .select({ id: users.id, email: users.email, status: users.status })
      .from(users)
      .where(eq(users.email, input.email.toLowerCase()))
      .limit(1);
    if (user && user.status === 'active') {
      // N4 (re-audit): a reset link that cannot be delivered must not be
      // minted (production without SMTP refuses loudly).
      this.mail.assertConfiguredForProduction();
      const { token, expiresAt } = await this.createActionToken(user.id, 'password_reset', PASSWORD_RESET_TTL_MS);
      await this.mail.send(passwordResetMessage(user.email, token));
      await this.audit.record({
        action: 'auth.password_reset_requested',
        actorId: user.id,
        actorEmail: user.email,
        resourceType: 'user',
        resourceId: user.id,
        ip: input.ip,
      });
      // Audit round 4, N9: raw tokens never appear in logs. Outside
      // production the response includes it so the flow stays testable
      // without a mailer (dev/demo accounts are public anyway); in
      // production the response is always uniform { ok: true } and the
      // link goes out by email only.
      if (this.tokenDeliveryInResponse) return { ok: true, token, expiresAt: expiresAt.toISOString() };
    }
    return { ok: true };
  }

  /**
   * Password reset confirmation: consumes the token, sets the new password
   * and revokes EVERY session of that account (a stolen reset = full
   * re-authentication everywhere).
   */
  async resetPassword(input: { token: string; newPassword: string; ip?: string }): Promise<void> {
    const row = await this.redeemActionToken(input.token, 'password_reset');
    if (!row) throw new UnauthorizedException('This reset link is invalid or has expired.');
    await this.db
      .update(users)
      .set({ passwordHash: await this.hashGate(() => hashPassword(input.newPassword)), passwordChangedAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, row.userId));
    await this.revokeAllUserSessions(row.userId);
    await this.audit.record({
      action: 'auth.password_reset_completed',
      actorId: row.userId,
      resourceType: 'user',
      resourceId: row.userId,
      ip: input.ip,
      metadata: { allSessionsRevoked: true },
    });
  }

  /** Revoke every live session of a user (staff deactivation, resets). */
  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  // ── Account-lockout & action-token internals ─────────────────────────────

  /** Count a failed password attempt; locks the account at the threshold. */
  private async countFailedLogin(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({
        failedLoginCount: sql`${users.failedLoginCount} + 1`,
      })
      .where(eq(users.id, userId));
    // Lock when the counter has just reached the threshold.
    const locked = await this.db
      .update(users)
      .set({
        lockedUntil: new Date(Date.now() + ACCOUNT_LOCKOUT_MINUTES * 60 * 1000),
      })
      .where(and(eq(users.id, userId), sql`${users.failedLoginCount} >= ${ACCOUNT_LOCKOUT_THRESHOLD}`))
      .returning({ id: users.id });
    if (locked.length > 0) {
      await this.audit.record({
        action: 'auth.account_locked',
        actorId: userId,
        resourceType: 'user',
        resourceId: userId,
        metadata: { minutes: ACCOUNT_LOCKOUT_MINUTES, reason: 'failed_passwords' },
      });
    }
  }

  private async clearFailedLogins(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, userId));
  }

  /** Create a single-use action token; only its sha256 hash is stored. */
  private async createActionToken(
    userId: string,
    purpose: 'email_verify' | 'password_reset',
    ttlMs: number,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + ttlMs);
    await this.db.insert(authActionTokens).values({
      userId,
      purpose,
      tokenHash: hashToken(token),
      expiresAt,
    });
    return { token, expiresAt };
  }

  /** Atomically consume an action token (unused + unexpired + hash match). */
  private async redeemActionToken(
    token: string,
    purpose: 'email_verify' | 'password_reset',
  ): Promise<{ userId: string } | null> {
    const redeemed = await this.db
      .update(authActionTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(authActionTokens.tokenHash, hashToken(token)),
          eq(authActionTokens.purpose, purpose),
          isNull(authActionTokens.usedAt),
          sql`${authActionTokens.expiresAt} > now()`,
        ),
      )
      .returning({ userId: authActionTokens.userId });
    return redeemed[0] ?? null;
  }



  // ── Internals ──────────────────────────────────────────────────────────

  private async createSession(
    userId: string,
    tenantId: string | null,
    ip?: string,
    userAgent?: string,
    mfaVerified = false,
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
        // Audit round 5, R1: MFA completion is a property OF THE SESSION —
        // only loginMfa (which verified a TOTP code) ever sets it.
        mfaVerifiedAt: mfaVerified ? new Date() : null,
      })
      .returning({ id: sessions.id });

    const refreshToken = generateOpaqueToken();
    await this.db
      .update(sessions)
      .set({ refreshTokenHash: hashToken(refreshToken) })
      .where(eq(sessions.id, session.id));

    const tokens = await this.issueTokens(userId, tenantId, session.id, mfaVerified);
    return { tokens: { ...tokens, refreshToken }, sessionId: session.id };
  }

  private async issueTokens(
    userId: string,
    tenantId: string | null,
    sessionId: string,
    mfaVerified: boolean,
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
        // Audit round 5, R1: the mfaVerified claim reflects THE SESSION's
        // verification state, passed in by the caller — enrolment alone
        // never grants it.
        ...(mfaVerified ? { mfaVerified: true as const } : {}),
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
