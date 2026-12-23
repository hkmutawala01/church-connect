import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  accessCookieOptions,
  refreshCookieOptions,
} from '@church-connect/auth';
import { loginSchema, refreshSchema, registerSchema, selectTenantSchema } from '@church-connect/validation';
import type { AuthSession, AuthTokens } from '@church-connect/types';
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

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly rateLimit: RateLimitService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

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
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.rateLimit.consume({ key: `auth:register:${clientIpOf(req)}`, limit: 5, windowMs: 60 * 60 * 1000 })).allowed) {
      throw rateLimited();
    }
    const result = await this.authService.register({ ...body, ip: req.ip });
    this.setCookies(res, result.tokens);
    return result;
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
    this.setCookies(res, result.tokens);
    return result;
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
    res.clearCookie(ACCESS_COOKIE, { path: '/' });
    res.clearCookie(REFRESH_COOKIE, { path: '/' });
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
