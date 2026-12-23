import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicTenantService } from './public-tenant.service';

@Module({
  controllers: [PublicController],
  providers: [PublicTenantService],
})
export class PublicModule {}
