import { Module } from '@nestjs/common';
import { GivingController, AccountingController } from './finance.controller';
import { PaymentsController } from './payments.controller';
import { GivingService } from './giving.service';
import { AccountingService } from './accounting.service';
import { MpesaService } from './mpesa.service';

/**
 * Finance domain: giving, M-Pesa payments, ledger, expenses and bank
 * reconciliation.
 */
@Module({
  controllers: [GivingController, AccountingController, PaymentsController],
  providers: [GivingService, AccountingService, MpesaService],
  exports: [GivingService, MpesaService],
})
export class FinanceModule {}
