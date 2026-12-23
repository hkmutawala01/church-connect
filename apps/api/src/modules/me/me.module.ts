import { Module } from '@nestjs/common';
import { DigitalModule } from '../digital/digital.module';
import { FinanceModule } from '../finance/finance.module';
import { MeController } from './me.controller';
import { MeService } from './me.service';

/** Member self-service (mobile app surface). Reuses the finance engine. */
@Module({
  imports: [FinanceModule, DigitalModule],
  controllers: [MeController],
  providers: [MeService],
})
export class MeModule {}
