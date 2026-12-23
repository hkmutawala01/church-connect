import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth.decorators';
import { PublicTenantService } from './public-tenant.service';

@ApiTags('public')
@Controller('public')
export class PublicController {
  constructor(private readonly tenantService: PublicTenantService) {}

  /** Church directory for the mobile app's church-selection screen. */
  @Public()
  @Get('tenants')
  async tenants() {
    const items = await this.tenantService.listTenants();
    return { items };
  }

  /** Everything the public website needs to render a church's site. */
  @Public()
  @Get('tenant/:slug')
  async tenant(@Param('slug') slug: string) {
    return this.tenantService.getTenantBySlug(slug);
  }

  /** Upcoming public events for the public website. */
  @Public()
  @Get('tenant/:slug/events')
  async events(@Param('slug') slug: string) {
    return this.tenantService.listPublicEvents(slug);
  }
}
