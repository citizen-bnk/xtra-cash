import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, Injectable, NotFoundException, Param, Post, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID, timingSafeEqual } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { normalisePhone } from '../auth/auth.service';
import { providerConfiguration } from '../auth/passwordless.service';
import { secretHash } from '../auth/identity-crypto';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { PG_POOL } from '../common/db.module';
import { companyAddress, companySender } from '../common/company-email-directory';
import { RequiresLiveFeature } from '../common/launch-controls';
import { LoansService } from '../consumer/loans.service';

const payment = z.object({
  channel: z.enum(['email', 'mobile']),
  recipient: z.string().trim().min(1).max(254),
  amountCents: z.number().int().min(100).max(1000000),
  requestId: z.string().uuid(),
}).strict();

type Claim = {
  id: string; sender_id: string; channel: 'email' | 'mobile'; recipient: string;
  amount_cents: number; status: 'HELD' | 'CLAIMED' | 'CANCELLED'; claimed_by: string | null;
};

@Injectable()
export class MerchantClaimService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool, private readonly loans: LoansService) {}

  private async transaction<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const result = await fn(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(); }
  }

  private async book(db: PoolClient, claim: Claim, stage: string, debit: string, credit: string) {
    const journal = randomUUID();
    await db.query("INSERT INTO ledger_journals(id,type,ref_type,ref_id,memo) VALUES($1,$2,'merchant_wallet_claim',$3,'Merchant wallet payment')",
      [journal, 'MERCHANT_CLAIM_' + stage, claim.id]);
    await db.query('INSERT INTO ledger_entries(id,journal_id,account,amount_cents) VALUES($1,$2,$3,$4),($5,$2,$6,-$4)',
      [randomUUID(), journal, debit, claim.amount_cents, randomUUID(), credit]);
  }

  async list(sender: string) {
    const { rows } = await this.pool.query('SELECT id,channel,recipient,amount_cents,status,created_at FROM merchant_wallet_claims WHERE sender_id=$1 ORDER BY created_at DESC LIMIT 50', [sender]);
    return rows;
  }

  async hold(sender: string, raw: unknown) {
    const parsed = payment.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Enter a recipient and an amount between R1 and R10,000.');
    const { channel, amountCents, requestId } = parsed.data;
    if (channel === 'mobile' && !providerConfiguration().whatsapp) {
      throw new ServiceUnavailableException('Mobile verification is unavailable. Send the payment by email.');
    }
    if (channel === 'email' && (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL)) {
      throw new ServiceUnavailableException('Payment email is unavailable. No wallet funds were held.');
    }
    const recipient = channel === 'email' ? parsed.data.recipient.toLowerCase() : normalisePhone(parsed.data.recipient);
    if (channel === 'email' ? !z.string().email().safeParse(recipient).success : !/^\+[1-9]\d{7,14}$/.test(recipient)) {
      throw new BadRequestException('Enter a valid email address or mobile number with country code.');
    }
    const origin = new URL(process.env.AUTH_WEB_ORIGIN || 'https://xtra-cash.com');
    if (origin.protocol !== 'https:') throw new Error('Configure a secure customer app origin.');
    const id = randomUUID();
    // Validate the signing configuration before holding wallet money.
    secretHash('merchant-claim:' + id);
    const claim = await this.transaction(async db => {
      const inserted = await db.query<Claim>(`INSERT INTO merchant_wallet_claims(id,sender_id,request_id,channel,recipient,amount_cents)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(sender_id,request_id) DO NOTHING RETURNING *`, [id, sender, requestId, channel, recipient, amountCents]);
      const row = inserted.rows[0];
      if (!row) {
        const prior = (await db.query<Claim>('SELECT * FROM merchant_wallet_claims WHERE sender_id=$1 AND request_id=$2', [sender, requestId])).rows[0];
        if (prior.channel !== channel || prior.recipient !== recipient || prior.amount_cents !== amountCents) throw new ConflictException('This payment request already exists with different details.');
        return prior;
      }
      const balance = await db.query("UPDATE users SET wallet_balance_cents=wallet_balance_cents-$1 WHERE id=$2 AND status='ACTIVE' AND wallet_balance_cents >= $1 RETURNING id", [amountCents, sender]);
      if (!balance.rowCount) throw new ConflictException('Your wallet is unavailable or has insufficient funds.');
      await this.book(db, row, 'HOLD', 'liability:consumer_wallet:' + sender, 'liability:merchant_claim:' + id);
      return row;
    });
    if (claim.status !== 'HELD') return { id: claim.id, status: claim.status };
    const url = new URL('/merchant-claim', origin);
    url.hash = claim.id + '.' + secretHash('merchant-claim:' + claim.id);
    const claimUrl = url.toString();
    if (channel === 'mobile') return { id: claim.id, status: claim.status, claimUrl };
    let emailSent = false;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json', 'Idempotency-Key': 'merchant-claim/' + claim.id },
        body: JSON.stringify({ from: companySender('support'), to: [recipient], reply_to: companyAddress('support'), subject: 'Claim your XTRA-CASH payment',
          text: 'Sign in or register with this email to claim your payment.\n\n' + claimUrl }),
      });
      emailSent = response.ok;
    } catch { /* Funds remain held and the sender can retry or cancel. */ }
    return { id: claim.id, status: claim.status, emailSent };
  }

  async resolve(actor: string, id: string, token?: string) {
    if (!z.string().uuid().safeParse(id).success) throw new NotFoundException('Payment not found.');
    const result = await this.transaction(async db => {
      const row = (await db.query<Claim>('SELECT * FROM merchant_wallet_claims WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!row || (token === undefined && actor !== row.sender_id)) throw new NotFoundException('Payment not found.');
      if (token !== undefined) {
        if (!/^[a-f0-9]{64}$/.test(token) || !timingSafeEqual(Buffer.from(token), Buffer.from(secretHash('merchant-claim:' + id)))) {
          throw new NotFoundException('Payment not found.');
        }
        if (actor === row.sender_id) throw new ForbiddenException('The recipient must claim this payment.');
        if (row.status === 'CLAIMED' && row.claimed_by === actor) return { status: row.status };
      } else if (row.status === 'CANCELLED') return { status: row.status };
      if (row.status !== 'HELD') throw new ConflictException('This payment is already closed.');
      const status = token === undefined ? 'CANCELLED' : 'CLAIMED';
      const balance = await db.query(`UPDATE users u SET wallet_balance_cents=wallet_balance_cents+$1 WHERE id=$2
        AND ($3='CANCELLED' OR (status='ACTIVE' AND (($4='email' AND lower(email)=$5) OR
          ($4='mobile' AND EXISTS (SELECT 1 FROM login_identities WHERE user_id=u.id AND provider='whatsapp' AND subject=$5)))))
        RETURNING id`, [row.amount_cents, actor, status, row.channel, row.recipient]);
      if (!balance.rowCount) throw new ForbiddenException('Sign in with the recipient email or verify the recipient number with WhatsApp.');
      await this.book(db, row, status, 'liability:merchant_claim:' + id, 'liability:consumer_wallet:' + actor);
      await db.query('UPDATE merchant_wallet_claims SET status=$2,claimed_by=$3,resolved_at=now() WHERE id=$1', [id, status, token === undefined ? null : actor]);
      return { status };
    });
    if (token !== undefined && result.status === 'CLAIMED') await this.loans.collectWalletArrearsOnCredit(actor);
    return result;
  }
}

@Controller('merchant-wallet-claims')
@Roles('CONSUMER')
@Throttle({ default: { limit: 8, ttl: 60000 } })
export class MerchantClaimController {
  constructor(private readonly claims: MerchantClaimService) {}

  private user(actor: AuthUser) {
    if (actor.supportSessionId) throw new ForbiddenException();
    return actor.id;
  }

  @Get() list(@CurrentUser() actor: AuthUser) { return this.claims.list(this.user(actor)); }
  @Post() @RequiresLiveFeature('merchantOnboarding')
  hold(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.claims.hold(this.user(actor), body); }
  @Post(':id/cancel')
  cancel(@CurrentUser() actor: AuthUser, @Param('id') id: string) { return this.claims.resolve(this.user(actor), id); }
  @Post(':id/claim')
  claim(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body('token') token: unknown) {
    if (typeof token !== 'string') throw new BadRequestException('Open the original payment link.');
    return this.claims.resolve(this.user(actor), id, token);
  }
}
