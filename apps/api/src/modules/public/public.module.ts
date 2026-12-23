import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicTenantService } from './public-tenant.service';
import { PublicIntakeService } from './public-intake.service';

@Module({
  controllers: [PublicController],
  providers: [PublicTenantService, PublicIntakeService],
})
export class PublicModule {}
