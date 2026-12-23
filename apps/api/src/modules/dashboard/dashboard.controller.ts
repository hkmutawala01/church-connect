import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { DashboardService } from './dashboard.service';

@ApiTags('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  /**
   * People / attendance / engagement aggregates. Permission-safe for any
   * members:read holder (admin and pastor portals alike) — financial data is
   * deliberately NOT included; see `giving` below.
   */
  @Get('summary')
  @RequirePermissions('members:read')
  async summary(@CurrentContext() ctx: TenantRequestContext) {
    return this.dashboardService.summary(ctx.tenantId!, ctx.userId);
  }

  /** Financial KPIs for the admin dashboard — requires the giving grant. */
  @Get('giving')
  @RequirePermissions('giving:read')
  async giving(@CurrentContext() ctx: TenantRequestContext) {
    return this.dashboardService.giving(ctx.tenantId!, ctx.userId);
  }
}
