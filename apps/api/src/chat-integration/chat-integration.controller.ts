import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { ChatIntegrationService } from './chat-integration.service';

@Controller('webhooks/v1/:provider')
export class ChatPartnerWebhookController {
  constructor(private chat: ChatIntegrationService) {}

  @Public() @Post('inbound') @HttpCode(202)
  inbound(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Body() payload: unknown) {
    this.chat.authorize(provider, authorization, token);
    return this.chat.receive(provider, payload);
  }

  @Public() @Post('outbound') @HttpCode(202)
  outbound(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Body() payload: unknown) {
    this.chat.authorize(provider, authorization, token);
    return this.chat.recordOutbound(provider, payload);
  }

  @Public() @Post('status') @HttpCode(202)
  status(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Body() payload: unknown) {
    this.chat.authorize(provider, authorization, token);
    return this.chat.receiveStatus(provider, payload);
  }
}

@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/chat-integrations')
export class ChatIntegrationAdminController {
  constructor(private chat: ChatIntegrationService) {}

  @Get('overview') overview() { return this.chat.overview(); }
  @Get('conversations') conversations(@Query('q') q = '', @Query('source') source: 'LIVE' | 'TEST' | 'ALL' = 'ALL', @Query('limit') limit = '50') {
    const validSource = ['LIVE', 'TEST', 'ALL'].includes(source) ? source : 'ALL';
    return this.chat.conversations(q.slice(0, 100), validSource, Number(limit));
  }
  @Get('conversations/:id/messages') messages(@Param('id') id: string) { return this.chat.messages(id); }
  @Post('test') @HttpCode(201)
  test(@CurrentUser() actor: AuthUser, @Body() body: { provider?: string; message?: string }) {
    return this.chat.recordTest(actor, body?.provider ?? '', body?.message ?? '');
  }
}
