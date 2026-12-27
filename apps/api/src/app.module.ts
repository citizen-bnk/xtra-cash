import { Module } from '@nestjs/common';
import { ActivityInterceptor } from './common/activity.interceptor';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { isIndependentDevTarget } from './integrations/independent-dev';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DbModule } from './common/db.module';
import { CommonModule } from './common/common.module';
import { AuthGuard } from './common/auth';
import { IntegrationsModule } from './integrations/integrations.module';
import { AuthModule } from './auth/auth.module';
import { ConsumerModule } from './consumer/consumer.module';
import { LenderModule } from './lender/lender.module';
import { AffiliateModule } from './affiliate/affiliate.module';
import { AdminModule } from './admin/admin.module';
import { CardNetworkModule } from './card-network/card-network.module';
import { HealthController } from './health.controller';
import { JobsService } from './common/jobs.service';
import { JobsController } from './common/jobs.controller';
import { PersonalLoanModule } from './personal-loans/personal.module';
import { MarketingModule } from './marketing/marketing.module';
import { PaydayModule } from './payday/payday.module';
import { RestaurantModule } from './restaurant/restaurant.module';

import { LaunchControlsController, LaunchFeatureGuard } from './common/launch-controls';
import { ChatIntegrationModule } from './chat-integration/chat-integration.module';
import { AnalyticsController } from './common/analytics.controller';
import { BillerModule } from './billers/biller.module';
import { UserMailbox, UserMailboxController } from './mailbox/user-mailbox';
import { WorkspaceSummary, WorkspaceController } from './workspace/workspace-summary';
import { CompanyContactController } from './common/company-contact.controller';

@Module({
  imports: [
    ScheduleModule.forRoot(isIndependentDevTarget() ? { cronJobs: false, intervals: false, timeouts: false } : {}),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN ?? 300) }]),
    DbModule,
    CommonModule,
    IntegrationsModule,
    AuthModule,
    AffiliateModule,
    ConsumerModule,
    LenderModule,
    AdminModule,
    CardNetworkModule,
    PersonalLoanModule,
    MarketingModule,
    PaydayModule,
    RestaurantModule,
    BillerModule,
    ChatIntegrationModule,
  ],
  controllers: [HealthController, JobsController, LaunchControlsController, AnalyticsController, UserMailboxController, WorkspaceController, CompanyContactController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: LaunchFeatureGuard },
    JobsService,
    UserMailbox,
    WorkspaceSummary,
  ],
})
export class AppModule {}

