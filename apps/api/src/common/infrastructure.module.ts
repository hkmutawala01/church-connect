/**
 * Infrastructure providers: validated config, the application database pool
 * (restricted `church_app` role — RLS applies) and an audit service.
 */
import {
  Inject,
  Module,
  OnModuleDestroy,
  Global,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { loadAppConfig, type AppConfig } from '@church-connect/config';
import { MailService, MAIL_TRANSPORT_OVERRIDE } from './mail.service';
import { createDb, createPool, type Db } from '@church-connect/database';
import { AuditService } from './audit.service';
import { RateLimitService } from './rate-limit.service';
import { MetricsService } from './metrics.service';
import { APP_CONFIG, PG_POOL, DB } from './tokens';


@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: (): AppConfig => loadAppConfig() },
    {
      provide: PG_POOL,
      useFactory: (config: AppConfig): Pool => createPool(config.DATABASE_URL),
      inject: [APP_CONFIG],
    },
    {
      provide: DB,
      useFactory: (pool: Pool): Db => createDb(pool),
      inject: [PG_POOL],
    },
    AuditService,
    RateLimitService,
    MetricsService,
    MailService,
    { provide: MAIL_TRANSPORT_OVERRIDE, useValue: null },
  ],
  exports: [APP_CONFIG, PG_POOL, DB, AuditService, RateLimitService, MetricsService, MailService],
})
export class InfrastructureModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
