import { Module } from '@nestjs/common';
import { BillerService } from './biller.service';
import { BillerAdminController, BillerLeadController, CustomerBillerController } from './biller.controller';
import { BillerIntakeService } from './biller-intake.service';
@Module({controllers:[BillerAdminController,BillerLeadController,CustomerBillerController],providers:[BillerService,BillerIntakeService],exports:[BillerService,BillerIntakeService]})
export class BillerModule{}
