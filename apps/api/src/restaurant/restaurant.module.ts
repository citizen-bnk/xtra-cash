import { Module } from '@nestjs/common';
import { CustomerReceiptsController, RestaurantController, RestaurantNotificationsController } from './restaurant.controller';
import { RestaurantService } from './restaurant.service';
import { RestaurantPayoutService } from './restaurant-payout.service';
import { RestaurantAdminController, RestaurantPortalController, RestaurantPayoutJobController, RestaurantStaffController } from './restaurant-payout.controller';

import { MerchantClaimController, MerchantClaimService } from './merchant-claim';
import { ConsumerModule } from '../consumer/consumer.module';

@Module({ imports: [ConsumerModule], controllers: [MerchantClaimController, RestaurantController, CustomerReceiptsController, RestaurantNotificationsController, RestaurantAdminController, RestaurantPortalController, RestaurantStaffController, RestaurantPayoutJobController], providers: [MerchantClaimService, RestaurantService, RestaurantPayoutService] })
export class RestaurantModule {}
