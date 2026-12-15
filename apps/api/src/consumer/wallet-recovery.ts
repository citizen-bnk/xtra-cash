import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';
import { LoansService } from './loans.service';
import { parse } from '../payday/payday.dto';

const choice=z.object({enabled:z.boolean()}).strict();
const notice=z.object({reference:z.string().trim().min(5).max(220),deliveredAt:z.iso.datetime({offset:true}),confirmed:z.literal(true)}).strict();

@Injectable()
export class WalletMandates {
 constructor(@InjectDb() private db:Db,private audit:AuditService,private loans:LoansService){}
 async loan(userId:string,id:string){
   const result=await this.db.execute(sql`SELECT m.id,m.accepted_at,m.notice_delivered_at,m.terms FROM loans l
    LEFT JOIN wallet_repayment_mandates m ON l.id=m.loan_id AND m.revoked_at IS NULL WHERE l.id=${id} AND l.user_id=${userId}`);
   if(!result.rows.length)throw new NotFoundException('Loan not found.');
   return {mandate:result.rows[0]!.id ? result.rows[0] : null};
 }
 async change(actor:AuthUser,id:string,enabled:boolean){
   if(actor.supportSessionId)throw new ForbiddenException();
   return this.db.transaction(async tx=>{
     const {rows:[loan]}=await tx.execute(sql`SELECT status FROM loans WHERE id=${id} AND user_id=${actor.id} FOR UPDATE`);
     if(!loan)throw new NotFoundException('Loan not found.');
     if(!enabled){
       await tx.execute(sql`UPDATE wallet_repayment_mandates SET revoked_at=now() WHERE loan_id=${id} AND revoked_at IS NULL`);
       await this.audit.log(actor,'loan.wallet_recovery_disabled','loan',id,{},tx);
       return {enabled:false};
     }
     if(!['ACTIVE','IN_ARREARS'].includes(String(loan.status)))throw new BadRequestException('This loan is unavailable for automatic repayment.');
     const schedule=await tx.execute(sql`SELECT id, amount_cents, due_date FROM installments
       WHERE loan_id=${id} AND status<>'PAID' ORDER BY due_date`);
     if(!schedule.rows.length)throw new BadRequestException('There are no open instalments.');
     const mandateId=randomUUID();
     const inserted=await tx.execute(sql`INSERT INTO wallet_repayment_mandates(id,loan_id,terms)
       VALUES(${mandateId},${id},${JSON.stringify(schedule.rows)}::jsonb)
       ON CONFLICT(loan_id) WHERE revoked_at IS NULL DO NOTHING RETURNING id`);
     if(inserted.rows.length)await this.audit.log(actor,'loan.wallet_recovery_authorised','loan',id,{mandateId,termsVersion:'wallet-arrears-v1'},tx);
     return {enabled:true};
   });
 }
 async collect(actor: AuthUser, loanId: string) {
   if (actor.supportSessionId) throw new ForbiddenException();
   if (!z.uuid().safeParse(loanId).success) throw new NotFoundException();
   const office = actor.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN');
   await this.audit.log(actor, 'loan.wallet_recovery_requested', 'loan', loanId, {});
   return this.loans.runCollection(loanId, 'MANUAL', actor.id, office ? undefined : actor.id);
 }
 async history(actor:AuthUser,id:string,office:boolean){
   return this.loans.collectionHistory(id,office?undefined:actor.id);
 }
 async pending(){
   const result=await this.db.execute(sql`SELECT m.id,m.loan_id,m.accepted_at,m.terms,l.outstanding_cents
    FROM wallet_repayment_mandates m JOIN loans l ON l.id=m.loan_id
    WHERE m.revoked_at IS NULL AND m.notice_delivered_at IS NULL AND l.status IN ('ACTIVE','IN_ARREARS')
    ORDER BY m.accepted_at LIMIT 100`);
   return result.rows;
 }
 async recordNotice(actor:AuthUser,id:string,input:z.infer<typeof notice>){
   if(actor.supportSessionId)throw new ForbiddenException();
   if(!z.uuid().safeParse(id).success)throw new NotFoundException();
   const date=new Date(input.deliveredAt);
   if(date>new Date())throw new BadRequestException('Use the actual notice delivery date.');
   return this.db.transaction(async tx=>{
     const updated=await tx.execute<{loan_id:string}>(sql`UPDATE wallet_repayment_mandates m SET notice_reference=${input.reference},
       notice_delivered_at=${date.toISOString()},notice_recorded_by=${actor.id}
       FROM loans l WHERE m.id=${id} AND m.loan_id=l.id AND l.user_id<>${actor.id} AND m.revoked_at IS NULL
       AND m.notice_delivered_at IS NULL AND m.accepted_at<=${date.toISOString()}
       RETURNING m.loan_id`);
     if(!updated.rows.length)throw new BadRequestException('The notice must follow the active borrower authorisation.');
     await this.audit.log(actor,'loan.wallet_recovery_notice_recorded','loan',updated.rows[0]!.loan_id,{mandateId:id,reference:input.reference},tx);
     return {recorded:true};
   });
 }
}
@Controller('wallet-recovery')
export class WalletRecoveryController{
 constructor(private service:WalletMandates){}
 @Get('loans/:id') @Roles('CONSUMER')
 read(@CurrentUser() actor:AuthUser,@Param('id') id:string){return this.service.loan(actor.id,id);}
 @Post('loans/:id') @Roles('CONSUMER')
 change(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() input:unknown){return this.service.change(actor,id,parse(choice,input).enabled);}
 @Get('loans/:id/history') @Roles('ADMIN','SUPER_ADMIN','LENDER')
 history(@CurrentUser() actor: AuthUser,@Param('id') id:string) {
   const office=actor.roles.some(role=>role==='ADMIN'||role==='SUPER_ADMIN');
   return this.service.history(actor,id,office);
 }
 @Post('loans/:id/collect') @Roles('ADMIN','SUPER_ADMIN','LENDER')
 collect(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() input: unknown) {
   parse(z.object({ confirmed: z.literal(true) }).strict(), input);
   return this.service.collect(actor, id);
 }
 @Get('notices') @Roles('ADMIN','SUPER_ADMIN')
 pending(){return this.service.pending();}
 @Post('notices/:id') @Roles('ADMIN','SUPER_ADMIN')
 registerNotice(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() input:unknown){return this.service.recordNotice(actor,id,parse(notice,input));}
}
