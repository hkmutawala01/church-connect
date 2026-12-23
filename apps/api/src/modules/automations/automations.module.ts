import { Module } from '@nestjs/common';
import { AutomationService } from './automations.service';
import { AutomationsController } from './automations.controller';

/** Automation rules engine (R3). The daily runner is wired in DigitalModule's JobService. */
@Module({
  controllers: [AutomationsController],
  providers: [AutomationService],
  exports: [AutomationService],
})
export class AutomationsModule {}
