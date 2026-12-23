import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

/** Staff management (audit round 3, C8). */
@Module({
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
