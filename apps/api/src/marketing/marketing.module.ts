import { MarketingCommandController, MarketingFeedbackController, MarketingPublishingController, MarketingCommandService } from './marketing-command';
import { FireFilesAdminController, FireFilesPublicController, FireFilesService } from './fire-files';
import { Module } from '@nestjs/common';
import { LenderMarketingController, MemberMarketingController, PublicCampaignController } from './marketing.controller';
import { MarketingService } from './marketing.service';
import { PushService } from './push.service';
import { MarketingJobsController } from './marketing-jobs.controller';
import { PublicPreciousAffinityController } from './public-precious-affinity';
@Module({ controllers: [FireFilesAdminController, FireFilesPublicController, MarketingCommandController, MarketingFeedbackController, MarketingPublishingController, LenderMarketingController, MemberMarketingController, PublicCampaignController, PublicPreciousAffinityController, MarketingJobsController], providers: [FireFilesService, MarketingCommandService, MarketingService, PushService], exports: [MarketingService] })
export class MarketingModule {}
