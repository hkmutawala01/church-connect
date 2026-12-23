import { Module } from '@nestjs/common';
import {
  ChildrenController,
  PastoralController,
  PrayerController,
  WelfareController,
} from './care.controller';
import { CareService } from './care.service';
import { ChildrenService } from './children.service';

/** Pastoral care domain: prayer, cases, welfare, children & safeguarding. */
@Module({
  controllers: [PrayerController, PastoralController, WelfareController, ChildrenController],
  providers: [CareService, ChildrenService],
})
export class CareModule {}
