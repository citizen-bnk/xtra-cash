import { Module } from '@nestjs/common';
import { ConsumerModule } from '../consumer/consumer.module';
import { LenderController } from './lender.controller';
import { LenderService } from './lender.service';
import { OfferAssistantService } from './offer-assistant.service';

import { PaydayModule } from '../payday/payday.module';
import { LenderOnboarding, LenderOnboardingController } from './onboarding';

@Module({
  imports: [ConsumerModule, PaydayModule],
  controllers: [LenderController, LenderOnboardingController],
  providers: [LenderService, OfferAssistantService, LenderOnboarding],
  exports: [LenderService],
})
export class LenderModule {}
