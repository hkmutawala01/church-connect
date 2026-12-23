import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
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

/**
 * Member self-service endpoints (mobile app). Tenant scope (default): the
 * signed tenant claim is re-verified against the membership table on every
 * request — a church must be selected first. No specific permission is
 * required beyond active membership; the service layer further restricts
 * every query to the member's own rows.
 */
@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(private readonly meService: MeService) {}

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
  async markNotificationRead(@CurrentContext() ctx: TenantRequestContext, @Param('id') id: string) {
    return this.meService.markNotificationRead(ctx.tenantId!, ctx.userId, id);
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
    @Param('id') planId: string,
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
