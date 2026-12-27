import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  accessCookieOptions,
  refreshCookieOptions,
} from '@church-connect/auth';
import {
  loginSchema,
  mfaActivateSchema,
  mfaDisableSchema,
  mfaRegenerateBackupCodesSchema,
  mfaVerifySchema,
  refreshSchema,
  registerSchema,
  selectTenantSchema,
} from '@church-connect/validation';
import { z } from 'zod';
import type { AuthSession, AuthTokens, LoginResult } from '@church-connect/types';
import { APP_CONFIG } from '../../common/tokens';
import type { AppConfig } from '@church-connect/config';
import { Public, SelfScope, CurrentUser, type AuthenticatedRequest, type AuthenticatedUser } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { clientIpOf, RateLimitService } from '../../common/rate-limit.service';
import { AuthService } from './auth.service';

/** 429 in the shared error envelope. */
function rateLimited(): HttpException {
  return new HttpException(
    { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a moment and try again.' },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/**
 * Stable per-USER rate-limit key for MFA verification: the challenge token's
 * subject (decoded without verification — the key only needs to be stable,
 * trust is established by the signature check in the service). Keying on the
 * token itself would let an attacker reset the bucket by re-logging in.
 */
function mfaTokenSubject(token: string): string {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return typeof payload.sub === 'string' ? payload.sub : 'unknown';
  } catch {
    return 'unknown';
  }
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly rateLimit: RateLimitService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private clearCookies(res: Response): void {
    const isProd = this.config.isProduction;
    res.clearCookie(ACCESS_COOKIE, { httpOnly: true, sameSite: 'lax', secure: isProd, path: '/' });
    res.clearCookie(REFRESH_COOKIE, { httpOnly: true, sameSite: 'lax', secure: isProd, path: '/' });
  }

  private setCookies(res: Response, tokens: AuthTokens): void {
    const isProd = this.config.isProduction;
    res.cookie(ACCESS_COOKIE, tokens.accessToken, accessCookieOptions(isProd));
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, refreshCookieOptions(isProd));
  }

  @Public()
  @Post('register')
  async register(
    @Req() req: Request,
    @Body(new ZodValidationPipe(registerSchema)) body: { email: string; password: string; firstName: string; lastName: string; phone?: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:register:${clientIpOf(req)}`, limit: 5, windowMs: 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    const normalizedEmail = body.email.trim().toLowerCase();
    const emailKey = createHash('sha256').update(normalizedEmail).digest('hex');
    if (!(await this.rateLimit.consume({ key: `auth:register-email:${emailKey}`, limit: 3, windowMs: 24 * 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    // Audit round 3, H6: no session is issued here — the account starts
    // unverified and login stays closed until the email token is used.
    return this.authService.register({ ...body, ip: req.ip });
  }

  /** Consume the single-use email-verification token (from registration). */
  @Public()
  @HttpCode(200)
  @Post('verify-email')
  async verifyEmail(
    @Req() req: Request,
    @Body(new ZodValidationPipe(z.object({ token: z.string().min(20).max(200) }))) body: { token: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:verify:${clientIpOf(req)}`, limit: 20, windowMs: 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    return this.authService.verifyEmail({ ...body, ip: req.ip });
  }

  /** Password reset request — response is ALWAYS generic (no account enumeration). */
  @Public()
  @HttpCode(200)
  @Post('forgot-password')
  async forgotPassword(
    @Req() req: Request,
    @Body(new ZodValidationPipe(z.object({ email: z.string().email().max(200) }))) body: { email: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:forgot:${clientIpOf(req)}`, limit: 5, windowMs: 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    const emailKey = createHash('sha256').update(body.email.trim().toLowerCase()).digest('hex');
    if (!(await this.rateLimit.consume({ key: `auth:forgot-email:${emailKey}`, limit: 5, windowMs: 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    return this.authService.requestPasswordReset({ ...body, ip: req.ip });
  }

  /** Password reset confirmation — single-use token + new password. */
  @Public()
  @HttpCode(200)
  @Post('reset-password')
  async resetPassword(
    @Req() req: Request,
    @Body(
      new ZodValidationPipe(
        z.object({
          token: z.string().min(20).max(200),
          newPassword: z.string().min(10).max(128),
        }),
      ),
    ) body: { token: string; newPassword: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:reset:${clientIpOf(req)}`, limit: 10, windowMs: 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    return this.authService.resetPassword({ ...body, ip: req.ip });
  }

  /**
   * Password change for the SIGNED-IN user — requires the current password.
   * All other sessions are revoked immediately (H4 makes them die at once).
   */
  @SelfScope()
  @Post('change-password')
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        z.object({
          currentPassword: z.string().min(1).max(128),
          newPassword: z.string().min(10).max(128),
        }),
      ),
    ) body: { currentPassword: string; newPassword: string },
  ) {
    return this.authService.changePassword({
      userId: user.id,
      sessionId: user.sessionId,
      ...body,
      ip: req.ip,
    });
  }

  @Public()
  @HttpCode(200)
  @Post('login')
  async login(
    @Req() req: Request,
    @Body(new ZodValidationPipe(loginSchema)) body: { email: string; password: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    // Brute-force protection: 10 attempts per IP per 10 minutes (shared
    // across API replicas through the PostgreSQL-backed store).
    if (!(await this.rateLimit.consume({ key: `auth:login:${clientIpOf(req)}`, limit: 10, windowMs: 10 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    const result = await this.authService.login({
      ...body,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    // MFA-enabled accounts receive a challenge, not a session — no cookies.
    if ('mfaRequired' in result) {
      this.clearCookies(res);
      return result;
    }
    this.setCookies(res, result.tokens);
    return result;
  }

  /**
   * Second factor: exchanges the login() challenge token plus a TOTP or
   * backup code for a real session. Brute-force protected per user and IP —
   * 6-digit codes must never be verifiable at password speeds.
   */
  @Public()
  @HttpCode(200)
  @Post('mfa/verify')
  async mfaVerify(
    @Req() req: Request,
    @Body(new ZodValidationPipe(mfaVerifySchema)) body: { mfaToken: string; code: string },
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResult> {
    if (
      !(await this.rateLimit.consume({ key: `auth:mfa-ip:${clientIpOf(req)}`, limit: 10, windowMs: 10 * 60 * 1000 })).allowed
      || !(await this.rateLimit.consume({ key: `auth:mfa-user:${mfaTokenSubject(body.mfaToken)}`, limit: 5, windowMs: 5 * 60 * 1000 })).allowed
    ) {
      throw rateLimited();
    }
    const result = await this.authService.loginMfa({
      mfaToken: body.mfaToken,
      code: body.code,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setCookies(res, result.tokens);
    return result;
  }

  @SelfScope()
  @Get('mfa/status')
  async mfaStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.mfaStatus(user.id);
  }

  @SelfScope()
  @Post('mfa/enroll')
  async mfaEnroll(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.mfaEnroll(user.id, user.email);
  }

  @SelfScope()
  @Post('mfa/activate')
  async mfaActivate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(mfaActivateSchema)) body: { code: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:mfa-activate:${user.id}`, limit: 5, windowMs: 5 * 60 * 1000 })).allowed) throw rateLimited();
    return this.authService.mfaActivate(user.id, user.email, body.code);
  }

  @SelfScope()
  @Post('mfa/disable')
  async mfaDisable(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(mfaDisableSchema)) body: { password: string; code: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:mfa-disable:${user.id}`, limit: 5, windowMs: 5 * 60 * 1000 })).allowed) throw rateLimited();
    await this.authService.mfaDisable(user.id, user.email, body);
    return { ok: true };
  }

  @SelfScope()
  @Post('mfa/backup-codes')
  async mfaRegenerateBackupCodes(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(mfaRegenerateBackupCodesSchema)) body: { password: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:mfa-backup:${user.id}`, limit: 5, windowMs: 5 * 60 * 1000 })).allowed) throw rateLimited();
    return this.authService.mfaRegenerateBackupCodes(user.id, user.email, body.password);
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Body(new ZodValidationPipe(refreshSchema)) body: { refreshToken?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:refresh:${clientIpOf(req)}`, limit: 30, windowMs: 10 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    const result = await this.authService.refresh({
      refreshToken: body.refreshToken ?? cookieToken,
      ip: req.ip,
    });
    this.setCookies(res, result.tokens);
    return result;
  }

  /** Server-rendered pages refresh access only; the browser refresh token stays single-use. */
  @Public()
  @HttpCode(200)
  @Post('refresh-access')
  async refreshAccess(
    @Req() req: Request,
    @Body(new ZodValidationPipe(refreshSchema)) body: { refreshToken?: string },
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:ssr-refresh:${clientIpOf(req)}`, limit: 180, windowMs: 10 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    return this.authService.refreshAccess(body.refreshToken ?? cookieToken);
  }

  @HttpCode(200)
  @SelfScope()
  @Post('logout')
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    await this.authService.logout(user.sessionId || null, cookieToken ?? null);
    this.clearCookies(res);
    return { ok: true };
  }

  /**
   * Tenant selection: the membership is verified server-side before the
   * tenant claim is signed into a new access token.
   */
  @HttpCode(200)
  @SelfScope()
  @Post('select-tenant')
  async selectTenant(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Body(new ZodValidationPipe(selectTenantSchema)) body: { tenantId: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.selectTenant(user.id, user.email, user.name, user.sessionId || null, {
      tenantId: body.tenantId,
      ip: req.ip,
    });
    res.cookie(ACCESS_COOKIE, result.tokens.accessToken, accessCookieOptions(this.config.isProduction));
    return result;
  }

  @SelfScope()
  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser, @Req() req: Request): Promise<AuthSession> {
    const tenantId = (req as AuthenticatedRequest).ccTenantClaim ?? null;
    return this.authService.me(user.id, user.email, tenantId);
  }
}
