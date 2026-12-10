import { Module } from '@nestjs/common';
import { CustomerReceiptsController, RestaurantController, RestaurantNotificationsController } from './restaurant.controller';
import { RestaurantService } from './restaurant.service';
import { RestaurantPayoutService } from './restaurant-payout.service';
import { RestaurantAdminController, RestaurantPortalController, RestaurantPayoutJobController, RestaurantStaffController } from './restaurant-payout.controller';

import { MerchantClaimController, MerchantClaimService } from './merchant-claim';

@Module({ controllers: [MerchantClaimController, RestaurantController, CustomerReceiptsController, RestaurantNotificationsController, RestaurantAdminController, RestaurantPortalController, RestaurantStaffController, RestaurantPayoutJobController], providers: [MerchantClaimService, RestaurantService, RestaurantPayoutService] })
export class RestaurantModule {}
