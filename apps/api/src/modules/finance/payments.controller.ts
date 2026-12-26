import { Body, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, Param, Post, Req, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { BranchScoped, CurrentContext, Public, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { clientIpOf, RateLimitService } from '../../common/rate-limit.service';
import { MpesaService } from './mpesa.service';
import { ipAllowedBy, loadCallbackIpAllowlist } from './callback-guard';

const mpesaInitiateSchema = z.object({
  fundId: uuidSchema,
  amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/),
  phone: z.string().trim().min(10).max(20),
  notes: z.string().trim().max(300).optional(),
});

const callbackTenantParam = z.string().uuid();

const reversalRequestSchema = z.object({
  reason: z.string().trim().min(10).max(200),
});

/**
 * M-Pesa payment lifecycle endpoints.
 *
 * The Safaricom-facing callback routes are public BY NECESSITY (Safaricom
 * calls them with no credentials). Their integrity model, in order:
 *   1. PRIMARY: a success callback is only a NOTIFICATION — live-mode
 *      completion requires independent re-verification against Daraja's
 *      transaction-status query (mpesa.service.handleCallback); required
 *      confirmation fields (Amount, receipt) must be present.
 *   2. Callbacks are idempotent per payload hash; a payment can never be
 *      completed twice; the confirmed amount is checked against the
 *      initiated amount.
 *   3. DEFENSE IN DEPTH (this controller): if MPESA_CALLBACK_ALLOWED_IPS is
 *      configured, requests from outside Safaricom's published ranges are
 *      rejected at the door. Operators should additionally enforce the
 *      ranges at the ingress (see OPERATIONS.md).
 */
@ApiTags('payments')
@Controller()
export class PaymentsController {
  private readonly callbackIpAllowlist: string[] | null;

  constructor(
    private readonly mpesaService: MpesaService,
    private readonly rateLimit: RateLimitService,
  ) {
    this.callbackIpAllowlist = loadCallbackIpAllowlist();
  }

  /** Member app: start an M-Pesa gift (STK push to the member's phone). */
  @HttpCode(202)
  @BranchScoped()
  @Post('me/giving/mpesa')
  async initiate(
    @Req() req: Request,
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(mpesaInitiateSchema)) body: { fundId: string; amount: string; phone: string; notes?: string },
  ) {
    if (
      !(await this.rateLimit.consume({ key: `mpesa-init-user:${ctx.userId}`, limit: 5, windowMs: 10 * 60 * 1000 })).allowed ||
      !(await this.rateLimit.consume({ key: `mpesa-init-ip:${clientIpOf(req)}`, limit: 20, windowMs: 10 * 60 * 1000 })).allowed
    ) {
      throw new HttpException('Too many M-Pesa payment attempts. Please wait before trying again.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return this.mpesaService.initiate(ctx.tenantId!, ctx.userId, {
      fundId: body.fundId,
      amount: body.amount,
      phone: body.phone,
      notes: body.notes,
    });
  }

  /** Member app: poll an M-Pesa payment's status. */
  @BranchScoped()
  @Get('me/giving/payments/:paymentId')
  async status(@CurrentContext() ctx: TenantRequestContext, @Param('paymentId', new ZodValidationPipe(uuidSchema)) paymentId: string) {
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
    // Abuse guard: unauthenticated route, so rate limit per IP. If the
    // shared limiter is DOWN and the deployment fails closed, answer 503 so
    // Safaricom retries instead of silently dropping the callback.
    const limiter = await this.rateLimit.consume({
      key: `mpesa-callback:${clientIpOf(req)}`,
      limit: 120,
      windowMs: 60 * 1000,
    });
    if (!limiter.allowed) {
      if (limiter.degraded) throw new ServiceUnavailableException('Rate limiter unavailable — retry later.');
      return { ResultCode: 0, ResultDesc: 'Accepted' };
    }
    this.guardSafaricomSource(req);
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

  /**
   * Finance back office: request a FULL-amount reversal of a completed
   * M-Pesa payment. Posts an append-only mirror journal entry; the receipt
   * stays as history. Idempotent — one active reversal per payment.
   */
  @HttpCode(200)
  @Post('finance/payments/mpesa/:paymentId/reverse')
  @RequirePermissions('giving:write')
  async reverse(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('paymentId', new ZodValidationPipe(uuidSchema)) paymentId: string,
    @Body(new ZodValidationPipe(reversalRequestSchema)) body: { reason: string },
  ) {
    return this.mpesaService.requestReversal(ctx.tenantId!, ctx.userId, paymentId, body);
  }

  /**
   * Safaricom reversal RESULT callback (live mode). Same notification +
   * verification trust model as the payment callback.
   */
  @Public()
  @HttpCode(200)
  @Post('payments/mpesa/reversal-result/:tenantId')
  async reversalResult(
    @Param('tenantId', new ZodValidationPipe(callbackTenantParam)) tenantId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    if (
      !(await this.rateLimit.consume({ key: `mpesa-reversal:${clientIpOf(req)}`, limit: 60, windowMs: 60 * 1000 })).allowed
    ) {
      return { ResultCode: 0, ResultDesc: 'Accepted' };
    }
    this.guardSafaricomSource(req);
    return this.mpesaService.handleReversalResult(tenantId, body);
  }

  /** Safaricom queue-timeout callback for reversal requests. */
  @Public()
  @HttpCode(200)
  @Post('payments/mpesa/reversal-timeout/:tenantId')
  async reversalTimeout(
    @Param('tenantId', new ZodValidationPipe(callbackTenantParam)) tenantId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    if (
      !(await this.rateLimit.consume({ key: `mpesa-reversal:${clientIpOf(req)}`, limit: 60, windowMs: 60 * 1000 })).allowed
    ) {
      return { ResultCode: 0, ResultDesc: 'Accepted' };
    }
    this.guardSafaricomSource(req);
    return this.mpesaService.handleReversalTimeout(tenantId, body);
  }

  /** Reject callbacks from outside the configured Safaricom ranges (403). */
  private guardSafaricomSource(req: Request): void {
    if (this.callbackIpAllowlist === null) return; // not configured → bypass (documented)
    const ip = clientIpOf(req);
    if (!ipAllowedBy(ip, this.callbackIpAllowlist)) {
      throw new ForbiddenException('Callback source is not on the configured Safaricom allowlist.');
    }
  }
}
