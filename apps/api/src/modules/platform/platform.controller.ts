import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PlatformRoute, RequirePermissions } from '../../common/auth.decorators';
import { PlatformService } from './platform.service';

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
}
