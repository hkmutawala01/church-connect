import { Module } from '@nestjs/common';
import { AutomationsModule } from '../automations/automations.module';
import {
  CommsController,
  DiscipleshipController,
  MediaController,
  SermonsController,
} from './digital.controller';
import { DigitalService } from './digital.service';
import { JobService } from './job.service';
import { createExpoRelay, PUSH_RELAY } from './push-relay';
import { PushService } from './push.service';
import { WorshipController } from './worship.controller';
import { WorshipService } from './worship.service';

/** Digital ministry: sermons & media, discipleship, communication, worship, jobs, push. */
@Module({
  imports: [AutomationsModule],
  controllers: [SermonsController, MediaController, DiscipleshipController, CommsController, WorshipController],
  providers: [
    DigitalService,
    JobService,
    WorshipService,
    PushService,
    {
      // The Expo network boundary, injectable so tests replace exactly this
      // seam. Unconfigured (no EXPO_PUSH_ACCESS_TOKEN) is a valid, honest
      // runtime mode: pushes are skipped, in-app delivery continues.
      provide: PUSH_RELAY,
      useFactory: () => createExpoRelay(process.env.EXPO_PUSH_ACCESS_TOKEN),
    },
  ],
  exports: [JobService, PushService],
})
export class DigitalModule {}
