import { BadRequestException, Body, Controller, Get, Inject, Injectable, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { z } from 'zod';
import { PG_POOL } from '../common/db.module';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { parse } from '../payday/payday.dto';
import { normalisePhone } from '../auth/auth.service';
import { RequiresLiveFeature } from '../common/launch-controls';
import { LoansService } from '../consumer/loans.service';

const accountPattern = /^XCW[A-F0-9]{12}$/;
const money = z.object({
  recipient: z.string().trim().min(3).max(254),
  amountCents: z.number().int().min(100).max(1_000_000),
  idempotencyKey: z.string().trim().min(8).max(100),
}).strict();

type Recipient = { id: string; wallet_account_number: string; first_name: string; last_name: string };

@Injectable()
export class WalletTransfersService {
  constructor(@Inject(PG_POOL) private pool: Pool, private loans: LoansService) {}

  async account(userId: string) {
    const { rows } = await this.pool.query<{ wallet_account_number: string; first_name: string; last_name: string }>(
      "SELECT wallet_account_number,first_name,last_name FROM users WHERE id=$1 AND status='ACTIVE' AND 'CONSUMER'=ANY(roles)", [userId]);
    const row = rows[0];
    if (!row) throw new BadRequestException('An active XTRA-CASH wallet is required.');
    return { walletAccountNumber: row.wallet_account_number, displayName: `${row.first_name} ${row.last_name}`, qrFormat: 'XTRA-CASH wallet QR' };
  }

  async resolve(userId: string, rawIdentifier: string) {
    const row = await this.findRecipient(userId, rawIdentifier);
    return this.publicRecipient(row);
  }

  private async findRecipient(userId: string, rawIdentifier: string): Promise<Recipient> {
    const identifier = String(rawIdentifier ?? '').trim();
    if (identifier.length < 3 || identifier.length > 254) throw new BadRequestException('Enter a wallet number, mobile number or email address.');
    let row: Recipient | undefined;
    if (accountPattern.test(identifier.toUpperCase())) {
      const result = await this.pool.query<Recipient>("SELECT id,wallet_account_number,first_name,last_name FROM users WHERE wallet_account_number=$1 AND status='ACTIVE' AND 'CONSUMER'=ANY(roles) LIMIT 1", [identifier.toUpperCase()]);
      row = result.rows[0];
    } else if (identifier.includes('@')) {
      const email = identifier.toLowerCase();
      const result = await this.pool.query<Recipient>("SELECT id,wallet_account_number,first_name,last_name FROM users WHERE lower(email)=$1 AND status='ACTIVE' AND 'CONSUMER'=ANY(roles) LIMIT 1", [email]);
      row = result.rows[0];
    } else {
      let phone: string;
      try { phone = normalisePhone(identifier); }
      catch { throw new BadRequestException('Enter a valid mobile number, email address or wallet number.'); }
      const result = await this.pool.query<Recipient>("SELECT id,wallet_account_number,first_name,last_name FROM users WHERE phone=$1 AND status='ACTIVE' AND 'CONSUMER'=ANY(roles) LIMIT 1", [phone]);
      row = result.rows[0];
    }
    if (!row) throw new BadRequestException('No active XTRA-CASH wallet matches those details. Check the number and try again.');
    if (row.id === userId) throw new BadRequestException('Choose another wallet to make a payment.');
    return row;
  }

  async transfer(actor: AuthUser, body: unknown) {
    const input = parse(money, body);
    const recipientIdentifier = input.recipient.trim();
    const recipient = await this.findRecipient(actor.id, recipientIdentifier);
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const existing = await db.query<{ id: string; reference: string; receiver_user_id: string; amount_cents: number }>(
        'SELECT id,reference,receiver_user_id,amount_cents FROM wallet_transfers WHERE payer_user_id=$1 AND idempotency_key=$2', [actor.id, input.idempotencyKey]);
      if (existing.rows[0]) {
        const prior = existing.rows[0];
        if (prior.receiver_user_id !== recipient.id || prior.amount_cents !== input.amountCents) throw new BadRequestException('This payment reference was already used for different details.');
        await db.query('COMMIT');
        return { id: prior.id, reference: prior.reference, amountCents: prior.amount_cents, recipient: `${recipient.first_name} ${recipient.last_name}`, status: 'COMPLETED' };
      }

      const locked = await db.query<{ id: string; first_name: string; last_name: string; wallet_account_number: string; wallet_balance_cents: number; status: string; roles: string[] }>(
        "SELECT id,first_name,last_name,wallet_account_number,wallet_balance_cents,status,roles FROM users WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE", [[actor.id, recipient.id]]);
      const payer = locked.rows.find(row => row.id === actor.id);
      const payee = locked.rows.find(row => row.id === recipient.id);
      if (!payer || payer.status !== 'ACTIVE' || !payer.roles.includes('CONSUMER')) throw new BadRequestException('Your wallet is unavailable.');
      if (!payee || payee.status !== 'ACTIVE' || !payee.roles.includes('CONSUMER')) throw new BadRequestException('The receiving wallet is unavailable.');
      if (payer.wallet_balance_cents < input.amountCents) throw new BadRequestException('Your available balance is too low. Pending deposits and lender offers cannot be transferred.');

      const reference = 'XCT' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
      const transferId = randomUUID();
      await db.query('UPDATE users SET wallet_balance_cents=wallet_balance_cents-$1 WHERE id=$2', [input.amountCents, payer.id]);
      await db.query('UPDATE users SET wallet_balance_cents=wallet_balance_cents+$1 WHERE id=$2', [input.amountCents, payee.id]);
      await db.query('INSERT INTO wallet_transfers(id,reference,payer_user_id,receiver_user_id,amount_cents,idempotency_key) VALUES($1,$2,$3,$4,$5,$6)',
        [transferId, reference, payer.id, payee.id, input.amountCents, input.idempotencyKey]);

      const journalId = randomUUID();
      await db.query("INSERT INTO ledger_journals(id,type,ref_type,ref_id,memo) VALUES($1,'WALLET_TRANSFER','wallet_transfer',$2,$3)",
        [journalId, transferId, `Wallet payment ${reference}`]);
      await db.query('INSERT INTO ledger_entries(id,journal_id,account,amount_cents) VALUES($1,$2,$3,$4),($5,$2,$6,$7)',
        [randomUUID(), journalId, `liability:consumer_wallet:${payer.id}`, input.amountCents,
          randomUUID(), `liability:consumer_wallet:${payee.id}`, -input.amountCents]);
      await db.query('INSERT INTO audit_logs(id,actor_id,actor_email,action,entity_type,entity_id,meta) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
        [randomUUID(), actor.supportAdminId ?? actor.id, actor.supportAdminEmail ?? actor.email, 'wallet.payment_sent', 'wallet_transfer', transferId,
          JSON.stringify({ reference, recipientUserId: payee.id, amountCents: input.amountCents })]);
      await db.query(`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES($1,$2,'Wallet payment received',$3,'/app/wallet','View wallet','Applicant') ON CONFLICT(user_id,event_key) DO NOTHING`,
        [payee.id, `wallet-transfer-received:${transferId}`, `${payer.first_name} ${payer.last_name[0] ?? ''}. sent ${new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(input.amountCents / 100)}. Reference ${reference}.`]);
      await db.query('COMMIT');
      await this.loans.collectWalletArrearsOnCredit(payee.id);
      return { id: transferId, reference, amountCents: input.amountCents, recipient: `${payee.first_name} ${payee.last_name}`, status: 'COMPLETED' };
    } catch (error) {
      await db.query('ROLLBACK').catch(() => undefined);
      if ((error as { code?: string }).code === '23505') {
        const prior = await this.pool.query<{ id: string; reference: string; receiver_user_id: string; amount_cents: number }>(
          'SELECT id,reference,receiver_user_id,amount_cents FROM wallet_transfers WHERE payer_user_id=$1 AND idempotency_key=$2', [actor.id, input.idempotencyKey]);
        if (prior.rows[0]?.receiver_user_id === recipient.id && prior.rows[0]?.amount_cents === input.amountCents)
          return { id: prior.rows[0].id, reference: prior.rows[0].reference, amountCents: prior.rows[0].amount_cents, recipient: `${recipient.first_name} ${recipient.last_name}`, status: 'COMPLETED' };
      }
      throw error;
    } finally { db.release(); }
  }

  async history(userId: string) {
    const { rows } = await this.pool.query(`SELECT t.id,t.reference,t.amount_cents,t.created_at,
      CASE WHEN t.payer_user_id=$1 THEN 'SENT' ELSE 'RECEIVED' END AS direction,
      CASE WHEN t.payer_user_id=$1 THEN r.first_name || ' ' || left(r.last_name,1) || '.' ELSE p.first_name || ' ' || left(p.last_name,1) || '.' END AS other_party
      FROM wallet_transfers t JOIN users p ON p.id=t.payer_user_id JOIN users r ON r.id=t.receiver_user_id
      WHERE t.payer_user_id=$1 OR t.receiver_user_id=$1 ORDER BY t.created_at DESC LIMIT 50`, [userId]);
    return rows;
  }

  private publicRecipient(row: Recipient) {
    return { walletAccountNumber: row.wallet_account_number, displayName: `${row.first_name} ${row.last_name[0] ?? ''}.` };
  }
}

@Controller('me/wallet')
@Roles('CONSUMER')
export class WalletTransfersController {
  constructor(private service: WalletTransfersService) {}

  @Get('account') account(@CurrentUser() actor: AuthUser) { return this.service.account(actor.id); }
  @Get('recipient') @Throttle({ default: { limit: 15, ttl: 60000 } })
  resolve(@CurrentUser() actor: AuthUser, @Query('identifier') identifier = '') { return this.service.resolve(actor.id, identifier); }
  @RequiresLiveFeature('walletTransfers') @Post('transfers') @Throttle({ default: { limit: 8, ttl: 60000 } })
  send(@CurrentUser() actor: AuthUser, @Body() body: unknown) { return this.service.transfer(actor, body); }
  @Get('transfers') history(@CurrentUser() actor: AuthUser) { return this.service.history(actor.id); }
}
