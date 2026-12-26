import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { RequiresLiveFeature } from '../common/launch-controls';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { BillerService } from './biller.service';
import { BillerIntakeService } from './biller-intake.service';
import { Throttle } from '@nestjs/throttler';

class LinkAccountDto { @IsString() @MinLength(1) billerId:string; @IsString() @MinLength(4) @MaxLength(80) accountReference:string; @IsOptional() @IsString() @MaxLength(60) nickname?:string; }
class AutoPayDto { @IsInt() @Min(100) thresholdCents:number; @IsInt() @Min(100) maxPaymentCents:number; @IsBoolean() enabled:boolean; }
class PayDto { @IsString() @MinLength(8) @MaxLength(80) idempotencyKey:string; }
class RegisterBillerDto { @IsString() @MinLength(2) @MaxLength(100) name:string; @IsString() @MinLength(3) @MaxLength(50) slug:string; @IsOptional() @IsString() @MaxLength(40) category?:string; @IsIn(['MEERKAT_UTILITIES','GENERIC']) providerKey:'MEERKAT_UTILITIES'|'GENERIC'; }
class RequestBillerDto { @IsString() @MinLength(3) @MaxLength(100) name:string; @IsString() @MinLength(4) @MaxLength(80) accountReference:string; @IsOptional() @IsInt() @Min(100) estimatedAmountCents?:number; @IsOptional() @IsString() @MaxLength(500) selectedWebsite?:string; }
class SearchBillerDto { @IsString() @MinLength(3) @MaxLength(100) name:string; }
class UpdateLeadDto { @IsOptional() @IsString() @MaxLength(500) website?:string; @IsOptional() @IsString() @MaxLength(254) contactEmail?:string; @IsOptional() @IsIn(['NEW','RESEARCHING','CONTACTED','ONBOARDING','CONNECTED','CLOSED']) status?:string; }

@Roles('CONSUMER')
@Controller('bill-payments')
export class CustomerBillerController {
  constructor(private service:BillerService,private intake:BillerIntakeService){}
  @Get('billers') billers(){return this.service.registry();}
  @Get('accounts') accounts(@CurrentUser() u:AuthUser){return this.service.accounts(u.id);}
  @Get('requests') requests(@CurrentUser() u:AuthUser){return this.intake.customerRequests(u.id);}
  @Post('search') @Throttle({default:{limit:5,ttl:60000}}) search(@Body() d:SearchBillerDto){return this.intake.search(d.name);}
  @RequiresLiveFeature('billerDiscovery') @Post('requests') @Throttle({default:{limit:5,ttl:600000}}) request(@CurrentUser() u:AuthUser,@Body() d:RequestBillerDto){return this.intake.request(u,d);}
  @RequiresLiveFeature('billPayments') @Post('accounts') link(@CurrentUser() u:AuthUser,@Body() d:LinkAccountDto){return this.service.addAccount(u,d);}
  @RequiresLiveFeature('billPayments') @Post('accounts/:id/refresh') refresh(@CurrentUser() u:AuthUser,@Param('id') id:string){return this.service.refresh(u,id);}
  @RequiresLiveFeature('billPayments') @Put('accounts/:id/auto-pay') autoPay(@CurrentUser() u:AuthUser,@Param('id') id:string,@Body() d:AutoPayDto){return this.service.autoPayRule(u,id,d);}
  @RequiresLiveFeature('billPayments') @Post('bills/:id/pay-wallet') pay(@CurrentUser() u:AuthUser,@Param('id') id:string,@Body() d:PayDto){return this.service.payFromWallet(u,id,d.idempotencyKey);}
}

@Roles('ADMIN','SUPER_ADMIN')
@Controller('admin/billers')
export class BillerAdminController {
  constructor(private service:BillerService,private intake:BillerIntakeService){}
  @Get() list(){return this.service.adminList();}
  @Post() register(@CurrentUser() u:AuthUser,@Body() d:RegisterBillerDto){return this.service.register(u,d);}
  @Post('activate-uat') activateUat(@CurrentUser() u:AuthUser){return this.service.activateUat(u);}
}

@Roles('SALES_REP','ADMIN','SUPER_ADMIN')
@Controller('biller-leads')
export class BillerLeadController {
  constructor(private intake:BillerIntakeService){}
  @Get() leads(){return this.intake.leads();}
  @Put(':id') updateLead(@CurrentUser() u:AuthUser,@Param('id') id:string,@Body() d:UpdateLeadDto){return this.intake.updateLead(u,id,d);}
  @Post(':id/introduction') introduction(@CurrentUser() u:AuthUser,@Param('id') id:string){return this.intake.sendIntroduction(u,id);}
}
