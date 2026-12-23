import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth.decorators';
import type { TenantRequestContext } from '../../common/auth.decorators';
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  /** Aggregated trends for the admin analytics dashboard. */
  @Get('overview')
  @RequirePermissions('members:read')
  async overview(@CurrentContext() ctx: TenantRequestContext) {
    return this.analyticsService.overview(ctx.tenantId!, ctx.userId);
  }
}
