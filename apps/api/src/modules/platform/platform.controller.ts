import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { uuidSchema } from '@church-connect/validation';
import { PlatformRoute, RequirePermissions, CurrentUser } from '../../common/auth.decorators';
import type { AuthenticatedUser } from '../../common/auth.decorators';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { PlatformService } from './platform.service';

const statusSchema = z.object({
  status: z.enum(['active', 'suspended', 'pending']),
});

const planChangeSchema = z.object({
  planCode: z.string().trim().min(1).max(50),
});

const offboardSchema = z.object({
  confirmSlug: z.string().trim().min(1).max(100),
});

@ApiTags('platform')
@PlatformRoute()
@Controller('platform')
export class PlatformController {
  constructor(private readonly platformService: PlatformService) {}

  @Get('overview')
  @RequirePermissions('platform:tenants:read')
  async overview() {
    return this.platformService.overview();
  }

  @Get('tenants')
  @RequirePermissions('platform:tenants:read')
  async tenants(@Query('q') q?: string, @Query('page') page?: number, @Query('pageSize') pageSize?: number) {
    return this.platformService.listTenants({ q, page, pageSize });
  }

  @Get('tenants/:id')
  @RequirePermissions('platform:tenants:read')
  async tenantDetail(@Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.platformService.tenantDetail(id);
  }

  /** Approve / suspend / reactivate. */
  @Post('tenants/:id/status')
  @RequirePermissions('platform:tenants:write')
  async setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(statusSchema)) body: { status: 'active' | 'suspended' | 'pending' },
  ) {
    return this.platformService.setTenantStatus(id, body.status, user.id, user.email);
  }

  /** Change subscription plan (history preserved in the audit trail). */
  @Post('tenants/:id/subscription')
  @RequirePermissions('platform:subscriptions:write')
  async changePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(planChangeSchema)) body: { planCode: string },
  ) {
    return this.platformService.changePlan(id, body.planCode, user.id, user.email);
  }

  /** Full data export for the tenant (portability / offboarding). Audit-logged. */
  @Get('tenants/:id/export')
  @RequirePermissions('platform:tenants:write')
  async exportTenant(@CurrentUser() user: AuthenticatedUser, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.platformService.exportTenantData(id, user.id, user.email);
  }

  /** Irreversible offboarding: deletes the tenant and all its data. */
  @Post('tenants/:id/offboard')
  @RequirePermissions('platform:tenants:write')
  async offboard(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(uuidSchema)) id: string,
    @Body(new ZodValidationPipe(offboardSchema)) body: { confirmSlug: string },
  ) {
    return this.platformService.offboardTenant(id, body.confirmSlug, user.id, user.email);
  }

  @Get('plans')
  @RequirePermissions('platform:plans:read')
  async plans() {
    return this.platformService.plans();
  }

  // ── Billing ─────────────────────────────────────────────────────────────

  @Get('invoices')
  @RequirePermissions('platform:subscriptions:read')
  async invoices(@Query('status') status?: string, @Query('page') page?: number, @Query('pageSize') pageSize?: number) {
    return this.platformService.listInvoices({ status, page, pageSize });
  }

  /** Issue this month's invoices for all live subscriptions (idempotent). */
  @Post('invoices/issue')
  @RequirePermissions('platform:subscriptions:write')
  async issueInvoices(@CurrentUser() user: AuthenticatedUser) {
    return this.platformService.issueInvoices(user.id, user.email);
  }

  @Post('invoices/:id/paid')
  @RequirePermissions('platform:subscriptions:write')
  async markInvoicePaid(@CurrentUser() user: AuthenticatedUser, @Param('id', new ZodValidationPipe(uuidSchema)) id: string) {
    return this.platformService.markInvoicePaid(id, user.id, user.email);
  }

  @Get('audit')
  @RequirePermissions('platform:audit:read')
  async audit(@Query('page') page?: number, @Query('pageSize') pageSize?: number) {
    return this.platformService.auditFeed({ page, pageSize });
  }
}
