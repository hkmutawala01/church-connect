import { Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ACCESS_COOKIE, REFRESH_COOKIE, accessCookieOptions, refreshCookieOptions } from '@church-connect/auth';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { Public, RequirePermissions, CurrentContext } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { clientIpOf, RateLimitService } from '../../common/rate-limit.service';
import { StaffService } from './staff.service';

const inviteCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  roleKey: z.string().trim().min(2).max(60),
});

const roleChangeSchema = z.object({
  roleKey: z.string().trim().min(2).max(60),
});

const statusChangeSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

const acceptInviteSchema = z.object({
  token: z.string().min(20).max(200),
  // For an EXISTING account this is the account's CURRENT password (legacy
  // accounts may be shorter than the new-account minimum); new accounts are
  // nudged to ≥10 by the page copy and re-hashed at the current work factor.
  password: z.string().min(8).max(128),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
});

/**
 * Staff management (audit round 3, C8): invite, role assignment and
 * deactivation — the flows a church needs day-to-day, previously only the
 * onboarding script could do. All routes are tenant-scoped and
 * permission-gated (deny by default).
 */
@ApiTags('staff')
@Controller('staff')
export class StaffController {
  constructor(
    private readonly staffService: StaffService,
    private readonly rateLimit: RateLimitService,
  ) {}

  @Get()
  @RequirePermissions('members:read')
  async list(@CurrentContext() ctx: TenantRequestContext) {
    return { items: await this.staffService.list(ctx.tenantId!, ctx.userId) };
  }

  @Get('roles')
  @RequirePermissions('members:read')
  async roles(@CurrentContext() ctx: TenantRequestContext) {
    return { items: await this.staffService.listRoles(ctx.tenantId!, ctx.userId) };
  }

  @Get('invites')
  @RequirePermissions('members:read')
  async listInvites(@CurrentContext() ctx: TenantRequestContext) {
    return { items: await this.staffService.listInvites(ctx.tenantId!, ctx.userId) };
  }

  @Post('invites')
  @RequirePermissions('staff:manage')
  async createInvite(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(inviteCreateSchema)) body: z.infer<typeof inviteCreateSchema>,
  ) {
    return this.staffService.createInvite(ctx.tenantId!, ctx.userId, body, ctx.permissions);
  }

  @Delete('invites/:id')
  @RequirePermissions('staff:manage')
  async revokeInvite(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    await this.staffService.revokeInvite(ctx.tenantId!, ctx.userId, id);
    return { ok: true };
  }

  @Patch(':userId/role')
  @RequirePermissions('staff:manage')
  async changeRole(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('userId', new ZodValidationPipe(uuidSchema)) userId: string,
    @Body(new ZodValidationPipe(roleChangeSchema)) body: z.infer<typeof roleChangeSchema>,
  ) {
    await this.staffService.changeRole(ctx.tenantId!, ctx.userId, userId, body, ctx.permissions);
    return { ok: true };
  }

  @Patch(':userId/status')
  @RequirePermissions('staff:manage')
  async setStatus(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('userId', new ZodValidationPipe(uuidSchema)) userId: string,
    @Body(new ZodValidationPipe(statusChangeSchema)) body: z.infer<typeof statusChangeSchema>,
  ) {
    await this.staffService.setMembershipStatus(ctx.tenantId!, ctx.userId, userId, body, ctx.permissions);
    return { ok: true };
  }

  @Delete(':userId')
  @RequirePermissions('staff:manage')
  async deactivate(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('userId', new ZodValidationPipe(uuidSchema)) userId: string,
  ) {
    await this.staffService.deactivateAccount(ctx.tenantId!, ctx.userId, userId, ctx.permissions);
    return { ok: true };
  }

  /**
   * Accept a staff invitation (public, single-use token). Rate-limited to
   * resist token brute force; the token itself is 256-bit random and only
   * its hash is stored.
   */
  @Public()
  @HttpCode(200)
  @Post('accept-invite')
  async acceptInvite(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(acceptInviteSchema)) body: z.infer<typeof acceptInviteSchema>,
  ) {
    if (!(await this.rateLimit.consume({ key: `staff:accept:${clientIpOf(req)}`, limit: 10, windowMs: 60 * 60 * 1000 })).allowed) {
      throw new HttpException(
        { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a moment and try again.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const result = await this.staffService.acceptInvite(body, req.ip);
    // Audit round 5 (invitations): the page told a NEW invitee "you are
    // signed in" while the tokens in this response were never stored — the
    // web app's session is cookie-based. Set the same cookies the sign-in
    // endpoint sets, so the message is true.
    if (!result.mustSignIn) {
      const isProd = process.env.NODE_ENV === 'production';
      res.cookie(ACCESS_COOKIE, result.accessToken, accessCookieOptions(isProd));
      res.cookie(REFRESH_COOKIE, result.refreshToken, refreshCookieOptions(isProd));
    }
    return result;
  }
}

const dsarDecisionSchema = z.object({
  status: z.enum(['in_progress', 'completed', 'rejected']),
  note: z.string().trim().max(500).optional(),
});

// ── H9 (audit 1): data-subject request processing (Kenya Data Protection Act) ──

@Controller('staff/data-requests')
@ApiTags('staff')
export class StaffDataRequestController {
  constructor(private readonly staffService: StaffService) {}

  /** Every data-subject request in this church, newest first. */
  @Get()
  @RequirePermissions('settings:write')
  async listRequests(@CurrentContext() ctx: TenantRequestContext) {
    return this.staffService.listDataSubjectRequests(ctx.tenantId!, ctx.userId);
  }

  /** Fulfill an export request and return its JSON export in this response. */
  @Post(':id/export')
  @RequirePermissions('settings:write')
  async exportRequest(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.staffService.exportDataSubjectRequest(ctx.tenantId!, ctx.userId, id);
  }

  /** Anonymize a requester's church data and revoke their tenant access. */
  @Post(':id/erase')
  @RequirePermissions('settings:write')
  async eraseRequest(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    return this.staffService.eraseDataSubjectRequest(ctx.tenantId!, ctx.userId, id);
  }

  /** Process a request — completed / rejected / in_progress. */
  @Patch(':id')
  @RequirePermissions('settings:write')
  async resolveRequest(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(dsarDecisionSchema)) body: { status: 'in_progress' | 'completed' | 'rejected'; note?: string },
  ) {
    return this.staffService.resolveDataSubjectRequest(ctx.tenantId!, ctx.userId, id, body);
  }
}
