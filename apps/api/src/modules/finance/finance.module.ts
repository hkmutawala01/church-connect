import { Module } from '@nestjs/common';
import { GivingController, AccountingController } from './finance.controller';
import { GivingService } from './giving.service';
import { AccountingService } from './accounting.service';

/** Finance domain: giving, ledger, expenses and bank reconciliation. */
@Module({
  controllers: [GivingController, AccountingController],
  providers: [GivingService, AccountingService],
  exports: [GivingService],
})
export class FinanceModule {}
