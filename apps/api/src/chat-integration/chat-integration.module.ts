import { Module } from '@nestjs/common';
import { ChatIntegrationAdminController, ChatPartnerWebhookController, MoyaAccountLinkController } from './chat-integration.controller';
import { ChatIntegrationService } from './chat-integration.service';

@Module({ controllers: [ChatPartnerWebhookController, ChatIntegrationAdminController, MoyaAccountLinkController], providers: [ChatIntegrationService] })
export class ChatIntegrationModule {}
