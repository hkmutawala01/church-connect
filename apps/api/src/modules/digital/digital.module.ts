import { Module } from '@nestjs/common';
import {
  CommsController,
  DiscipleshipController,
  MediaController,
  SermonsController,
} from './digital.controller';
import { DigitalService } from './digital.service';
import { JobService } from './job.service';
import { WorshipController } from './worship.controller';
import { WorshipService } from './worship.service';

/** Digital ministry: sermons & media, discipleship, communication, worship, jobs. */
@Module({
  controllers: [SermonsController, MediaController, DiscipleshipController, CommsController, WorshipController],
  providers: [DigitalService, JobService, WorshipService],
  exports: [JobService],
})
export class DigitalModule {}
