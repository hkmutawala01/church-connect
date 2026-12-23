import { Module } from '@nestjs/common';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { FamiliesController } from './families.controller';
import { FamiliesService } from './families.service';
import { VisitorsController } from './visitors.controller';
import { VisitorsService } from './visitors.service';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { GroupsController, MinistriesController } from './ministries.controller';
import { MinistriesService } from './ministries.service';
import { EventsController, VolunteersController } from './events.controller';
import { EventsService } from './events.service';

/** Church operations domain: people, families, visitors, attendance,
 * ministries, groups, events and volunteers. */
@Module({
  controllers: [
    MembersController,
    FamiliesController,
    VisitorsController,
    AttendanceController,
    MinistriesController,
    GroupsController,
    EventsController,
    VolunteersController,
  ],
  providers: [
    MembersService,
    FamiliesService,
    VisitorsService,
    AttendanceService,
    MinistriesService,
    EventsService,
  ],
})
export class OperationsModule {}
