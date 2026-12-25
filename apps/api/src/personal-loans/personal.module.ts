import { AccountWalletController, WalletDepositAdminController, WalletDepositSettingsController, WalletDepositProofWebhookController, CustomerDepositBankProofController, AccountWalletService } from './account-wallet';
import { ActivityNotificationModule } from './activity-notifications';
import { PersonalCheckoutController } from "./checkout";
import { Module } from "@nestjs/common";
import { LenderAccessService, LenderAccessController } from './lender-access';
import {RoutingService,RoutingController} from './routing';
import {LoanOperationsService,LoanOperationsController} from './loan-operations';
import {LenderModule} from '../lender/lender.module';
import { ConsumerModule } from "../consumer/consumer.module";
import {
  PersonalLoanController,
  PersonalLenderController,
} from "./personal.controller";
import { PersonalLoanService } from "./personal.service";
import { SettlementService } from "./settlement.service";
import { MoneyConnector } from "./money-connector";
import {
  SettlementController,
  WalletController,
  MoneyController,
} from "./settlement.controller";
import {
  DecisionAiController,
  LenderAiController,
  LenderAiProviderController,
  ApplicantReviewController,
} from "./lender-ai.controller";
import { LenderAiService } from "./lender-ai.service";
import { LenderAiModel } from "./lender-ai-model";
import {
  WorkAssistantController,
  WorkAssistantService,
  WorkAssistantModel,
} from "./work-assistant";
import { VaultService } from './vault.service';
import { LoanPolicyService } from './loan-policy.service';
import { LoanLimitsController, LoanPolicyAdminController } from './loan-policy.controller';
import { CustomerAssistantController } from './customer-assistant';
import { MarketingModule } from '../marketing/marketing.module';
import { PersonalGuaranteesController } from './guarantees';
import { DisbursementProofController, DisbursementProofService } from './disbursement-proof';
import { WalletTransfersController, WalletTransfersService } from './wallet-transfers';
@Module({
  imports: [ConsumerModule, LenderModule, MarketingModule, ActivityNotificationModule],
  controllers: [
    LoanLimitsController, LoanPolicyAdminController,
    AccountWalletController, WalletDepositAdminController, WalletDepositSettingsController, WalletDepositProofWebhookController, CustomerDepositBankProofController,
    WalletTransfersController,
    PersonalCheckoutController, DisbursementProofController,
    PersonalGuaranteesController,
    LoanOperationsController,
    RoutingController,
    LenderAccessController,
    PersonalLoanController,
    PersonalLenderController,
    SettlementController,
    WalletController,
    MoneyController,
    DecisionAiController,
    LenderAiController,
    LenderAiProviderController,
    ApplicantReviewController,
    WorkAssistantController,
    CustomerAssistantController,
  ],
  providers: [
    LoanPolicyService,
    AccountWalletService, DisbursementProofService,
    WalletTransfersService,
    LoanOperationsService,
    RoutingService,
    LenderAccessService,
    PersonalLoanService,
    SettlementService,
    MoneyConnector,
    LenderAiService,
    LenderAiModel,
    WorkAssistantService,
    WorkAssistantModel,
    VaultService,
  ],
  exports: [PersonalLoanService],
})
export class PersonalLoanModule {}
