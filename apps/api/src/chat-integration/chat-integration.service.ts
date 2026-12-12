import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual, randomUUID } from 'crypto';
import { sql } from 'drizzle-orm';
import { InjectDb } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import type { AuthUser } from '../common/auth';
import type { Db } from '../db/client';

export const CHAT_PROVIDERS = ['moya', 'whatsapp', 'rapidpro', 'infobip', 'turn', 'voiceflow', 'botpress', 'azure', 'lex'] as const;
export type ChatProvider = typeof CHAT_PROVIDERS[number];
const validProvider = (provider: string): provider is ChatProvider => (CHAT_PROVIDERS as readonly string[]).includes(provider);
const safeText = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';

@Injectable()
export class ChatIntegrationService {
  constructor(@InjectDb() private db: Db, private audit: AuditService) {}

  authorize(provider: string, authorization?: string, token?: string) {
    if (!validProvider(provider)) throw new NotFoundException();
    const expectedValue = process.env[`XTRA_CHAT_${provider.toUpperCase()}_WEBHOOK_TOKEN`];
    if (!expectedValue) throw new NotFoundException('Chat integration is not configured.');
    const expected = Buffer.from(expectedValue);
    const supplied = Buffer.from(token || authorization?.replace(/^Bearer\s+/i, '') || '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new UnauthorizedException('Invalid integration credential.');
  }

  async receive(provider: string, payload: unknown) {
    if (!validProvider(provider)) throw new NotFoundException();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new BadRequestException('Expected a normalized message event.');
    const event = payload as Record<string, unknown>;
    const message = event.message && typeof event.message === 'object' ? event.message as Record<string, unknown> : {};
    const sender = safeText(event.from ?? event.sender ?? event.contact ?? message.from, 80).replace(/[^\w+@.:-]/g, '');
    const messageText = typeof message.text === 'string' ? message.text : message.text && typeof message.text === 'object' ? (message.text as Record<string, unknown>).body : undefined;
    const body = safeText(event.text ?? messageText ?? event.body, 4000);
    const type = safeText(event.type ?? message.type, 30).toUpperCase() || 'TEXT';
    const eventId = safeText(event.eventId ?? event.id ?? event.messageId, 160) || null;
    if (!sender || !body) throw new BadRequestException('Message sender and text are required.');
    return this.storeMessage(provider, sender, body, type, eventId, 'LIVE', 'INBOUND');
  }

  async recordOutbound(provider: string, payload: unknown) {
    if (!validProvider(provider)) throw new NotFoundException();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new BadRequestException('Expected an outbound message event.');
    const event = payload as Record<string, unknown>;
    const to = safeText(event.to ?? event.recipient ?? event.contact, 80).replace(/[^\w+@.:-]/g, '');
    const body = safeText(event.text ?? event.body, 4000);
    const eventId = safeText(event.eventId ?? event.id ?? event.messageId, 160) || null;
    if (!to || !body) throw new BadRequestException('Recipient and message text are required.');
    const result = await this.storeMessage(provider, to, body, safeText(event.type, 30).toUpperCase() || 'TEXT', eventId, 'LIVE', 'OUTBOUND');
    await this.db.execute(sql`INSERT INTO chat_channel_status(provider,status,last_outbound_at,updated_at) VALUES(${provider},'UNKNOWN',now(),now())
      ON CONFLICT(provider) DO UPDATE SET last_outbound_at=now(),updated_at=now()`);
    return result;
  }

  async receiveStatus(provider: string, payload: unknown) {
    if (!validProvider(provider)) throw new NotFoundException();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new BadRequestException('Expected a status event.');
    const event = payload as Record<string, unknown>;
    const status = safeText(event.status, 24).toUpperCase();
    if (!['ONLINE', 'DEGRADED', 'OFFLINE'].includes(status)) throw new BadRequestException('Status must be ONLINE, DEGRADED, or OFFLINE.');
    const detail = safeText(event.detail ?? event.message, 300) || null;
    await this.db.execute(sql`INSERT INTO chat_channel_status(provider,status,status_detail,last_status_at,updated_at)
      VALUES(${provider},${status},${detail},now(),now())
      ON CONFLICT(provider) DO UPDATE SET status=EXCLUDED.status,status_detail=EXCLUDED.status_detail,last_status_at=now(),updated_at=now()`);
    return { received: true, provider, status };
  }

  async recordTest(actor: AuthUser, provider: string, content: string) {
    if (!validProvider(provider)) throw new BadRequestException('Unsupported chat provider.');
    const message = safeText(content, 500);
    if (!message) throw new BadRequestException('Enter a short test message.');
    const result = await this.storeMessage(provider, `backoffice-test:${actor.id}`, message, 'TEXT', `test-${randomUUID()}`, 'TEST', 'INBOUND');
    await this.audit.log(actor, 'chat_integration.test_message', 'chat_conversation', result.conversationId, { provider, source: 'TEST' });
    return { ...result, source: 'TEST', note: 'Saved as a test conversation only; no message was sent to the partner.' };
  }

  private async storeMessage(provider: ChatProvider, contact: string, content: string, type: string, eventId: string | null, source: 'LIVE' | 'TEST', direction: 'INBOUND' | 'OUTBOUND') {
    const conversationId = randomUUID();
    const messageId = randomUUID();
    const result = await this.db.execute(sql`
      WITH conversation AS (
        INSERT INTO chat_conversations(id,provider,external_contact,source,last_message_at,updated_at)
        VALUES(${conversationId},${provider},${contact},${source},now(),now())
        ON CONFLICT(provider,external_contact,source) DO UPDATE SET last_message_at=now(),updated_at=now()
        RETURNING id
      ), message AS (
        INSERT INTO chat_messages(id,conversation_id,provider,provider_event_id,direction,message_type,content,source,occurred_at)
        SELECT ${messageId},conversation.id,${provider},${eventId},${direction},${type},${content},${source},now() FROM conversation
        ON CONFLICT(provider,provider_event_id) DO NOTHING
        RETURNING id,conversation_id
      ) SELECT conversation.id AS "conversationId", message.id AS "messageId" FROM conversation LEFT JOIN message ON true`);
    const row = result.rows[0] as { conversationId: string; messageId: string | null } | undefined;
    if (!row) throw new NotFoundException('Conversation could not be recorded.');
    if (source === 'LIVE' && direction === 'INBOUND') await this.db.execute(sql`INSERT INTO chat_channel_status(provider,status,last_inbound_at,inbound_count,updated_at)
      VALUES(${provider},'UNKNOWN',now(),1,now()) ON CONFLICT(provider) DO UPDATE SET last_inbound_at=now(),inbound_count=chat_channel_status.inbound_count+1,updated_at=now()`);
    return { received: true, conversationId: row.conversationId, duplicate: row.messageId === null };
  }

  async overview() {
    const result = await this.db.execute(sql`
      SELECT p.provider,COALESCE(s.status,'UNKNOWN') AS status,s.status_detail AS "statusDetail",
        s.last_status_at AS "lastStatusAt",s.last_inbound_at AS "lastInboundAt",s.last_outbound_at AS "lastOutboundAt",
        COALESCE(s.inbound_count,0)::int AS "inboundCount",COALESCE(s.failure_count,0)::int AS "failureCount",
        (SELECT count(*)::int FROM chat_conversations c WHERE c.provider=p.provider AND c.source='LIVE') AS "liveConversations",
        (SELECT count(*)::int FROM chat_messages m WHERE m.provider=p.provider AND m.source='LIVE' AND m.occurred_at>now()-interval '24 hours') AS "messages24h"
      FROM unnest(ARRAY[${sql.join(CHAT_PROVIDERS.map(provider => sql`${provider}`), sql`, `)}]::text[]) AS p(provider)
      LEFT JOIN chat_channel_status s ON s.provider=p.provider ORDER BY p.provider`);
    return result.rows.map((row: any) => ({ ...row, configured: Boolean(process.env[`XTRA_CHAT_${String(row.provider).toUpperCase()}_WEBHOOK_TOKEN`]) }));
  }

  async conversations(search = '', source: 'LIVE' | 'TEST' | 'ALL' = 'ALL', limit = 50) {
    const safeLimit = Math.min(100, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 50));
    const result = await this.db.execute(sql`
      SELECT c.id,c.provider,c.external_contact AS "externalContact",c.source,c.state,c.last_message_at AS "lastMessageAt",
        count(m.id)::int AS "messageCount",(array_agg(m.content ORDER BY m.occurred_at DESC) FILTER (WHERE m.id IS NOT NULL))[1] AS "lastMessage"
      FROM chat_conversations c LEFT JOIN chat_messages m ON m.conversation_id=c.id
      WHERE (${source}='ALL' OR c.source=${source}) AND (${search}='' OR c.external_contact ILIKE ${'%' + search + '%'} OR c.provider ILIKE ${'%' + search + '%'})
      GROUP BY c.id ORDER BY c.last_message_at DESC LIMIT ${safeLimit}`);
    return result.rows;
  }

  async messages(conversationId: string) {
    const result = await this.db.execute(sql`SELECT id,provider_event_id AS "providerEventId",direction,message_type AS "type",content,source,delivery_status AS "deliveryStatus",occurred_at AS "occurredAt" FROM chat_messages WHERE conversation_id=${conversationId} ORDER BY occurred_at ASC LIMIT 500`);
    return result.rows;
  }
}
