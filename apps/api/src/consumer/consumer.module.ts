import { Module } from '@nestjs/common';
import { AffiliateModule } from '../affiliate/affiliate.module';
import { ConsumerController } from './consumer.controller';
import { ServiceProfileController } from './service-profile.controller';
import { KycService } from './kyc.service';
import { CreditService } from './credit.service';
import { CardsService } from './cards.service';
import { AuthorizationService } from './authorization.service';
import { LoansService } from './loans.service';

import { WalletMandates, WalletRecoveryController } from './wallet-recovery';

@Module({
  imports: [AffiliateModule],
  controllers: [ConsumerController, ServiceProfileController, WalletRecoveryController],
  providers: [KycService, CreditService, CardsService, AuthorizationService, LoansService, WalletMandates],
  exports: [KycService, CreditService, CardsService, AuthorizationService, LoansService],
})
export class ConsumerModule {}
