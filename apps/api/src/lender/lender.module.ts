import { PartnerCompliance, PartnerComplianceController } from './partner-compliance';
import { LenderLogos, LenderLogoController, OfficeLogoController } from './lender-logo';
import { LenderAgencyContracts, LenderAgencyContractController, OfficeAgencyContractController } from './agency-contract';
import { Module } from '@nestjs/common';
import { ConsumerModule } from '../consumer/consumer.module';
import { LenderController } from './lender.controller';
import { LenderService } from './lender.service';
import { OfferAssistantService } from './offer-assistant.service';

import { PaydayModule } from '../payday/payday.module';
import { LenderOnboarding, LenderOnboardingController } from './onboarding';

@Module({
  imports: [ConsumerModule, PaydayModule],
  controllers: [PartnerComplianceController, LenderLogoController, OfficeLogoController, LenderController, LenderOnboardingController, LenderAgencyContractController, OfficeAgencyContractController],
  providers: [PartnerCompliance, LenderLogos, LenderService, OfferAssistantService, LenderOnboarding, LenderAgencyContracts],
  exports: [LenderService],
})
export class LenderModule {}
