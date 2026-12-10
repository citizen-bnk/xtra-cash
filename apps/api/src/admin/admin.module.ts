import { Module } from '@nestjs/common';
import { ConsumerModule } from '../consumer/consumer.module';
import { LenderModule } from '../lender/lender.module';
import { AffiliateModule } from '../affiliate/affiliate.module';
import { AdminController } from './admin.controller';
import { PricingController, PricingService } from './pricing';
import { AdminService } from './admin.service';
import { DeveloperOperationsController, DeveloperOperationsService } from './developer-operations.controller';

@Module({
  imports: [ConsumerModule, LenderModule, AffiliateModule],
  controllers: [AdminController, DeveloperOperationsController, PricingController],
  providers: [AdminService, PricingService, DeveloperOperationsService],
})
export class AdminModule {}
