import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { InfrastructureModule } from './common/infrastructure.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { ScopeGuard } from './common/guards/scope.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { PublicModule } from './modules/public/public.module';
import { PlatformModule } from './modules/platform/platform.module';
import { DevModule } from './modules/dev/dev.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { OperationsModule } from './modules/operations/operations.module';
import { FinanceModule } from './modules/finance/finance.module';
import { CareModule } from './modules/care/care.module';
import { MeModule } from './modules/me/me.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AutomationsModule } from './modules/automations/automations.module';
import { InsightsModule } from './modules/insights/insights.module';
import { DigitalModule } from './modules/digital/digital.module';
import { StaffModule } from './modules/staff/staff.module';

@Module({
  imports: [
    InfrastructureModule,
    HealthModule,
    AuthModule,
    PublicModule,
    PlatformModule,
    DevModule,
    DashboardModule,
    OperationsModule,
    FinanceModule,
    CareModule,
    MeModule,
    AnalyticsModule,
    DigitalModule,
    AutomationsModule,
    InsightsModule,
    StaffModule,
  ],
  providers: [
    // Execution order: authenticate → resolve scope (tenant/platform) →
    // enforce route permissions.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ScopeGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
