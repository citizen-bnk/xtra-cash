import { Module } from '@nestjs/common';
import { PaydayController } from './payday.controller';
import { PaydayService } from './payday.service';
import { LeadAssistantController, LeadAssistantService } from './lead-assistant';
import { PaydayIntakeController, PaydayIntakeService } from './intake';
@Module({controllers:[PaydayController,LeadAssistantController,PaydayIntakeController],providers:[PaydayService,LeadAssistantService,PaydayIntakeService]})
export class PaydayModule {}
