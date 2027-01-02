import { Module } from '@nestjs/common';
import { PaydayController } from './payday.controller';
import { PaydayService } from './payday.service';
import { LeadAssistantController, LeadAssistantService } from './lead-assistant';
import { PaydayIntakeController, PaydayIntakeService } from './intake';
import { PaydayPublicEnquiryController } from './public-enquiry';
@Module({exports:[PaydayService],controllers:[PaydayController,LeadAssistantController,PaydayIntakeController,PaydayPublicEnquiryController],providers:[PaydayService,LeadAssistantService,PaydayIntakeService]})
export class PaydayModule {}
