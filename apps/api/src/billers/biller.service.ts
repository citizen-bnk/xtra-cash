import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { Pool } from 'pg';
import { Cron } from '@nestjs/schedule';
import { PG_POOL } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import type { AuthUser } from '../common/auth';
import { encryptIdentity } from '../auth/identity-crypto';
import { isSimulationEnabled } from '../integrations/simulation';

@Injectable()
export class BillerService {
  private logger=new Logger(BillerService.name);
  constructor(@Inject(PG_POOL) private pool: Pool, private audit: AuditService) {}

  registry() { return this.pool.query(`SELECT id,slug,name,category,status,connection_status,capabilities,last_checked_at,last_error FROM utility_billers WHERE status='ACTIVE' ORDER BY name`).then(r => r.rows); }

  accounts(userId: string) {
    return this.pool.query(`SELECT a.id,a.account_reference_masked,a.nickname,a.status,a.last_synced_at,p.name AS biller_name,p.connection_status,
      b.id AS bill_id,b.provider_reference,b.period_label,b.due_date,b.amount_cents,b.outstanding_cents,b.status AS bill_status,
      COALESCE(r.enabled,false) AS autopay_enabled,r.threshold_cents AS autopay_threshold_cents,r.max_payment_cents AS autopay_max_payment_cents
      FROM utility_biller_accounts a JOIN utility_billers p ON p.id=a.biller_id
      LEFT JOIN utility_bill_rules r ON r.account_id=a.id
      LEFT JOIN LATERAL (SELECT * FROM utility_bills WHERE account_id=a.id ORDER BY fetched_at DESC LIMIT 1) b ON true
      WHERE a.user_id=$1 AND a.status<>'REMOVED' ORDER BY a.created_at DESC`, [userId]).then(r => r.rows);
  }

  async addAccount(user: AuthUser, input: { billerId: string; accountReference: string; nickname?: string }) {
    const reference = String(input.accountReference ?? '').trim().replace(/\s+/g, '').slice(0, 80);
    if (!/^[A-Za-z0-9-]{4,80}$/.test(reference)) throw new BadRequestException('Enter a valid utility account or meter number.');
    const biller = (await this.pool.query(`SELECT * FROM utility_billers WHERE id=$1 AND status='ACTIVE'`, [input.billerId])).rows[0];
    if (!biller) throw new NotFoundException('Biller is not available.');
    if (biller.connection_status !== 'SANDBOX' || !isSimulationEnabled()) throw new ServiceUnavailableException('This biller is registered, but its live account connection is not ready yet.');
    const id = randomUUID(), mask = `${reference.slice(0, 2)}••••${reference.slice(-3)}`;
    try {
      await this.pool.query(`INSERT INTO utility_biller_accounts(id,user_id,biller_id,account_reference_encrypted,account_reference_masked,nickname,status) VALUES($1,$2,$3,$4,$5,$6,'ACTIVE')`, [id,user.id,biller.id,encryptIdentity(reference),mask,String(input.nickname ?? '').trim().slice(0,60)]);
    } catch (e) { if ((e as { code?: string }).code === '23505') throw new ConflictException('That account is already linked.'); throw e; }
    await this.audit.log(user,'utility_biller.account_linked','utility_biller_account',id,{biller:biller.slug,accountMasked:mask});
    return this.refresh(user,id);
  }

  async refresh(user: AuthUser, accountId: string) {
    const a = (await this.pool.query(`SELECT a.*,b.slug,b.name,b.connection_status FROM utility_biller_accounts a JOIN utility_billers b ON b.id=a.biller_id WHERE a.id=$1 AND a.user_id=$2 AND a.status='ACTIVE'`, [accountId,user.id])).rows[0];
    if (!a) throw new NotFoundException('Utility account not found.');
    if (a.slug !== 'meerkat-uat' || a.connection_status !== 'SANDBOX' || !isSimulationEnabled()) throw new ServiceUnavailableException('Meerkat live bill retrieval requires partner API access and credentials.');
    // Synthetic invoice fixture is strictly available on the isolated UAT runtime.
    const ref = `UAT-${a.account_reference_masked.slice(-3)}-${new Date().toISOString().slice(0,7)}`;
    const due = new Date(); due.setDate(due.getDate()+14);
    const cents = 12000 + (Array.from(String(a.account_reference_masked)).reduce((n:number,c:string)=>n+c.charCodeAt(0),0)%78000);
    const bill = await this.pool.query(`INSERT INTO utility_bills(account_id,provider_reference,period_label,due_date,amount_cents,outstanding_cents,status,details)
      VALUES($1,$2,to_char(now(),'Mon YYYY'),$3,$4,$4,'DUE',$5::jsonb)
      ON CONFLICT(account_id,provider_reference) DO UPDATE SET fetched_at=now(),amount_cents=excluded.amount_cents,
      outstanding_cents=CASE WHEN utility_bills.status='PAID' THEN 0 ELSE excluded.outstanding_cents END
      RETURNING id,provider_reference,period_label,due_date,amount_cents,outstanding_cents,status,details,fetched_at`,
    [a.id,ref,due.toISOString().slice(0,10),cents,JSON.stringify({environment:'UAT_SIMULATED',disclaimer:'Synthetic bill; no Meerkat account was contacted.'})]);
    await this.pool.query(`UPDATE utility_biller_accounts SET last_synced_at=now() WHERE id=$1`,[a.id]);
    return { accountId:a.id,biller:a.name,accountReference:a.account_reference_masked,bill:bill.rows[0] };
  }

  async autoPayRule(user: AuthUser, accountId: string, input: { thresholdCents:number; maxPaymentCents:number; enabled:boolean }) {
    if (![input.thresholdCents,input.maxPaymentCents].every(Number.isSafeInteger) || input.thresholdCents<100 || input.maxPaymentCents<input.thresholdCents) throw new BadRequestException('Set a valid bill threshold and maximum payment.');
    const a=(await this.pool.query(`SELECT id FROM utility_biller_accounts WHERE id=$1 AND user_id=$2 AND status='ACTIVE'`,[accountId,user.id])).rows[0];
    if(!a) throw new NotFoundException('Utility account not found.');
    await this.pool.query(`INSERT INTO utility_bill_rules(account_id,threshold_cents,max_payment_cents,enabled,consented_at) VALUES($1,$2,$3,$4,CASE WHEN $4 THEN now() ELSE NULL END)
      ON CONFLICT(account_id) DO UPDATE SET threshold_cents=excluded.threshold_cents,max_payment_cents=excluded.max_payment_cents,enabled=excluded.enabled,consented_at=CASE WHEN excluded.enabled THEN now() ELSE utility_bill_rules.consented_at END,updated_at=now()`,[accountId,input.thresholdCents,input.maxPaymentCents,input.enabled]);
    await this.audit.log(user,'utility_biller.autopay_rule_updated','utility_biller_account',accountId,{...input,walletOnly:true});
    return {saved:true,walletOnly:true};
  }

  async payFromWallet(user: AuthUser, billId: string, idempotencyKey: string, expectedAmountCents?: number) {
    if(expectedAmountCents !== undefined && (!Number.isSafeInteger(expectedAmountCents) || expectedAmountCents <= 0)) throw new BadRequestException('Confirm the current bill amount.');
    if(!/^[a-zA-Z0-9-]{8,80}$/.test(idempotencyKey)) throw new BadRequestException('Refresh and try again.');
    const db=await this.pool.connect();
    try {
      await db.query('BEGIN');
      const prior=await db.query(`SELECT * FROM utility_bill_payments WHERE user_id=$1 AND idempotency_key=$2`,[user.id,idempotencyKey]);
      if(prior.rows[0]) {
        if(prior.rows[0].bill_id !== billId || (expectedAmountCents !== undefined && Number(prior.rows[0].amount_cents) !== expectedAmountCents)) throw new ConflictException('This payment reference belongs to a different bill or amount.');
        await db.query('COMMIT'); return prior.rows[0];
      }
      const bill=await db.query(`SELECT b.*,a.user_id,p.slug,p.connection_status FROM utility_bills b JOIN utility_biller_accounts a ON a.id=b.account_id JOIN utility_billers p ON p.id=a.biller_id WHERE b.id=$1 AND a.user_id=$2 AND a.status='ACTIVE' FOR UPDATE OF b`,[billId,user.id]);
      const b=bill.rows[0]; if(!b) throw new NotFoundException('Bill not found.');
      if(!['DUE','OVERDUE'].includes(b.status)) throw new ConflictException('This bill is no longer payable.');
      if(b.slug!=='meerkat-uat'||b.connection_status!=='SANDBOX'||!isSimulationEnabled()) throw new ServiceUnavailableException('The live payment connection is not ready. No wallet funds were taken.');
      const amount=Number(b.outstanding_cents), journal=randomUUID(), payment=randomUUID();
      if(!Number.isSafeInteger(amount) || amount<=0 || (expectedAmountCents !== undefined && amount !== expectedAmountCents)) throw new ConflictException('The bill amount changed. Review and confirm the updated amount before paying.');
      const debit=await db.query(`UPDATE users SET wallet_balance_cents=wallet_balance_cents-$1 WHERE id=$2 AND status='ACTIVE' AND wallet_balance_cents >= $1 RETURNING id`,[amount,user.id]);
      if(!debit.rowCount) throw new ConflictException('Add available wallet funds before paying this bill.');
      await db.query(`INSERT INTO ledger_journals(id,type,ref_type,ref_id,memo) VALUES($1,'UTILITY_BILL_PAYMENT','utility_bill',$2,$3)`,[journal,b.id,`Utility bill ${b.provider_reference}`]);
      await db.query(`INSERT INTO ledger_entries(id,journal_id,account,amount_cents) VALUES($1,$2,$3,$4),($5,$2,$6,$7)`,[randomUUID(),journal,`wallet:${user.id}`,-amount,randomUUID(),`utility_biller_payable:${b.slug}`,amount]);
      await db.query(`INSERT INTO utility_bill_payments(id,bill_id,user_id,amount_cents,idempotency_key,status,wallet_journal_id,provider_reference) VALUES($1,$2,$3,$4,$5,'CONFIRMED',$6,$7)`,[payment,b.id,user.id,amount,idempotencyKey,journal,`UAT-${journal.slice(0,8).toUpperCase()}`]);
      await db.query(`UPDATE utility_bills SET outstanding_cents=0,status='PAID' WHERE id=$1`,[b.id]);
      await db.query(`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner) VALUES($1,$2,'Bill paid','Your utility bill payment was recorded in the UAT simulator.','/app/pay-bills','View bill','customer') ON CONFLICT DO NOTHING`,[user.id,`utility-bill-paid:${payment}`]);
      await db.query('COMMIT');
      await this.audit.log(user,'utility_biller.bill_paid','utility_bill',b.id,{amountCents:amount,paymentId:payment,simulated:true});
      return {id:payment,status:'CONFIRMED',amountCents:amount,walletJournalId:journal,simulated:true};
    } catch(e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  }

  async adminList() { return (await this.pool.query(`SELECT b.*,count(DISTINCT a.id)::int AS linked_accounts FROM utility_billers b LEFT JOIN utility_biller_accounts a ON a.biller_id=b.id GROUP BY b.id ORDER BY b.created_at DESC`)).rows; }
  async register(actor:AuthUser,input:{name:string;slug:string;category?:string;providerKey:string}) {
    const slug=String(input.slug??'').trim().toLowerCase(),name=String(input.name??'').trim();
    if(!/^[a-z0-9-]{3,50}$/.test(slug)||name.length<2||name.length>100) throw new BadRequestException('Enter a biller name and short code.');
    const key=input.providerKey==='MEERKAT_UTILITIES'?'MEERKAT_UTILITIES':'GENERIC';
    const r=await this.pool.query(`INSERT INTO utility_billers(slug,name,category,provider_key,status,connection_status,last_error) VALUES($1,$2,$3,$4,'PENDING','NOT_CONNECTED',$5) RETURNING id,slug,name,category,status,connection_status,last_error`,[slug,name,String(input.category||'UTILITIES').slice(0,40),key,key==='MEERKAT_UTILITIES'?'Partner API documentation and credentials are required before live activation.':null]);
    await this.audit.log(actor,'utility_biller.registered','utility_biller',r.rows[0].id,{slug,providerKey:key}); return r.rows[0];
  }
  async activateUat(actor:AuthUser) {
    if(!isSimulationEnabled()) throw new ServiceUnavailableException('UAT simulator cannot be activated in production.');
    const r=await this.pool.query(`INSERT INTO utility_billers(slug,name,category,provider_key,status,connection_status,last_error)
      VALUES('meerkat-uat','Meerkat Utilities · UAT simulator','UTILITIES','UAT_SIMULATOR','ACTIVE','SANDBOX',NULL)
      ON CONFLICT(slug) DO UPDATE SET status='ACTIVE',connection_status='SANDBOX',last_error=NULL,updated_at=now()
      RETURNING id,name,status,connection_status`);
    await this.audit.log(actor,'utility_biller.uat_simulator_activated','utility_biller',r.rows[0].id,{sandboxOnly:true}); return r.rows[0];
  }

  /** UAT-only scheduled autopay: available wallet funds only; never accepts a loan on the user's behalf. */
  @Cron('*/15 * * * *',{disabled:!!process.env.VERCEL})
  async processAutoPay() {
    if(!isSimulationEnabled()) return {processed:0,simulated:false};
    const rules=await this.pool.query(`SELECT r.account_id,r.threshold_cents,r.max_payment_cents,a.user_id,b.id AS bill_id,b.outstanding_cents
      FROM utility_bill_rules r JOIN utility_biller_accounts a ON a.id=r.account_id
      JOIN utility_billers p ON p.id=a.biller_id
      JOIN LATERAL (SELECT id,outstanding_cents,status FROM utility_bills WHERE account_id=a.id ORDER BY fetched_at DESC LIMIT 1) b ON true
      WHERE r.enabled AND a.status='ACTIVE' AND p.slug='meerkat-uat' AND p.connection_status='SANDBOX'
      AND b.status IN ('DUE','OVERDUE') AND b.outstanding_cents<=r.threshold_cents AND b.outstanding_cents<=r.max_payment_cents`);
    let processed=0;
    for(const row of rules.rows) {
      try { await this.payFromWallet({id:row.user_id,email:null,roles:['CONSUMER']},row.bill_id,`AUTOPAY-${row.bill_id}`); processed++; }
      catch(error) {
        await this.pool.query(`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
          VALUES($1,$2,'Bill needs funds','A bill reached your auto-pay limit, but your available wallet balance was not enough. Review your bill and loan options.','/app/pay-bills','Review bill','customer') ON CONFLICT DO NOTHING`,
        [row.user_id,`utility-bill-autopay-shortfall:${row.bill_id}`]);
        this.logger.warn(`UAT auto-pay skipped for bill ${row.bill_id}: ${error instanceof Error?error.message:'payment unavailable'}`);
      }
    }
    return {processed,simulated:true};
  }
}
