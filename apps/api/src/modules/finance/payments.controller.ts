import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { CurrentContext, Public, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { clientIpOf, RateLimitService } from '../../common/rate-limit.service';
import { MpesaService } from './mpesa.service';

const mpesaInitiateSchema = z.object({
  fundId: uuidSchema,
  amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/),
  phone: z.string().trim().min(10).max(20),
  notes: z.string().trim().max(300).optional(),
});

const callbackTenantParam = z.string().uuid();

/**
 * M-Pesa payment lifecycle endpoints.
 *
 * The callback route is public BY NECESSITY (Safaricom calls it with no
 * credentials). Integrity does not rely on secrecy of the URL: the tenant id
 * and CheckoutRequestID in the path/payload must match a payment THIS
 * platform initiated, callbacks are idempotent per payload hash, the
 * confirmed amount is verified against the initiated amount, and a payment
 * can never be completed twice. Operators should additionally allowlist
 * Safaricom's callback IP ranges at the ingress (see OPERATIONS.md).
 */
@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(
    private readonly mpesaService: MpesaService,
    private readonly rateLimit: RateLimitService,
  ) {}

  /** Member app: start an M-Pesa gift (STK push to the member's phone). */
  @HttpCode(202)
  @Post('me/giving/mpesa')
  async initiate(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(mpesaInitiateSchema)) body: { fundId: string; amount: string; phone: string; notes?: string },
  ) {
    return this.mpesaService.initiate(ctx.tenantId!, ctx.userId, {
      fundId: body.fundId,
      amount: body.amount,
      phone: body.phone,
      notes: body.notes,
    });
  }

  /** Member app: poll an M-Pesa payment's status. */
  @Get('me/giving/payments/:paymentId')
  async status(@CurrentContext() ctx: TenantRequestContext, @Param('paymentId') paymentId: string) {
    return this.mpesaService.status(ctx.tenantId!, ctx.userId, paymentId);
  }

  /**
   * Safaricom Daraja STK callback. The tenant is identified by the path
   * (embedded in the CallBackURL at initiation) and the payment by
   * CheckoutRequestID — see the class comment for the integrity model.
   */
  @Public()
  @HttpCode(200)
  @Post('payments/mpesa/callback/:tenantId')
  async callback(
    @Param('tenantId', new ZodValidationPipe(callbackTenantParam)) tenantId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    // Abuse guard: unauthenticated route, so rate limit per IP.
    if (
      !(await this.rateLimit.consume({ key: `mpesa-callback:${clientIpOf(req)}`, limit: 120, windowMs: 60 * 1000 })).allowed
    ) {
      return { ResultCode: 0, ResultDesc: 'Accepted' };
    }
    return this.mpesaService.handleCallback(tenantId, body);
  }

  /**
   * Finance back office: reconcile stale M-Pesa payments against Daraja's
   * transaction-status query (missed callbacks, cancellations, timeouts).
   */
  @HttpCode(200)
  @Post('finance/payments/mpesa/reconcile')
  @RequirePermissions('giving:read')
  async reconcile(@CurrentContext() ctx: TenantRequestContext) {
    return this.mpesaService.reconcile(ctx.tenantId!, ctx.userId);
  }
}
