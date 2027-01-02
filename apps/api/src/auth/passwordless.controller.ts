import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public, type AuthUser } from '../common/auth';
import { CompleteProfileDto, GoogleStartDto, OtpFinishDto, OtpStartDto, SocialAccountSignupDto, SocialAccountStartDto, SocialFinishDto, SocialStartDto } from './passwordless.dto';
import { PasswordlessService } from './passwordless.service';
@Controller('auth/passwordless')
export class PasswordlessController {
  constructor(private service: PasswordlessService) {}
  @Public() @Get('configuration') configuration() { return this.service.configuration(); }
  @Public() @Post('google/start') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60000 } })
  google(@Body() dto: GoogleStartDto) { return this.service.googleStart(dto); }
  @Public() @Post('social-account/start') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60000 } })
  socialAccount(@Body() dto: SocialAccountStartDto) { return this.service.socialAccountStart(dto); }
  @Public() @Post('social/start') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60000 } }) start(@Body() dto: SocialStartDto) { return this.service.socialStart(dto); }
  @Public() @Post('social/finish') @HttpCode(200) @Throttle({ default: { limit: 10, ttl: 60000 } }) finish(@Body() dto: SocialFinishDto) { return this.service.socialFinish(dto); }
  @Public() @Post('google/complete-signup') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 300000 } }) completeGoogleSignup(@Body() body: unknown) { return this.service.completeGoogleSignup(body); }
  @Public() @Post('social-account/complete-signup') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 300000 } }) completeSocialSignup(@Body() dto: SocialAccountSignupDto) { return this.service.completeSocialSignup(dto); }
  @Public() @Post('whatsapp/send') @HttpCode(200) @Throttle({ default: { limit: 3, ttl: 300000 } }) send(@Body() dto: OtpStartDto) { return this.service.sendOtp(dto); }
  @Public() @Post('whatsapp/verify') @HttpCode(200) @Throttle({ default: { limit: 10, ttl: 300000 } }) verify(@Body() dto: OtpFinishDto) { return this.service.verifyOtp(dto); }
  @Get('identity') identity(@CurrentUser() u: AuthUser) { return this.service.identity(u); }
  @Post('profile-prefill') @HttpCode(200) prefill(@CurrentUser() u: AuthUser) { return this.service.prefill(u); }
  @Put('profile') profile(@CurrentUser() u: AuthUser, @Body() dto: CompleteProfileDto) { return this.service.completeProfile(u, dto); }
  @Post('profile/sensitive-update/start') @Throttle({ default: { limit: 3, ttl: 300000 } })
  startSensitiveUpdate(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.service.startSensitiveProfileUpdate(u, body); }
  @Post('profile/sensitive-update/confirm') @Throttle({ default: { limit: 10, ttl: 300000 } })
  confirmSensitiveUpdate(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.service.finishSensitiveProfileUpdate(u, body); }
}
