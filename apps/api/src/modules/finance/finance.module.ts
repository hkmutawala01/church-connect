import { Module } from '@nestjs/common';
import { GivingController, AccountingController } from './finance.controller';
import { PaymentsController } from './payments.controller';
import { GivingService } from './giving.service';
import { AccountingService } from './accounting.service';
import { MpesaService } from './mpesa.service';
import { MpesaSettingsService } from './mpesa-settings.service';
import { DARAJA_CLIENT_OVERRIDE } from './daraja.client';
import { AuthModule } from '../auth/auth.module';

/**
 * Finance domain: giving, M-Pesa payments, ledger, expenses and bank
 * reconciliation. The Daraja override token is `null` in production (the
 * service then builds its client from MPESA_* env vars); integration tests
 * replace it to drive live-mode verification paths deterministically.
 */
@Module({
  imports: [AuthModule],
  controllers: [GivingController, AccountingController, PaymentsController],
  providers: [
    GivingService,
    AccountingService,
    MpesaService,
    MpesaSettingsService,
    { provide: DARAJA_CLIENT_OVERRIDE, useValue: null },
  ],
  exports: [GivingService, MpesaService],
})
export class FinanceModule {}
