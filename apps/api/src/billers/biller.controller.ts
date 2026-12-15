import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { RequiresLiveFeature } from '../common/launch-controls';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { BillerService } from './biller.service';

class LinkAccountDto { @IsString() @MinLength(1) billerId:string; @IsString() @MinLength(4) @MaxLength(80) accountReference:string; @IsOptional() @IsString() @MaxLength(60) nickname?:string; }
class AutoPayDto { @IsInt() @Min(100) thresholdCents:number; @IsInt() @Min(100) maxPaymentCents:number; @IsBoolean() enabled:boolean; }
class PayDto { @IsString() @MinLength(8) @MaxLength(80) idempotencyKey:string; }
class RegisterBillerDto { @IsString() @MinLength(2) @MaxLength(100) name:string; @IsString() @MinLength(3) @MaxLength(50) slug:string; @IsOptional() @IsString() @MaxLength(40) category?:string; @IsIn(['MEERKAT_UTILITIES','GENERIC']) providerKey:'MEERKAT_UTILITIES'|'GENERIC'; }

@RequiresLiveFeature('billPayments')
@Roles('CONSUMER')
@Controller('bill-payments')
export class CustomerBillerController {
  constructor(private service:BillerService){}
  @Get('billers') billers(){return this.service.registry();}
  @Get('accounts') accounts(@CurrentUser() u:AuthUser){return this.service.accounts(u.id);}
  @Post('accounts') link(@CurrentUser() u:AuthUser,@Body() d:LinkAccountDto){return this.service.addAccount(u,d);}
  @Post('accounts/:id/refresh') refresh(@CurrentUser() u:AuthUser,@Param('id') id:string){return this.service.refresh(u,id);}
  @Put('accounts/:id/auto-pay') autoPay(@CurrentUser() u:AuthUser,@Param('id') id:string,@Body() d:AutoPayDto){return this.service.autoPayRule(u,id,d);}
  @Post('bills/:id/pay-wallet') pay(@CurrentUser() u:AuthUser,@Param('id') id:string,@Body() d:PayDto){return this.service.payFromWallet(u,id,d.idempotencyKey);}
}

@Roles('ADMIN','SUPER_ADMIN')
@Controller('admin/billers')
export class BillerAdminController {
  constructor(private service:BillerService){}
  @Get() list(){return this.service.adminList();}
  @Post() register(@CurrentUser() u:AuthUser,@Body() d:RegisterBillerDto){return this.service.register(u,d);}
  @Post('activate-uat') activateUat(@CurrentUser() u:AuthUser){return this.service.activateUat(u);}
}
