import { collectionInvoice } from './collection-invoice';
import { BadRequestException, Body, CallHandler, Controller, Delete, ExecutionContext, Get, Headers, Inject, Injectable, Module, NestInterceptor, Post, UnauthorizedException } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { createHash, timingSafeEqual } from 'crypto';
import { Pool } from 'pg';
import { mergeMap } from 'rxjs/operators';
import { z } from 'zod';
import * as webpush from 'web-push';
import { PG_POOL } from '../common/db.module';
import { companyAddress, companySender } from '../common/company-email-directory';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { decryptIdentity, encryptIdentity } from '../auth/identity-crypto';
import { parse } from '../payday/payday.dto';

import { lenderInviteId, lenderInviteToken, lenderPortalPath } from '../lender/onboarding-token';

import { notificationEmail } from './notification-email';
import { formatWalletDepositDetails, WALLET_DEPOSIT_SETTINGS_KEY } from '../common/wallet-deposit-settings';

export const inboxPath = /^\/app\/partner-inbox\?(?:case=[\w-]{1,80}(?:&message=[a-f0-9-]{36})?|application=[\w-]{1,80}&lender=[\w-]{1,80}&message=[a-f0-9-]{36})$/i;
export function notificationUrl(path: string): string {
  if(inboxPath.test(path)) return new URL(path,process.env.CUSTOMER_APP_URL || 'https://xtra-cash.com').toString();
  if (/^\/lender\/inbox\?case=[0-9a-f-]{36}&message=[0-9a-f-]{36}$/i.test(path))
    return new URL(path,process.env.LENDER_APP_URL || process.env.CUSTOMER_APP_URL || 'https://xtra-cash.com').toString();
  if (/^\/(?:lender\/accreditation|lenders\/[0-9a-f-]{36})#agency-agreement$/i.test(path)) {
    const [base]=path.split('#');
    const url=new URL(notificationUrl(base!));url.hash='agency-agreement';return url.toString();
  }
  if (path === '/lender/accreditation') return new URL(path, process.env.CUSTOMER_APP_URL || 'https://xtra-cash.com').toString();
  if (/^\/lenders\/[0-9a-f-]{36}$/i.test(path)) return new URL(path, process.env.ADMIN_APP_URL || 'https://admin.xtra-cash.com').toString();
  const inviteId = path.startsWith('/lender-invite/') ? path.slice('/lender-invite/'.length) : '';
  if (lenderInviteId.test(inviteId)) {
    const url = new URL('/lender-invite', process.env.CUSTOMER_APP_URL || 'https://xtra-cash.com');
    url.hash = 'invite=' + lenderInviteToken(inviteId);
    return url.toString();
  }
  if (path !== lenderPortalPath && !/^\/lender\/loans(?:\?loan=[0-9a-f-]{36})?$/i.test(path) && !/^\/(?:app\/(?:applications\/[A-Za-z0-9-]+|loans\/[A-Za-z0-9-]+|pay|wallet|data-vault|partner-verification)|lender\/applications\/[A-Za-z0-9-]+|applications\/[A-Za-z0-9-]+|money)$/.test(path))
    throw new BadRequestException('Notification destination unavailable.');
  if (/^\/lender\/loans(?:\?loan=[0-9a-f-]{36})?$/i.test(path)) return new URL(path, process.env.LENDER_APP_URL || process.env.CUSTOMER_APP_URL || 'https://xtra-cash.com').toString();
  const admin = path === '/money' || path.startsWith('/applications/');
  const origin = admin ? process.env.ADMIN_APP_URL || 'https://admin.xtra-cash.com'
    : process.env.CUSTOMER_APP_URL || 'https://xtra-cash.com';
  return new URL(path, origin).toString();
}
@Injectable()
export class ActivityNotifications {
  constructor(@Inject(PG_POOL) private pool: Pool) {}
  configuration() {
    return { email: !!(process.env.RESEND_API_KEY && process.env.NOTIFICATION_FROM_EMAIL),
      push: !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null };
  }
  async inbox(userId: string) {
    const { rows } = await this.pool.query('SELECT * FROM activity_notifications WHERE user_id=$1 AND path NOT LIKE $2 ORDER BY created_at DESC', [userId, '/lender-invite/%']);
    return rows.map(n => ({ key: 'activity:' + n.id, applicationId: n.application_id ?? 'wallet',
      title: n.title, description: n.body, cta: n.cta, owner: n.owner, read: !!n.read_at,
      kind: 'ACTIVITY', path: n.path, url: notificationUrl(n.path), createdAt: new Date(n.created_at).toISOString() }));
  }
  async read(userId: string, key: string) {
    const result = await this.pool.query('UPDATE activity_notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id', [key.replace(/^activity:/, ''), userId]);
    return { ok: !!result.rows.length };
  }
  async markAllRead(userId: string) {
    await this.pool.query('UPDATE activity_notifications SET read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND read_at IS NULL AND path NOT LIKE $2', [userId, '/lender-invite/%']);
    return { ok: true };
  }
  async device(userId: string, body: unknown) {
    if (!this.configuration().push) throw new BadRequestException('Device notifications await activation.');
    const input = parse(z.object({ endpoint: z.string().url().max(2000),
      keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}$/), auth: z.string().regex(/^[\w-]{20,30}$/) }).strict(),
    }).strict(), body);
    const url = new URL(input.endpoint), host = url.hostname;
    if (url.protocol !== 'https:' || url.port || url.username || url.password
      || !(host === 'fcm.googleapis.com' || host === 'web.push.apple.com' || host === 'updates.push.services.mozilla.com'
        || host.endsWith('.push.services.mozilla.com') || host.endsWith('.notify.windows.com')))
      throw new BadRequestException('Unsupported push subscription.');
    const hash = createHash('sha256').update(input.endpoint).digest('hex');
    await this.pool.query('INSERT INTO notification_devices(user_id,endpoint_hash,payload_encrypted) VALUES($1,$2,$3) ON CONFLICT(endpoint_hash) DO UPDATE SET user_id=excluded.user_id,payload_encrypted=excluded.payload_encrypted,active=true',
      [userId,hash,encryptIdentity(JSON.stringify(input))]);
    return { ok: true };
  }
  async remove(userId: string, body: unknown) {
    const input = parse(z.object({ endpoint: z.string().url().max(2000) }).strict(), body);
    await this.pool.query('UPDATE notification_devices SET active=false WHERE user_id=$1 AND endpoint_hash=$2',
      [userId, createHash('sha256').update(input.endpoint).digest('hex')]);
    return { ok: true };
  }
  async delivery() {
    const result = await this.pool.query('SELECT channel,status,error_code,count(*)::int AS count FROM notification_deliveries GROUP BY channel,status,error_code');
    return { configuration: this.configuration(), counts: result.rows };
  }
  async queueInboxReminders() {
    await this.pool.query(`
      WITH clock AS (SELECT now() AT TIME ZONE 'Africa/Johannesburg' AS local_time),
      due AS (
        SELECT DISTINCT ON (p.user_id) p.*,to_char(local_time,'YYYY-MM-DD-HH24') AS slot
        FROM pending_inbox_mail p CROSS JOIN clock
        WHERE extract(hour FROM local_time) IN (9,17) AND p.created_at<=now()-interval '1 hour'
        ORDER BY p.user_id,p.created_at DESC,p.path
      )
      INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
      SELECT user_id,'mail-reminder:'||slot,'Unread XTRA-CASH message',
        'You have an unread message waiting in your inbox.',path,'Read message',owner FROM due
      ON CONFLICT(user_id,event_key) DO NOTHING
    `);
  }
  async pendingMail(a:AuthUser) {
    if(a.supportSessionId)return null;
    const {rows}=await this.pool.query(`
      SELECT n.id,n.path FROM activity_notifications n JOIN pending_inbox_mail p
       ON p.user_id=n.user_id AND p.path=n.path
      WHERE n.user_id=$1 AND n.event_key LIKE 'mail-reminder:%'
       AND n.created_at>now()-interval '8 hours'
      ORDER BY n.created_at DESC LIMIT 1`,[a.id]);
    const n=rows[0];
    return n && inboxPath.test(n.path)?n:{};
  }
  async process(limit = 8) {
    const config = this.configuration();
    await this.pool.query('SELECT reconcile_agency_workflow()');
    await this.queueWalletDepositReminders();
    await this.queueVaultEvidenceReminders();
    if (!config.email && !config.push) return { processed: 0 };
    const leased = await this.pool.query(
      "UPDATE notification_deliveries SET status='SENDING',lease_until=now()+interval '2 minutes',attempts=attempts+1 WHERE id IN (SELECT id FROM notification_deliveries WHERE (status IN ('QUEUED','FAILED','UNAVAILABLE') OR (status='SENDING' AND lease_until<now())) AND next_attempt<=now() AND attempts<8 AND ((channel='EMAIL' AND $1 AND ($4::timestamptz IS NULL OR created_at >= $4::timestamptz)) OR (channel='PUSH' AND $2)) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT $3) RETURNING id",
      [config.email, config.push, limit, process.env.NOTIFICATION_EMAIL_NOT_BEFORE || null]);
    await Promise.all(leased.rows.map(async job => {
      const result = await this.pool.query('SELECT d.*,n.title,n.body,n.path,n.cta,n.event_key,n.user_id,u.email,s.payload_encrypted,s.active FROM notification_deliveries d JOIN activity_notifications n ON n.id=d.notification_id JOIN users u ON u.id=n.user_id LEFT JOIN notification_devices s ON s.id=d.device_id AND s.user_id=n.user_id WHERE d.id=$1 AND (u.status=$2 OR n.path LIKE $3)', [job.id,'ACTIVE','/lender-invite/%']);
      const row = result.rows[0];
      if (!row) {
        await this.pool.query("UPDATE notification_deliveries SET status='UNAVAILABLE',attempts=8,error_code='ACCOUNT_UNAVAILABLE',lease_until=NULL WHERE id=$1", [job.id]);
        return;
      }
      let status = 'ACCEPTED', code: string | null = null, reference: string | null = null;
      try {
        if (/^(mail-reminder|partner-inbox|loan-message):/.test(row.event_key) && row.path.startsWith('/app/partner-inbox')) {
          const open=await this.pool.query('SELECT 1 FROM pending_inbox_mail WHERE user_id=$1 AND path=$2 LIMIT 1',[row.user_id,row.path]);
          if(!open.rows.length || (row.event_key.startsWith('mail-reminder:') && Date.now()-new Date(row.created_at).getTime()>8*3600000)){
            await this.pool.query("UPDATE notification_deliveries SET status='UNAVAILABLE',attempts=8,error_code='MAIL_CLOSED',lease_until=NULL WHERE id=$1",[job.id]);
            return;
          }
        }
        if (row.path.startsWith('/lender-invite/')) {
          const invite = await this.pool.query("SELECT i.id FROM lender_onboarding_invites i JOIN lender_orgs l ON l.id=i.lender_id WHERE i.id::text=$1 AND l.owner_user_id=$2 AND i.expires_at>now() AND i.claimed_at IS NULL AND i.revoked_at IS NULL", [row.path.slice('/lender-invite/'.length),row.user_id]);
          if (!invite.rows.length) {
            await this.pool.query("UPDATE notification_deliveries SET status='UNAVAILABLE',attempts=8,error_code='INVITE_CLOSED',lease_until=NULL WHERE id=$1",[job.id]);
            return;
          }
        }
        const url = notificationUrl(row.path);
        if (row.channel === 'EMAIL') {
          if (!row.email) { status = 'UNAVAILABLE'; code = 'NO_EMAIL'; }
          else {
            let emailBody = row.body;
            let attachments: { filename: string; content: string }[] | undefined;
            let invoice: { amount: string; reference: string; bankDetails: string; pending?: { amount: string; reference: string }[] } | undefined;
            if (typeof row.event_key === 'string' && row.event_key.startsWith('collection-payment-request:')) {
              const attemptId = row.event_key.slice('collection-payment-request:'.length);
              const [attempt, config] = await Promise.all([
                this.pool.query('SELECT a.loan_id,a.overdue_cents,a.collected_cents FROM loan_collection_attempts a JOIN loans l ON l.id=a.loan_id WHERE a.id=$1 AND l.user_id=$2', [attemptId,row.user_id]),
                this.pool.query('SELECT value FROM platform_settings WHERE key=$1', [WALLET_DEPOSIT_SETTINGS_KEY]),
              ]);
              const a = attempt.rows[0];
              if (a) {
                const bank = formatWalletDepositDetails(config.rows[0]?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim() || null;
                if (bank) emailBody += '\n\nWallet funding banking details:\n' + bank + '\nUse the unique reference shown in your wallet.';
                attachments = [{ filename: 'XTRA-CASH-payment-request.pdf', content: await collectionInvoice(a.loan_id, Number(a.overdue_cents)-Number(a.collected_cents), bank) }];
              }
            } else if (typeof row.event_key === 'string' && row.event_key.startsWith('wallet-deposit-request:')) {
              const depositId = row.event_key.slice('wallet-deposit-request:'.length);
              const [deposit, config] = await Promise.all([
                this.pool.query('SELECT amount_cents,reference FROM wallet_deposits WHERE id=$1 AND user_id=$2', [depositId, row.user_id]),
                this.pool.query('SELECT value FROM platform_settings WHERE key=$1', [WALLET_DEPOSIT_SETTINGS_KEY]),
              ]);
              const details = formatWalletDepositDetails(config.rows[0]?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim() || null;
              if (deposit.rows[0] && details) invoice = {
                amount: new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(Number(deposit.rows[0].amount_cents) / 100),
                reference: deposit.rows[0].reference,
                bankDetails: `${details}\nPayment reference: ${deposit.rows[0].reference}`,
              };
            } else if (typeof row.event_key === 'string' && row.event_key.startsWith('wallet-deposit-reminder:')) {
              const [deposits, configResult] = await Promise.all([
                this.pool.query('SELECT amount_cents,reference FROM wallet_deposits WHERE user_id=$1 AND status=$2 ORDER BY created_at', [row.user_id, 'PENDING']),
                this.pool.query('SELECT value FROM platform_settings WHERE key=$1', [WALLET_DEPOSIT_SETTINGS_KEY]),
              ]);
              const details = formatWalletDepositDetails(configResult.rows[0]?.value) || process.env.WALLET_DEPOSIT_BANK_DETAILS?.trim() || null;
              if (deposits.rows.length && details) {
                const pending = deposits.rows.map(d => ({ amount: new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(Number(d.amount_cents) / 100), reference: d.reference }));
                const total = deposits.rows.reduce((sum, d) => sum + Number(d.amount_cents), 0);
                invoice = {
                  amount: new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(total / 100),
                  reference: 'Use the reference shown beside each deposit below',
                  bankDetails: details,
                  pending,
                };
              }
            }
            const senderKey = invoice ? 'finance' : 'support';
            const response = await fetch('https://api.resend.com/emails', { method: 'POST',
              headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json',
                'Idempotency-Key': 'xtra-notification/' + row.id },
              body: JSON.stringify({ from: companySender(senderKey), to: [row.email],
                reply_to: companyAddress(senderKey),
                ...notificationEmail({ title: row.title, body: emailBody, cta: row.cta, url, invoice }), attachments }),
              signal: AbortSignal.timeout(7000) });
            if (!response.ok) throw new Error('EMAIL_HTTP_' + response.status);
            const sent = await response.json() as { id?: string };
            if (!sent.id) throw new Error('EMAIL_RESPONSE');
            reference = sent.id;
          }
        } else if (!row.active || !row.payload_encrypted) {
          status = 'UNAVAILABLE'; code = 'DEVICE_INACTIVE';
        } else {
          await webpush.sendNotification(JSON.parse(decryptIdentity(row.payload_encrypted)),
            JSON.stringify({ type: 'ACCOUNT_ACTIVITY', notificationId: row.notification_id,
              ...(inboxPath.test(row.path)?{title:'XTRA-CASH inbox',body:'Open your unread message.'}:String(row.event_key).startsWith('agency-') ? {
                title: 'XTRA-CASH agreement update', body: 'Open the agreement to review its signing status.',
              } : { title: 'XTRA-CASH account update', body: 'Open XTRA-CASH to view your loan or wallet update.' }), url }),
            { TTL: 3600, timeout: 7000, urgency: 'normal', vapidDetails: {
              subject: process.env.VAPID_SUBJECT || 'mailto:support@xtra-cash.co.za',
              publicKey: process.env.VAPID_PUBLIC_KEY!, privateKey: process.env.VAPID_PRIVATE_KEY!,
            } });
        }
      } catch (cause) {
        status = 'FAILED';
        const httpStatus = (cause as { statusCode?: number }).statusCode;
        code = row.channel === 'EMAIL' && cause instanceof Error && /^EMAIL_/.test(cause.message)
          ? cause.message : 'PROVIDER_UNAVAILABLE';
        if (row.device_id && (httpStatus === 404 || httpStatus === 410)) {
          status = 'UNAVAILABLE'; code = 'DEVICE_EXPIRED';
          await this.pool.query('UPDATE notification_devices SET active=false WHERE id=$1',[row.device_id]);
        }
      }
      await this.pool.query("UPDATE notification_deliveries SET status=$1,error_code=$2,provider_reference=$3,lease_until=NULL,next_attempt=now()+($4 * interval '1 minute') WHERE id=$5",
        [status,code,reference,Math.min(60,2 ** row.attempts),row.id]);
    }));
    return { processed: leased.rows.length };
  }
  private async queueWalletDepositReminders() {
    await this.pool.query(`
      WITH pending AS (
        SELECT user_id, count(*)::int AS request_count,
          sum(amount_cents)::bigint AS total_cents, min(created_at) AS oldest
        FROM wallet_deposits WHERE status='PENDING' GROUP BY user_id
      ), due AS (
        SELECT p.*, (SELECT max(n.created_at) FROM activity_notifications n
          WHERE n.user_id=p.user_id AND n.event_key LIKE 'wallet-deposit-reminder:%') AS last_reminder
        FROM pending p
      )
      INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
      SELECT user_id,
        'wallet-deposit-reminder:' || to_char(now(),'IYYY-IW') || ':' || user_id,
        'Wallet deposit reminder',
        'You have ' || request_count || ' pending deposit request(s) totaling ' ||
          to_char(total_cents::numeric/100, 'FM999G999G990D00') || ' ZAR. Use the reference beside each request in your wallet.',
        '/app/wallet','View deposit invoices','Applicant'
      FROM due
      WHERE oldest <= now() - interval '3 days'
        AND (last_reminder IS NULL OR last_reminder <= now() - interval '7 days')
      ON CONFLICT(user_id,event_key) DO NOTHING
    `);
  }
  private async queueVaultEvidenceReminders() {
    await this.pool.query(`
      INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
      SELECT u.id,
        'vault-evidence-reminder:' || to_char(now(),'IYYY-IW'),
        'Help lenders review your loan sooner',
        CASE
          WHEN missing.has_id AND missing.has_bank THEN 'Add your ID and a recent bank statement to your profile. We’ll keep these ready for future loan requests.'
          WHEN missing.has_id THEN 'Add a clear photo of your ID to your profile. We’ll keep it ready for future loan requests.'
          ELSE 'Add a recent bank statement to your profile. We’ll review the dates from the file and keep it ready for future loan requests.'
        END,
        '/app/data-vault','Add documents','Applicant'
      FROM users u
      CROSS JOIN LATERAL (
        SELECT
          NOT EXISTS (SELECT 1 FROM vault_documents d WHERE d.user_id=u.id AND d.type='ID_DOCUMENT') AS has_id,
          NOT EXISTS (SELECT 1 FROM vault_documents d WHERE d.user_id=u.id AND d.type='BANK_STATEMENT') AS has_bank
      ) missing
      WHERE u.roles::text[] @> ARRAY['CONSUMER']::text[]
        AND u.status='ACTIVE'
        AND u.created_at BETWEEN now()-interval '90 days' AND now()-interval '3 days'
        AND (missing.has_id OR missing.has_bank)
        AND (SELECT count(*) FROM activity_notifications prior
          WHERE prior.user_id=u.id AND prior.event_key LIKE 'vault-evidence-reminder:%') < 4
        AND NOT EXISTS (SELECT 1 FROM activity_notifications current
          WHERE current.user_id=u.id AND current.event_key='vault-evidence-reminder:' || to_char(now(),'IYYY-IW'))
        AND NOT EXISTS (SELECT 1 FROM activity_notifications prior
          WHERE prior.user_id=u.id AND prior.event_key LIKE 'vault-evidence-reminder:%'
            AND prior.created_at > now()-interval '7 days')
      ON CONFLICT(user_id,event_key) DO NOTHING
    `);
  }
}
@Injectable()
export class NotificationDispatchInterceptor implements NestInterceptor {
  constructor(private notifications: ActivityNotifications) {}
  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest();
    const relevant = req.method !== 'GET' && /personal-loans|loan-operations|wallet\/(?:deposits|transfers)|settlement|wallet-recovery|me\/loans|partner-compliance|lender-onboarding|lender\/accreditation|lender\/agency-contract|admin\/lenders|admin\/agency-contracts/.test(req.url);
    return relevant ? next.handle().pipe(mergeMap(async value => {
      try { await this.notifications.process(4); } catch { /* The durable queue retries through the scheduled job. */ }
      return value;
    })) : next.handle();
  }
}
@Controller('notifications')
export class ActivityNotificationController {
  constructor(private service: ActivityNotifications) {}
  @Get('pending-mail') pendingMail(@CurrentUser() actor:AuthUser){return this.service.pendingMail(actor);}
  @Get('configuration') configuration() { return this.service.configuration(); }
  @Post('devices') device(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.service.device(actor.id, body); }
  @Delete('devices') remove(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.service.remove(actor.id, body); }
  @Roles('ADMIN','SUPER_ADMIN') @Get('delivery') delivery() { return this.service.delivery(); }
  @Public() @Get('process') async cron(@Headers('authorization') auth = '') {
    const given = Buffer.from(auth), expected = Buffer.from('Bearer ' + (process.env.CRON_SECRET || ''));
    if (!process.env.CRON_SECRET || given.length !== expected.length || !timingSafeEqual(given,expected))
      throw new UnauthorizedException();
    if([7,15].includes(new Date().getUTCHours()) && new Date().getUTCMinutes()%5===0)
      await this.service.queueInboxReminders().catch(()=>console.error('Inbox reminder scheduling failed'));
    return this.service.process(20);
  }
}
@Module({ controllers: [ActivityNotificationController], providers: [ActivityNotifications,
  { provide: APP_INTERCEPTOR, useClass: NotificationDispatchInterceptor }], exports: [ActivityNotifications] })
export class ActivityNotificationModule {}
