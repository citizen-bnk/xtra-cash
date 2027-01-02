import { PaymentPartnerMailJobsController, PaymentPartnerCorrespondence, PaymentPartnerCorrespondenceController, PartnerMailTransport } from './payment-partner-correspondence';
import { PartnerCompliance, PartnerComplianceController } from './partner-compliance';
import { ProviderOnboardingService, ProviderOnboardingController } from './provider-onboarding';
import { LenderLogos, LenderLogoController, OfficeLogoController } from './lender-logo';
import { LenderAgencyContracts, LenderAgencyContractController, OfficeAgencyContractController, OfficeAgencyContractListController } from './agency-contract';
import { AdminPlatformAgreementsController, LenderPlatformAgreementsController, PlatformAgreementsService } from './platform-agreements';
import { Module } from '@nestjs/common';
import { LenderProductPreparationController, LenderProductPreparationService } from './product-preparation';
import { ConsumerModule } from '../consumer/consumer.module';
import { LenderController } from './lender.controller';
import { LenderService } from './lender.service';
import { OfferAssistantService } from './offer-assistant.service';

import { PaydayModule } from '../payday/payday.module';
import { LenderOnboarding, LenderOnboardingController } from './onboarding';

@Module({
  imports: [ConsumerModule, PaydayModule],
  controllers: [PaymentPartnerMailJobsController, PaymentPartnerCorrespondenceController,PartnerComplianceController, ProviderOnboardingController, LenderLogoController, OfficeLogoController, LenderController, LenderOnboardingController, LenderAgencyContractController, OfficeAgencyContractController, OfficeAgencyContractListController, LenderPlatformAgreementsController, AdminPlatformAgreementsController, LenderProductPreparationController],
  providers: [PaymentPartnerCorrespondence, PartnerMailTransport,PartnerCompliance, ProviderOnboardingService, LenderLogos, LenderService, OfferAssistantService, LenderOnboarding, LenderAgencyContracts, PlatformAgreementsService, LenderProductPreparationService],
  exports: [LenderService],
})
export class LenderModule {}
