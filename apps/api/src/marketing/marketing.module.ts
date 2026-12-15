import { MarketingCommandController, MarketingFeedbackController, MarketingPublishingController, MarketingCommandService } from './marketing-command';
import { Module } from '@nestjs/common';
import { LenderMarketingController, MemberMarketingController, PublicCampaignController } from './marketing.controller';
import { MarketingService } from './marketing.service';
import { PushService } from './push.service';
import { MarketingJobsController } from './marketing-jobs.controller';
@Module({ controllers: [MarketingCommandController, MarketingFeedbackController, MarketingPublishingController, LenderMarketingController, MemberMarketingController, PublicCampaignController, MarketingJobsController], providers: [MarketingCommandService, MarketingService, PushService], exports: [MarketingService] })
export class MarketingModule {}
