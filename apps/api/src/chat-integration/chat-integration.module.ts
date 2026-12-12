import { Module } from '@nestjs/common';
import { ChatIntegrationAdminController, ChatPartnerWebhookController } from './chat-integration.controller';
import { ChatIntegrationService } from './chat-integration.service';

@Module({ controllers: [ChatPartnerWebhookController, ChatIntegrationAdminController], providers: [ChatIntegrationService] })
export class ChatIntegrationModule {}
