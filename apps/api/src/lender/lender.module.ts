import { PartnerCompliance, PartnerComplianceController } from './partner-compliance';
import { ProviderOnboardingService, ProviderOnboardingController } from './provider-onboarding';
import { LenderLogos, LenderLogoController, OfficeLogoController } from './lender-logo';
import { LenderAgencyContracts, LenderAgencyContractController, OfficeAgencyContractController, OfficeAgencyContractListController } from './agency-contract';
import { AdminPlatformAgreementsController, LenderPlatformAgreementsController, PlatformAgreementsService } from './platform-agreements';
import { Module } from '@nestjs/common';
import { ConsumerModule } from '../consumer/consumer.module';
import { LenderController } from './lender.controller';
import { LenderService } from './lender.service';
import { OfferAssistantService } from './offer-assistant.service';

import { PaydayModule } from '../payday/payday.module';
import { LenderOnboarding, LenderOnboardingController } from './onboarding';

@Module({
  imports: [ConsumerModule, PaydayModule],
  controllers: [PartnerComplianceController, ProviderOnboardingController, LenderLogoController, OfficeLogoController, LenderController, LenderOnboardingController, LenderAgencyContractController, OfficeAgencyContractController, OfficeAgencyContractListController, LenderPlatformAgreementsController, AdminPlatformAgreementsController],
  providers: [PartnerCompliance, ProviderOnboardingService, LenderLogos, LenderService, OfferAssistantService, LenderOnboarding, LenderAgencyContracts, PlatformAgreementsService],
  exports: [LenderService],
})
export class LenderModule {}
