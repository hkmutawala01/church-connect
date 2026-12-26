import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Patch, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { BranchScoped, CurrentContext } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { PushService } from '../digital/push.service';
import { RateLimitService } from '../../common/rate-limit.service';
import { MeService } from './me.service';

const prayerCreateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().trim().min(5).max(4000),
  isAnonymous: z.boolean().optional(),
});

const giveSchema = z.object({
  fundId: uuidSchema,
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'amount must be a positive amount with at most 2 decimals'),
  phone: z.string().trim().min(10).max(20),
  channel: z.enum(['mobile_money', 'cash', 'bank']).optional(),
  notes: z.string().trim().max(500).optional(),
});

const completeDaySchema = z.object({
  dayNumber: z.number().int().min(1).max(366),
});

const dataRequestSchema = z.object({
  requestType: z.enum(['account_deletion', 'data_export', 'data_correction']),
  note: z.string().trim().max(1000).optional(),
});

/** Expo push token registration (R2c): upsert, must be idempotent per token. */
const deviceRegisterSchema = z.object({
  token: z.string().trim().min(10).max(512),
  platform: z.enum(['ios', 'android', 'web']),
  appVersion: z.string().trim().max(40).optional(),
});

/**
 * Member self-service endpoints (mobile app). Tenant scope (default): the
 * signed tenant claim is re-verified against the membership table on every
 * request — a church must be selected first. No specific permission is
 * required beyond active membership; the service layer further restricts
 * every query to the member's own rows.
 */
@ApiTags('me')
@Controller('me')
@BranchScoped() // every query is limited to the caller's own records
export class MeController {
  constructor(
    private readonly meService: MeService,
    private readonly pushService: PushService,
    private readonly rateLimit: RateLimitService,
  ) {}

  @Get()
  async profile(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.profile(ctx.tenantId!, ctx.userId);
  }

  @Get('summary')
  async summary(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.summary(ctx.tenantId!, ctx.userId);
  }

  @Get('notifications')
  async notifications(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.notifications(ctx.tenantId!, ctx.userId);
  }

  @Patch('notifications/:id/read')
  async markNotificationRead(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.meService.markNotificationRead(ctx.tenantId!, ctx.userId, id);
  }

  // ── Device push tokens (R2c) ──────────────────────────────────────────

  /** Registers this device for push (idempotent per token; own devices only). */
  @Post('devices')
  @HttpCode(201)
  async registerDevice(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(deviceRegisterSchema)) body: { token: string; platform: 'ios' | 'android' | 'web'; appVersion?: string },
  ) {
    return this.pushService.registerDevice(ctx.userId, ctx.tenantId!, body);
  }

  @Get('devices')
  async listDevices(@CurrentContext() ctx: TenantRequestContext) {
    const items = await this.pushService.listDevices(ctx.userId);
    return { items };
  }

  @Delete('devices/:id')
  async removeDevice(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    await this.pushService.removeDevice(ctx.userId, id);
    return { ok: true };
  }

  @Get('prayer')
  async myPrayer(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.myPrayerRequests(ctx.tenantId!, ctx.userId);
  }

  @Post('prayer')
  async createPrayer(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(prayerCreateSchema)) body: Record<string, unknown>,
  ) {
    return this.meService.createPrayerRequest(ctx.tenantId!, ctx.userId, body as never);
  }

  @Get('giving')
  async myGiving(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.myGiving(ctx.tenantId!, ctx.userId);
  }

  /**
   * Give via M-Pesa: starts the STK-push lifecycle. The gift stays PENDING
   * until Safaricom's callback confirms payment — only then are the receipt
   * and ledger entry issued (see PaymentsController).
   */
  @Post('giving')
  @HttpCode(202)
  async give(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(giveSchema)) body: Record<string, unknown>,
  ) {
    // M6 (audit round 5): the member STK route triggers a real Safaricom
    // prompt — same abuse guard as the staff route. per user, per minute.
    const limiter = await this.rateLimit.consume({
      key: `mpesa-stk:${ctx.userId}`,
      limit: 5,
      windowMs: 60 * 1000,
    });
    if (!limiter.allowed) {
      if (limiter.degraded) throw new ServiceUnavailableException('Rate limiter unavailable — try again later.');
      throw new HttpException('Too many giving prompts — wait a minute and try again.', 429);
    }
    return this.meService.give(ctx.tenantId!, ctx.userId, body as never);
  }

  @Get('community')
  async community(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.myCommunity(ctx.tenantId!, ctx.userId);
  }

  @Get('reading-plans')
  async readingPlans(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.myReadingPlans(ctx.tenantId!, ctx.userId);
  }

  @Post('reading-plans/:id/complete-day')
  @HttpCode(201)
  async completeReadingDay(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) planId: string,
    @Body(new ZodValidationPipe(completeDaySchema)) body: { dayNumber: number },
  ) {
    return this.meService.completeReadingDay(ctx.tenantId!, ctx.userId, planId, body.dayNumber);
  }

  /** Privacy workflow: account deletion / data export / correction requests. */
  @Post('data-requests')
  @HttpCode(201)
  async createDataRequest(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(dataRequestSchema)) body: { requestType: 'account_deletion' | 'data_export' | 'data_correction'; note?: string },
  ) {
    return this.meService.createDataRequest(ctx.tenantId!, ctx.userId, body.requestType, body.note);
  }

  @Get('data-requests')
  async myDataRequests(@CurrentContext() ctx: TenantRequestContext) {
    return this.meService.myDataRequests(ctx.tenantId!, ctx.userId);
  }
}
