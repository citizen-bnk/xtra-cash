import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, Post, Query, Req, UnauthorizedException, type RawBodyRequest } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { ChatIntegrationService } from './chat-integration.service';

@Controller('webhooks/v1/:provider')
export class ChatPartnerWebhookController {
  constructor(private chat: ChatIntegrationService) {}

  @Public() @Post('inbound') @HttpCode(200)
  inbound(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Headers('moya-signature') signature: string | undefined,
    @Req() request: RawBodyRequest<Request>, @Body() payload: unknown) {
    if (provider === 'moya') this.chat.authorizeMoya(signature, request.rawBody, authorization, token);
    else this.chat.authorize(provider, authorization, token);
    return this.chat.receive(provider, payload);
  }

  @Public() @Post('outbound') @HttpCode(202)
  outbound(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Body() payload: unknown) {
    this.chat.authorize(provider, authorization, token);
    return this.chat.recordOutbound(provider, payload);
  }

  @Public() @Post('status') @HttpCode(200)
  status(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Headers('moya-signature') signature: string | undefined,
    @Req() request: RawBodyRequest<Request>, @Body() payload: unknown) {
    if (provider === 'moya') this.chat.authorizeMoya(signature, request.rawBody, authorization, token);
    else this.chat.authorize(provider, authorization, token);
    return this.chat.receiveStatus(provider, payload);
  }

  @Public() @Post('message-status') @HttpCode(200)
  messageStatus(@Param('provider') provider: string, @Headers('authorization') authorization: string | undefined,
    @Headers('x-chat-token') token: string | undefined, @Headers('moya-signature') signature: string | undefined,
    @Req() request: RawBodyRequest<Request>, @Body() payload: unknown) {
    if (provider === 'moya') this.chat.authorizeMoya(signature, request.rawBody, authorization, token);
    else this.chat.authorize(provider, authorization, token);
    return this.chat.receiveStatus(provider, payload);
  }
}

@Roles('CONSUMER', 'AFFILIATE', 'LENDER', 'ADMIN', 'SUPER_ADMIN')
@Controller('me/chat-links/moya')
export class MoyaAccountLinkController {
  constructor(private chat: ChatIntegrationService) {}

  @Get() links(@CurrentUser() actor: AuthUser) { return this.chat.moyaLinks(actor); }
  @Post('code') @HttpCode(200) @Throttle({ default: { limit: 3, ttl: 600000 } })
  code(@CurrentUser() actor: AuthUser) { return this.chat.createMoyaLinkCode(actor); }
  @Post('outreach') @HttpCode(200)
  outreach(@CurrentUser() actor: AuthUser, @Body() body: { enabled?: boolean }) {
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('Choose whether to allow Moya promotions.');
    return this.chat.setMoyaOutreach(actor, body.enabled);
  }
  @Delete() revoke(@CurrentUser() actor: AuthUser) { return this.chat.revokeMoyaLinks(actor); }
}

@Public()
@Controller('jobs')
export class MoyaOutreachJobController {
  constructor(private chat: ChatIntegrationService) {}

  @Get('moya-outreach')
  run(@Headers('authorization') authorization?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const supplied = Buffer.from(authorization || '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new UnauthorizedException();
    return this.chat.processMoyaOutreach();
  }

  @Get('moya-health')
  health(@Headers('authorization') authorization?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const supplied = Buffer.from(authorization || '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new UnauthorizedException();
    return this.chat.checkMoyaHealth();
  }

  @Get('moya-replies')
  replies(@Headers('authorization') authorization?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const supplied = Buffer.from(authorization || '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new UnauthorizedException();
    return this.chat.processMoyaReplyOutbox();
  }

  @Get('moya-followups')
  followups(@Headers('authorization') authorization?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const supplied = Buffer.from(authorization || '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new UnauthorizedException();
    return this.chat.processMoyaFollowups();
  }

  @Get('moya-application-updates')
  applicationUpdates(@Headers('authorization') authorization?: string) {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const supplied = Buffer.from(authorization || '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new UnauthorizedException();
    return this.chat.processMoyaApplicationUpdates();
  }
}

@Roles('ADMIN', 'SUPER_ADMIN')
@Controller('admin/chat-integrations')
export class ChatIntegrationAdminController {
  constructor(private chat: ChatIntegrationService) {}

  @Get('overview') overview() { return this.chat.overview(); }
  @Get('records/:kind') records(@Param('kind') kind: string, @Query('provider') provider = 'moya', @Query('page') page = '0') {
    if (!['messages', 'senders', 'failures'].includes(kind) || !/^\d{1,4}$/.test(page)) throw new BadRequestException('Choose a valid record type and page.');
    return this.chat.records(kind as 'messages' | 'senders' | 'failures', provider, Number(page));
  }
  @Get('conversations') conversations(@Query('q') q = '', @Query('source') source: 'LIVE' | 'TEST' | 'ALL' = 'ALL', @Query('limit') limit = '50') {
    const validSource = ['LIVE', 'TEST', 'ALL'].includes(source) ? source : 'ALL';
    return this.chat.conversations(q.slice(0, 100), validSource, Number(limit));
  }
  @Get('moya-loan-drafts') moyaLoanDrafts(@Query('limit') limit = '100') { return this.chat.moyaLoanDrafts(Number(limit)); }
  @Get('conversations/:id/messages') messages(@Param('id') id: string, @Query('hours') hours?: string) {
    const parsed = hours === undefined ? null : Number(hours);
    return this.chat.messages(id, parsed === 24 ? 24 : null);
  }
  @Post('test') @HttpCode(201)
  test(@CurrentUser() actor: AuthUser, @Body() body: { provider?: string; message?: string }) {
    return this.chat.recordTest(actor, body?.provider ?? '', body?.message ?? '');
  }

  @Post('moya-live-test') @HttpCode(201)
  moyaLiveTest(@CurrentUser() actor: AuthUser, @Body() body: { to?: string; message?: string }) {
    return this.chat.sendMoyaTest(actor, body?.to ?? '', body?.message ?? '');
  }

  @Post('conversations/:id/reply') @HttpCode(200)
  reply(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() body: { message?: string }) {
    return this.chat.replyAsHuman(actor, id, body?.message ?? '');
  }

  @Post('conversations/:id/takeover') @HttpCode(200)
  takeover(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.chat.setMoyaConversationMode(actor, id, 'HUMAN_ACTIVE');
  }

  @Post('conversations/:id/resume-ai') @HttpCode(200)
  resumeAi(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.chat.setMoyaConversationMode(actor, id, 'OPEN');
  }
  @Post('conversations/:id/insights') @HttpCode(200) @Throttle({ default: { limit: 12, ttl: 60000 } })
  insights(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.chat.moyaAgentInsights(actor, id);
  }
}
