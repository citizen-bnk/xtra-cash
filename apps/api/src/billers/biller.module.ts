import { Module } from '@nestjs/common';
import { BillerService } from './biller.service';
import { BillerAdminController, CustomerBillerController } from './biller.controller';
@Module({controllers:[BillerAdminController,CustomerBillerController],providers:[BillerService],exports:[BillerService]})
export class BillerModule{}
