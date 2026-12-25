import { Module } from '@nestjs/common';
import { ChatIntegrationAdminController, ChatPartnerWebhookController, MoyaAccountLinkController, MoyaOutreachJobController } from './chat-integration.controller';
import { ChatIntegrationService } from './chat-integration.service';
import { PersonalLoanModule } from '../personal-loans/personal.module';
import { BillerModule } from '../billers/biller.module';

@Module({ imports: [PersonalLoanModule, BillerModule], controllers: [ChatPartnerWebhookController, ChatIntegrationAdminController, MoyaAccountLinkController, MoyaOutreachJobController], providers: [ChatIntegrationService] })
export class ChatIntegrationModule {}
