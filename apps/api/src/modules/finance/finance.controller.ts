import { Body, Controller, Delete, Get, HttpException, HttpStatus, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  accountCreateSchema,
  accountUpdateSchema,
  bankTransactionCreateSchema,
  bankTransactionUpdateSchema,
  donationCreateSchema,
  donationListSchema,
  donationReverseSchema,
  expenseCreateSchema,
  expenseUpdateSchema,
  fundCreateSchema,
  fundUpdateSchema,
  journalCreateSchema,
  pledgeCreateSchema,
  pledgeUpdateSchema,
  uuidSchema,
} from '@church-connect/validation';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { AuditService } from '../../common/audit.service';
import { z } from 'zod';
import { GivingService } from './giving.service';
import { AccountingService } from './accounting.service';
import { MpesaSettingsService } from './mpesa-settings.service';
import { AuthService } from '../auth/auth.service';
import { RateLimitService } from '../../common/rate-limit.service';

// Audit round 3, M4: previously-raw update bodies are schema-validated.
const mpesaSettingsSchema = z.object({
  environment: z.enum(['sandbox', 'production']).default('sandbox'),
  consumerKey: z.string().trim().min(5).max(200),
  consumerSecret: z.string().trim().min(5).max(200),
  passkey: z.string().trim().min(5).max(200),
  initiatorName: z.string().trim().min(1).max(120).optional(),
  securityCredential: z.string().trim().min(5).max(1000).optional(),
  shortcode: z.string().trim().regex(/^\d{4,10}$/),
  mfaCode: z.string().trim().min(6).max(32).optional(),
});

const expenseDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'paid']),
});

const bankReconcileSchema = z.object({
  reconciled: z.boolean(),
});

@ApiTags('giving')
@Controller('giving')
export class GivingController {
  constructor(
    private readonly givingService: GivingService,
    private readonly accountingService: AccountingService,
    private readonly audit: AuditService,
  ) {}

  @Get('summary')
  @RequirePermissions('giving:read')
  async summary(@CurrentContext() ctx: TenantRequestContext) {
    return this.givingService.summary(ctx.tenantId!, ctx.userId);
  }

  @Get('funds')
  @RequirePermissions('giving:read')
  async funds(@CurrentContext() ctx: TenantRequestContext) {
    return this.givingService.listFunds(ctx.tenantId!, ctx.userId);
  }

  @Post('funds')
  @RequirePermissions('giving:write')
  async createFund(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(fundCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.givingService.createFund(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'giving.fund_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'fund',
      resourceId: result.id,
      metadata: { name: result.name, isRestricted: result.isRestricted },
    });
    return result;
  }

  @Patch('funds/:id')
  @RequirePermissions('giving:write')
  async updateFund(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(fundUpdateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.givingService.updateFund(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'giving.fund_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'fund',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Get('donations')
  @RequirePermissions('giving:read')
  async donations(
    @CurrentContext() ctx: TenantRequestContext,
    @Query(new ZodValidationPipe(donationListSchema)) query: Record<string, string>,
  ) {
    return this.givingService.listDonations(ctx.tenantId!, ctx.userId, {
      fundId: query.fundId,
      from: query.from,
      to: query.to,
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 25),
    });
  }

  /** Records donation + payment + receipt + posted journal entry atomically. */
  @Post('donations')
  @RequirePermissions('giving:write')
  async recordDonation(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(donationCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.givingService.recordDonation(ctx.tenantId!, ctx.userId, body as never);
    // H8 (audit round 5): finance edits are audit-logged like staff actions.
    await this.audit.record({
      action: 'giving.donation_recorded',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'donation',
      resourceId: result.donation.id,
      metadata: { fundId: result.donation.fundId, amount: result.donation.amount, channel: result.donation.channel, receiptNumber: result.receipt.receiptNumber },
    });
    return result;
  }

  /** Reverse a manual/cash/bank donation via append-only mirror journal entry. */
  @Post('donations/:id/reverse')
  @RequirePermissions('giving:write')
  async reverseDonation(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(donationReverseSchema)) body: { reason: string },
  ) {
    const result = await this.givingService.reverseDonation(ctx.tenantId!, ctx.userId, id, body.reason);
    await this.audit.record({
      action: 'giving.donation_reversed',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'donation',
      resourceId: id,
      metadata: { reason: body.reason, reversalJournalId: result.reversalJournalId },
    });
    return result;
  }

  @Get('pledges')
  @RequirePermissions('giving:read')
  async pledges(@CurrentContext() ctx: TenantRequestContext) {
    return this.givingService.listPledges(ctx.tenantId!, ctx.userId);
  }

  @Post('pledges')
  @RequirePermissions('giving:write')
  async createPledge(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(pledgeCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.givingService.createPledge(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'giving.pledge_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pledge',
      resourceId: result.id,
      metadata: { fundId: result.fundId, memberId: result.memberId, amount: result.amount },
    });
    return result;
  }

  @Patch('pledges/:id')
  @RequirePermissions('giving:write')
  async updatePledge(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(pledgeUpdateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.givingService.updatePledge(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'giving.pledge_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pledge',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Delete('pledges/:id')
  @RequirePermissions('giving:write')
  async deletePledge(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const result = await this.givingService.deletePledge(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({
      action: 'giving.pledge_deleted',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'pledge',
      resourceId: id,
    });
    return result;
  }
}

@ApiTags('accounting')
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly accountingService: AccountingService,
    private readonly givingService: GivingService,
    private readonly audit: AuditService,
    private readonly mpesaSettingsService: MpesaSettingsService,
    private readonly authService: AuthService,
    private readonly rateLimit: RateLimitService,
  ) {}

  @Get('accounts')
  @RequirePermissions('accounting:read')
  async accounts(@CurrentContext() ctx: TenantRequestContext) {
    return this.accountingService.listAccounts(ctx.tenantId!, ctx.userId);
  }

  @Post('accounts')
  @RequirePermissions('accounting:write')
  async createAccount(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(accountCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.createAccount(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'finance.account_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'account',
      resourceId: result.id,
      metadata: { code: result.code, name: result.name, type: result.type },
    });
    return result;
  }

  @Patch('accounts/:id')
  @RequirePermissions('accounting:write')
  async updateAccount(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(accountUpdateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.updateAccount(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'finance.account_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'account',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Get('trial-balance')
  @RequirePermissions('accounting:read')
  async trialBalance(@CurrentContext() ctx: TenantRequestContext) {
    return this.accountingService.trialBalance(ctx.tenantId!, ctx.userId);
  }

  @Get('journal')
  @RequirePermissions('accounting:read')
  async journal(
    @CurrentContext() ctx: TenantRequestContext,
    @Query('page') page?: string,
  ) {
    return this.accountingService.listJournal(ctx.tenantId!, ctx.userId, {
      page: Number(page ?? 1),
      pageSize: 20,
    });
  }

  @Get('journal/:id')
  @RequirePermissions('accounting:read')
  async journalDetail(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.accountingService.journalDetail(ctx.tenantId!, ctx.userId, id);
  }

  @Post('journal')
  @RequirePermissions('accounting:write')
  async createEntry(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(journalCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.createJournalEntry(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'finance.journal_created',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'journal_entry',
      resourceId: result.id,
      metadata: {
        reference: result.reference ?? null,
        lineCount: Number((body as { lines?: unknown[] }).lines?.length ?? 0),
      },
    });
    return result;
  }

  @Post('journal/:id/post')
  @RequirePermissions('accounting:approve')
  async postEntry(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    const result = await this.accountingService.postJournalEntry(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({ action: 'finance.journal_posted', tenantId: ctx.tenantId!, actorId: ctx.userId, resourceType: 'journal_entry', resourceId: id });
    return result;
  }

  @Post('journal/:id/reverse')
  @RequirePermissions('accounting:approve')
  async reverseEntry(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    const result = await this.accountingService.reverseJournalEntry(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({ action: 'finance.journal_reversed', tenantId: ctx.tenantId!, actorId: ctx.userId, resourceType: 'journal_entry', resourceId: id });
    return result;
  }

  @Delete('journal/:id')
  @RequirePermissions('accounting:write')
  async deleteDraftEntry(@CurrentContext() ctx: TenantRequestContext, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    const result = await this.accountingService.deleteDraftJournalEntry(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({ action: 'finance.journal_draft_deleted', tenantId: ctx.tenantId!, actorId: ctx.userId, resourceType: 'journal_entry', resourceId: id });
    return result;
  }

  /**
   * C6 (audit 1): this church's OWN M-Pesa paybill (masked read-back —
   * secrets are encrypted at rest and never returned).
   */
  @Get('mpesa/settings')
  @RequirePermissions('settings:write')
  async mpesaSettings(@CurrentContext() ctx: TenantRequestContext) {
    return this.mpesaSettingsService.view(ctx.tenantId!, ctx.userId);
  }

  /** C6: store per-tenant Daraja credentials (AES-256-GCM at rest). */
  @Put('mpesa/settings')
  @RequirePermissions('settings:write')
  async saveMpesaSettings(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(mpesaSettingsSchema)) body: Record<string, unknown>,
  ) {
    const { mfaCode, ...settings } = body as {
      environment?: 'sandbox' | 'production';
      consumerKey: string;
      consumerSecret: string;
      passkey: string;
      initiatorName?: string;
      securityCredential?: string;
      shortcode: string;
      mfaCode?: string;
    };
    if (process.env.NODE_ENV !== 'test') {
      if (!mfaCode) throw new HttpException('A fresh MFA code is required to change the M-Pesa receiving account.', HttpStatus.BAD_REQUEST);
      if (!(await this.rateLimit.consume({ key: `mpesa-settings-mfa:${ctx.userId}`, limit: 5, windowMs: 5 * 60 * 1000 })).allowed) {
        throw new HttpException('Too many MFA attempts. Wait before retrying.', HttpStatus.TOO_MANY_REQUESTS);
      }
      await this.authService.verifyFreshMfaCode(ctx.userId, mfaCode);
    }
    const result = await this.mpesaSettingsService.save(
      ctx.tenantId!,
      ctx.userId,
      settings as never,
    );
    await this.audit.record({
      action: 'finance.mpesa_settings_saved',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'tenant',
      resourceId: ctx.tenantId!,
      metadata: { environment: settings.environment, shortcode: settings.shortcode },
    });
    return result;
  }

  @Get('expenses')
  @RequirePermissions('expenses:read')
  async expenses(@CurrentContext() ctx: TenantRequestContext, @Query('status') status?: string) {
    return this.accountingService.listExpenses(ctx.tenantId!, ctx.userId, { status });
  }

  @Post('expenses')
  @RequirePermissions('expenses:write')
  async createExpense(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(expenseCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.createExpense(ctx.tenantId!, ctx.userId, body as never);
    // H8 (audit round 5): finance edits are audit-logged.
    await this.audit.record({
      action: 'finance.expense_recorded',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'expense',
      resourceId: result.id,
      metadata: { amount: result.amount, category: result.category },
    });
    return result;
  }

  @Patch('expenses/:id')
  @RequirePermissions('expenses:write')
  async updateExpense(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(expenseUpdateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.updateExpense(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'finance.expense_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'expense',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Delete('expenses/:id')
  @RequirePermissions('expenses:write')
  async deleteExpense(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const result = await this.accountingService.deleteExpense(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({
      action: 'finance.expense_deleted',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'expense',
      resourceId: id,
    });
    return result;
  }

  @Patch('expenses/:id/decision')
  @RequirePermissions('expenses:approve')
  async decideExpense(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(expenseDecisionSchema)) body: { decision: 'approved' | 'rejected' | 'paid' },
  ) {
    const result = await this.accountingService.decideExpense(ctx.tenantId!, ctx.userId, id, body.decision);
    await this.audit.record({
      action: 'finance.expense_decided',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'expense',
      resourceId: id,
      metadata: { decision: body.decision, resultingStatus: result.status },
    });
    return result;
  }

  @Get('bank')
  @RequirePermissions('bank:read')
  async bank(@CurrentContext() ctx: TenantRequestContext) {
    return this.accountingService.bankOverview(ctx.tenantId!, ctx.userId);
  }

  @Post('bank/transactions')
  @RequirePermissions('bank:write')
  async addBankTransaction(
    @CurrentContext() ctx: TenantRequestContext,
    @Body(new ZodValidationPipe(bankTransactionCreateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.addBankTransaction(ctx.tenantId!, ctx.userId, body as never);
    await this.audit.record({
      action: 'finance.bank_transaction_recorded',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'bank_transaction',
      resourceId: result.id,
      metadata: { bankAccountId: result.bankAccountId, direction: result.direction, amount: result.amount },
    });
    return result;
  }

  @Patch('bank/transactions/:id/reconcile')
  @RequirePermissions('bank:write')
  async reconcile(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(bankReconcileSchema)) body: { reconciled: boolean },
  ) {
    const result = await this.accountingService.reconcileTransaction(ctx.tenantId!, ctx.userId, id, body.reconciled);
    await this.audit.record({
      action: 'finance.bank_transaction_reconciled',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'bank_transaction',
      resourceId: id,
      metadata: { reconciled: result.reconciled },
    });
    return result;
  }

  @Patch('bank/transactions/:id')
  @RequirePermissions('bank:write')
  async updateBankTransaction(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(bankTransactionUpdateSchema)) body: Record<string, unknown>,
  ) {
    const result = await this.accountingService.updateBankTransaction(ctx.tenantId!, ctx.userId, id, body as never);
    await this.audit.record({
      action: 'finance.bank_transaction_updated',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'bank_transaction',
      resourceId: id,
      metadata: { changedFields: Object.keys(body) },
    });
    return result;
  }

  @Delete('bank/transactions/:id')
  @RequirePermissions('bank:write')
  async deleteBankTransaction(
    @CurrentContext() ctx: TenantRequestContext,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
  ) {
    const result = await this.accountingService.deleteBankTransaction(ctx.tenantId!, ctx.userId, id);
    await this.audit.record({
      action: 'finance.bank_transaction_deleted',
      tenantId: ctx.tenantId!,
      actorId: ctx.userId,
      resourceType: 'bank_transaction',
      resourceId: id,
    });
    return result;
  }
}
