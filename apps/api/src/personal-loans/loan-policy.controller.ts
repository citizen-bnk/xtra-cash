import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { IsNumber, Max, Min } from 'class-validator';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { LoanPolicyService, type LoanPolicy } from './loan-policy.service';
import { AuditService } from '../common/audit.service';

class LocationDto {
  @IsNumber() @Min(-90) @Max(90) latitude: number;
  @IsNumber() @Min(-180) @Max(180) longitude: number;
}
class PolicyDto implements LoanPolicy {
  @IsNumber() commitmentBps: number;
  @IsNumber() minimumBps: number;
  @IsNumber() stepBps: number;
  @IsNumber() bufferBps: number;
}
@Controller('personal-loans/amount-limits')
export class LoanLimitsController {
  constructor(private policy: LoanPolicyService) {}
  @Get() limits(@CurrentUser() user: AuthUser) { return this.policy.limits(user.id); }
  @Post('location') located(@CurrentUser() user: AuthUser, @Body() dto: LocationDto) {
    return this.policy.limits(user.id, dto.latitude, dto.longitude);
  }
}
@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/loan-policy')
export class LoanPolicyAdminController {
  constructor(private policy: LoanPolicyService, private audit: AuditService) {}
  @Get() get() { return this.policy.get(); }
  @Put() async update(@CurrentUser() user: AuthUser, @Body() dto: PolicyDto) {
    const saved = await this.policy.update(dto);
    await this.audit.log(user, 'loan_policy.updated', 'settings', 'loan.policy', saved);
    return saved;
  }
}
