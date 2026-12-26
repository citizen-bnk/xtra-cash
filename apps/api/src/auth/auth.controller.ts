import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/auth';
import { AuthService } from './auth.service';
import { DemoService } from './demo.service';
import { DemoLoginDto, LoginDto, QuickRegisterDto, RefreshDto, RegisterDto } from './auth.dto';

class SupportExchangeDto { @IsString() @MinLength(32) @MaxLength(100) code: string; }
class PasswordResetStartDto { @IsString() @MinLength(3) @MaxLength(254) email: string; }
class PasswordResetFinishDto { @IsString() @MinLength(36) @MaxLength(36) challengeId: string; @IsString() @MinLength(6) @MaxLength(6) code: string; @IsString() @MinLength(12) @MaxLength(72) password: string; }

@Public()
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private demo: DemoService) {}

  @Throttle({ default: { limit: 3, ttl: 300000 } }) @HttpCode(200) @Post('password-reset/start')
  startPasswordReset(@Body() dto: PasswordResetStartDto) { return this.auth.startPasswordReset(dto.email); }

  @Throttle({ default: { limit: 10, ttl: 300000 } }) @HttpCode(200) @Post('password-reset/finish')
  finishPasswordReset(@Body() dto: PasswordResetFinishDto) { return this.auth.finishPasswordReset(dto.challengeId, dto.code, dto.password); }

  /** Hosted sample accounts require ENABLE_DEMO_LOGIN=true; staff require normal sign-in. */
  @Get('demo')
  demoPersonas() {
    return this.demo.personas();
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('quick-register')
  quickRegister(@Body() dto: QuickRegisterDto) { return this.auth.quickRegister(dto); }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('demo/login')
  demoLogin(@Body() dto: DemoLoginDto) {
    return this.demo.login(dto.persona);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.identifier, dto.password);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(200)
  @Post('support/lender/exchange')
  exchangeSupport(@Body() dto: SupportExchangeDto) { return this.auth.exchangeLenderSupportCode(dto.code); }

  @HttpCode(200)
  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @HttpCode(200)
  @Post('logout')
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken);
  }
}
