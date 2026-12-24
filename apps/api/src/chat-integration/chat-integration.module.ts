import { Module } from '@nestjs/common';
import { ChatIntegrationAdminController, ChatPartnerWebhookController, MoyaAccountLinkController, MoyaOutreachJobController } from './chat-integration.controller';
import { ChatIntegrationService } from './chat-integration.service';

@Module({ controllers: [ChatPartnerWebhookController, ChatIntegrationAdminController, MoyaAccountLinkController, MoyaOutreachJobController], providers: [ChatIntegrationService] })
export class ChatIntegrationModule {}
