import { Module } from '@nestjs/common';
import { StaffController, StaffDataRequestController } from './staff.controller';
import { StaffService } from './staff.service';

/** Staff management (audit round 3, C8). */
@Module({
  controllers: [
    // H9: DSAR processing routes.
    StaffDataRequestController,
    StaffController,
  ],
  providers: [StaffService],
})
export class StaffModule {}
