import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { IsIn, IsString, Matches, MaxLength } from 'class-validator';
import { CurrentUser, Roles, type AuthUser } from './auth';
import { UsageReportService } from './usage-report.service';

class ScreenViewDto {
  @IsIn(['CUSTOMER', 'LENDER', 'AFFILIATE', 'ADMIN', 'SUPER_ADMIN']) area: string;
  @IsString() @MaxLength(60) @Matches(/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)?$/) screen: string;
}

@Controller('analytics')
export class AnalyticsController {
  constructor(private usage: UsageReportService) {}

  @Post('screen') screenView(@CurrentUser() actor: AuthUser, @Body() dto: ScreenViewDto) {
    return this.usage.recordScreen(actor, dto.area, dto.screen);
  }

  @Roles('ADMIN', 'SUPER_ADMIN')
  @Get('platform') platform(@Query('days') days?: string) {
    return this.usage.platform([7, 30, 90].includes(Number(days)) ? Number(days) : 30);
  }

  @Roles('LENDER')
  @Get('lender') lender(@CurrentUser() actor: AuthUser, @Query('days') days?: string) {
    return this.usage.lender([7, 30, 90].includes(Number(days)) ? Number(days) : 30, actor.id);
  }
}

