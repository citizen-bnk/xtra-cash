import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Inject, Injectable, NotFoundException, Param, Post, Query, Res, ServiceUnavailableException } from '@nestjs/common';
import type { Response } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { companyAddress, companySender } from '../common/company-email-directory';
import { PG_POOL } from '../common/db.module';
import { makeAgencyPdf, validateContractText } from './agency-exports';
import { parse } from '../payday/payday.dto';
import { encryptIdentity, decryptIdentity } from '../auth/identity-crypto';
import { validateSignature } from '../auth/signature-image';
import { PDFDocument } from 'pdf-lib';

const text=(max:number)=>z.string().trim().min(2).max(max);
const agreementTypes=['XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','PROVIDER_MERCHANT_TERMS','PROVIDER_MANDATE_TERMS','WHOLESALE_FACILITY','BACKUP_STEP_IN','NDA_NON_CIRCUMVENTION'] as const;
function fresh(actor:AuthUser){
  if(actor.supportSessionId)throw new ForbiddenException('Support sessions cannot sign agreements.');
  const now=Math.floor(Date.now()/1000);
  if(!actor.sessionId||!actor.authenticatedAt||now-actor.authenticatedAt>300||actor.authenticatedAt>now+10)throw new ForbiddenException('Sign in again before accepting this agreement.');
  return new Date(actor.authenticatedAt*1000);
}
function requireRole(actor:AuthUser,role:'LENDER'|'ADMIN'){
  if(actor.supportSessionId||!actor.roles.includes(role)&&!(role==='ADMIN'&&actor.roles.includes('SUPER_ADMIN')))throw new ForbiddenException();
}
type Accepted={id:string;template_id:string;lender_id:string;user_id:string;title:string;agreement_type:string;version:string;legal_approval_ref:string;rendered_terms:string;party_snapshot:Record<string,string>;digest:string;signature_name:string;authentication_at:Date;accepted_at:Date;consent_version:string;signer_initials?:string|null};

@Injectable()
export class PlatformAgreementsService {
  constructor(@Inject(PG_POOL) private pool:Pool,private audit:AuditService){}

  async templates(actor:AuthUser){
    requireRole(actor,'ADMIN');
    const rows=await this.pool.query(`SELECT t.*,(SELECT count(*)::int FROM platform_agreement_acceptances a WHERE a.template_id=t.id) AS accepted_count
      FROM platform_agreement_templates t ORDER BY t.agreement_type,t.audience,t.created_at DESC`);
    return rows.rows;
  }
  async createTemplate(actor:AuthUser,input:{agreementType:string;audience:'LENDER'|'PARTNER';title:string;version:string;terms:string;legalApprovalRef:string;status:'DRAFT'|'ACTIVE';approved:boolean}){
    requireRole(actor,'ADMIN');
    if(input.status==='ACTIVE'&&!input.approved)throw new BadRequestException('Confirm counsel approval before publishing a live agreement.');
    if(input.status==='ACTIVE'&&input.legalApprovalRef.startsWith('PENDING'))throw new BadRequestException('Enter the actual legal approval reference before activation.');
    if(input.terms.length<150)throw new BadRequestException('Add the complete counsel-approved agreement text.');
    const id=randomUUID();
    const client=await this.pool.connect();
    try{await client.query('BEGIN');
      if(input.status==='ACTIVE')await client.query(`UPDATE platform_agreement_templates SET status='RETIRED',updated_at=now() WHERE agreement_type=$1 AND audience=$2 AND status='ACTIVE'`,[input.agreementType,input.audience]);
      await client.query(`INSERT INTO platform_agreement_templates(id,agreement_type,audience,title,version,terms,legal_approval_ref,status,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,input.agreementType,input.audience,input.title,input.version,input.terms,input.legalApprovalRef,input.status,actor.id]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    await this.audit.log(actor,'legal.agreement_template_created','platform_agreement_template',id,{agreementType:input.agreementType,audience:input.audience,version:input.version,status:input.status});
    return {id,status:input.status};
  }
  async activateTemplate(actor:AuthUser,id:string,approved:boolean){
    requireRole(actor,'ADMIN');
    if(!approved)throw new BadRequestException('Confirm the approved text and legal reference before publishing.');
    const result=await this.pool.query('SELECT agreement_type,audience,legal_approval_ref FROM platform_agreement_templates WHERE id=$1',[id]);
    if(!result.rowCount)throw new NotFoundException('Agreement template not found.');
    if(result.rows[0].legal_approval_ref.startsWith('PENDING'))throw new BadRequestException('Create a new version with the actual legal approval reference before activation.');
    await this.pool.query(`UPDATE platform_agreement_templates SET status='RETIRED',updated_at=now() WHERE agreement_type=$1 AND audience=$2 AND status='ACTIVE'`,[result.rows[0].agreement_type,result.rows[0].audience]);
    await this.pool.query(`UPDATE platform_agreement_templates SET status='ACTIVE',updated_at=now() WHERE id=$1`,[id]);
    await this.audit.log(actor,'legal.agreement_template_activated','platform_agreement_template',id,{agreementType:result.rows[0].agreement_type,audience:result.rows[0].audience});
    return {id,status:'ACTIVE'};
  }
  async retireTemplate(actor:AuthUser,id:string){
    requireRole(actor,'ADMIN');
    const result=await this.pool.query(`UPDATE platform_agreement_templates SET status='RETIRED',updated_at=now() WHERE id=$1 RETURNING id`,[id]);
    if(!result.rowCount)throw new NotFoundException('Agreement template not found.');
    await this.audit.log(actor,'legal.agreement_template_retired','platform_agreement_template',id,{});
    return {id,status:'RETIRED'};
  }

  async lenderView(actor:AuthUser){
    requireRole(actor,'LENDER');
    const org=await this.pool.query('SELECT id,name,registration_number,ncr_number,contact_email FROM lender_orgs WHERE owner_user_id=$1',[actor.id]);
    if(!org.rowCount)throw new NotFoundException('Complete lender onboarding before signing company agreements.');
    const user=await this.pool.query('SELECT first_name,last_name FROM users WHERE id=$1 AND status=\'ACTIVE\'',[actor.id]);
    const o=org.rows[0], signer=[user.rows[0]?.first_name,user.rows[0]?.last_name].filter(Boolean).join(' ');
    const templates=await this.pool.query(`SELECT t.id,t.agreement_type,t.title,t.version,t.terms,t.legal_approval_ref,t.created_at,
      a.id AS acceptance_id,a.digest,a.signature_name,a.accepted_at,a.rendered_terms AS accepted_terms,
      (SELECT count(*)::int FROM platform_agreement_events e WHERE e.acceptance_id=a.id AND e.event_type='DOWNLOAD') AS downloads
      FROM platform_agreement_templates t LEFT JOIN LATERAL
        (SELECT * FROM platform_agreement_acceptances x WHERE x.template_id=t.id AND x.lender_id=$1 AND NOT EXISTS(SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=x.id AND e.action='WITHDRAW') ORDER BY x.accepted_at DESC LIMIT 1) a ON true
      WHERE t.status='ACTIVE' AND t.audience='LENDER' ORDER BY t.agreement_type`,[o.id]);
    return templates.rows.map(t=>{
      const fields:Record<string,string>={'{{lender.name}}':o.name,'{{lender.registrationNumber}}':o.registration_number||'Not supplied','{{lender.ncrNumber}}':o.ncr_number||'Not supplied','{{lender.contactEmail}}':o.contact_email||'Not supplied','{{signatory.name}}':signer,'{{platform.name}}':'XTRA-CASH (Pty) Ltd','{{effectiveDate}}':new Date().toLocaleDateString('en-ZA',{dateStyle:'long'})};
      let rendered=String(t.terms); for(const [key,value] of Object.entries(fields))rendered=rendered.split(key).join(value);
      if(/\{\{[^}]+\}\}/.test(rendered))throw new BadRequestException('This agreement contains an unknown profile field. Ask the administrator to correct the template.');
      const digest=createHash('sha256').update(JSON.stringify([t.id,t.version,o.id,actor.id,t.title,t.legal_approval_ref,rendered])).digest('hex');
      const accepted=!!t.acceptance_id;
      return {...t,terms:accepted?t.accepted_terms:rendered,partySnapshot:fields,digest:accepted?t.digest:digest,signatory:signer,lenderId:o.id,accepted,accepted_at:accepted?t.accepted_at:null};
    });
  }
  async accept(actor:AuthUser,templateId:string,signature:string,saveProfile:boolean,reviewedDigest:string,initials?:string){
    const validated=validateSignature(signature);
    try { const pdf=await PDFDocument.create(); await pdf.embedPng(Buffer.from(validated.split(',')[1],'base64')); }
    catch { throw new BadRequestException('The signature image could not be read. Draw it again.'); }
    const image=encryptIdentity(validated);
    const authenticatedAt=fresh(actor);requireRole(actor,'LENDER');
    const org=await this.pool.query('SELECT id,name,registration_number,ncr_number,contact_email,owner_user_id FROM lender_orgs WHERE owner_user_id=$1',[actor.id]);
    if(!org.rowCount)throw new NotFoundException('No lender profile is linked to this account.');
    const user=await this.pool.query('SELECT first_name,last_name,status FROM users WHERE id=$1',[actor.id]);
    const signer=[user.rows[0]?.first_name,user.rows[0]?.last_name].filter(Boolean).join(' ');
    if(user.rows[0]?.status!=='ACTIVE'||!signer)throw new ForbiddenException('An active authorised lender representative is required.');
    const found=await this.pool.query(`SELECT * FROM platform_agreement_templates WHERE id=$1 AND status='ACTIVE' AND audience='LENDER'`,[templateId]);
    if(!found.rowCount)throw new NotFoundException('This agreement is no longer active. Refresh the page.');
    const t=found.rows[0],o=org.rows[0];
    const fields:Record<string,string>={'{{lender.name}}':o.name,'{{lender.registrationNumber}}':o.registration_number||'Not supplied','{{lender.ncrNumber}}':o.ncr_number||'Not supplied','{{lender.contactEmail}}':o.contact_email||'Not supplied','{{signatory.name}}':signer,'{{platform.name}}':'XTRA-CASH (Pty) Ltd','{{effectiveDate}}':new Date().toLocaleDateString('en-ZA',{dateStyle:'long'})};
    let rendered=String(t.terms);for(const [key,value] of Object.entries(fields))rendered=rendered.split(key).join(value);
    if(/\{\{[^}]+\}\}/.test(rendered))throw new BadRequestException('This agreement contains an unknown profile field. Ask the administrator to correct the template.');
    const digest=createHash('sha256').update(JSON.stringify([t.id,t.version,o.id,actor.id,t.title,t.legal_approval_ref,rendered])).digest('hex');
    if(digest!==reviewedDigest)throw new BadRequestException('The agreement changed. Refresh and review it again.');
    const existing=await this.pool.query(`SELECT a.id,a.digest,EXISTS(SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW') AS withdrawn FROM platform_agreement_acceptances a WHERE template_id=$1 AND lender_id=$2 AND user_id=$3 ORDER BY accepted_at DESC LIMIT 1`,[templateId,o.id,actor.id]);
    if(existing.rowCount&&existing.rows[0].withdrawn)throw new BadRequestException('This version was withdrawn. Ask the administrator to issue a new version.');
    if(existing.rowCount&&existing.rows[0].digest===digest)return {id:existing.rows[0].id,digest,accepted:true,alreadyAccepted:true};
    const inserted=await this.pool.query(`INSERT INTO platform_agreement_acceptances(template_id,lender_id,user_id,title,agreement_type,version,legal_approval_ref,rendered_terms,party_snapshot,digest,signature_name,authentication_at,image_encrypted,signer_initials)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14) RETURNING id,accepted_at`,[templateId,o.id,actor.id,t.title,t.agreement_type,t.version,t.legal_approval_ref,rendered,JSON.stringify(fields),digest,signer,authenticatedAt,image,initials?.toUpperCase()??null]);
    if(saveProfile) await this.pool.query(`INSERT INTO user_signatures(user_id,image_encrypted) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`,[actor.id,image]);
    await this.audit.log(actor,'legal.agreement_accepted','platform_agreement_acceptance',inserted.rows[0].id,{templateId,lenderId:o.id,version:t.version,digest,consentVersion:'image-e-sign-v1'});
    return {id:inserted.rows[0].id,digest,accepted:true,acceptedAt:inserted.rows[0].accepted_at};
  }
  private async accepted(actor:AuthUser,id:string,admin=false){
    if(admin)requireRole(actor,'ADMIN');else requireRole(actor,'LENDER');
    const result=await this.pool.query(`SELECT a.*,l.name AS lender_name,l.registration_number,l.ncr_number,u.first_name,u.last_name,
      (SELECT reason FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW' LIMIT 1) AS withdrawal_reason
      FROM platform_agreement_acceptances a JOIN lender_orgs l ON l.id=a.lender_id JOIN users u ON u.id=a.user_id WHERE a.id=$1`,[id]);
    if(!result.rowCount)throw new NotFoundException('Signed agreement record not found.');
    const row=result.rows[0];if(!admin&&row.user_id!==actor.id)throw new ForbiddenException();
    const actual=createHash('sha256').update(JSON.stringify([row.template_id,row.version,row.lender_id,row.user_id,row.title,row.legal_approval_ref,row.rendered_terms])).digest('hex');
    if(actual!==row.digest)throw new BadRequestException('Agreement integrity verification failed.');
    return row as Accepted&{lender_name:string;registration_number:string|null;ncr_number:string|null;first_name:string;last_name:string};
  }
  private async pdfBytes(row:Accepted&{lender_name:string;registration_number:string|null;ncr_number:string|null;first_name:string;last_name:string;image_encrypted?:string|null;signer_initials?:string|null}){
    const lines=[row.title,...((row as {withdrawal_reason?:string}).withdrawal_reason?['WITHDRAWN from platform use: '+(row as {withdrawal_reason?:string}).withdrawal_reason]:[]),`${row.agreement_type.replaceAll('_',' ')} · version ${row.version}`,'Agreement ID: '+row.id,'Digest: '+row.digest,'Legal approval reference: '+row.legal_approval_ref,'Accepted: '+new Date(row.accepted_at).toISOString(),'','Parties',`Lender: ${row.party_snapshot['{{lender.name}}']||row.lender_name} · ${row.party_snapshot['{{lender.registrationNumber}}']||row.registration_number||''} · ${row.party_snapshot['{{lender.ncrNumber}}']||row.ncr_number||''}`,`Signatory: ${row.signature_name}`, 'Platform: XTRA-CASH (Pty) Ltd','','Agreement terms',...row.rendered_terms.split('\n'),'','Electronic signing record',`Accepted by ${row.signature_name} through the authenticated XTRA-CASH account at ${new Date(row.accepted_at).toISOString()}.`,`Consent: checkbox-e-sign-v1 · ${row.digest}`];
    await validateContractText(lines);
    const images=row.image_encrypted?[{label:row.signature_name,initials:row.signer_initials,png:Buffer.from(decryptIdentity(row.image_encrypted).split(',')[1],'base64')}]:[];
    const bytes=await makeAgencyPdf(lines,undefined,images);
    return {bytes,name:`${row.title.replace(/[^a-z0-9]+/gi,'-')}-${row.version}-signed.pdf`};
  }
  async pdf(actor:AuthUser,id:string,admin=false,recordDownload=true){
    const row=await this.accepted(actor,id,admin);
    const file=await this.pdfBytes(row);
    if(recordDownload) {
    await this.pool.query(`INSERT INTO platform_agreement_events(acceptance_id,actor_id,event_type,format) VALUES($1,$2,'DOWNLOAD','pdf')`,[id,actor.id]);
    await this.audit.log(actor,'legal.agreement_downloaded','platform_agreement_acceptance',id,{format:'pdf',digest:row.digest});
    }
    return file;
  }
  async share(actor:AuthUser,id:string,recipient:string){
    requireRole(actor,'ADMIN');
    if(!process.env.RESEND_API_KEY||!process.env.NOTIFICATION_FROM_EMAIL)throw new ServiceUnavailableException('Branded email delivery is not configured.');
    const to=parse(z.email().max(254),recipient).toLowerCase();
    const row=await this.accepted(actor,id,true);
    if((row as {withdrawal_reason?:string}).withdrawal_reason)throw new BadRequestException('Withdrawn agreements cannot be sent as active copies.');
    const result=await this.pdfBytes(row);
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'xtra-legal-share/'+randomUUID()},body:JSON.stringify({from:companySender('partners'),to:[to],reply_to:companyAddress('partners'),subject:`Signed agreement — ${row.lender_name} — ${row.title}`,text:`Attached is the signed ${row.title} for ${row.lender_name}. Agreement version ${row.version}; digest ${row.digest}.`,attachments:[{filename:result.name,content:Buffer.from(result.bytes).toString('base64')}]}),signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new ServiceUnavailableException('The agreement email could not be sent. No share was recorded.');
    const sent=await response.json() as {id?:string};if(!sent.id)throw new ServiceUnavailableException('The email provider did not confirm delivery.');
    await this.pool.query(`INSERT INTO platform_agreement_events(acceptance_id,actor_id,event_type,recipient,format) VALUES($1,$2,'SHARED',$3,'pdf')`,[id,actor.id,to]);
    await this.audit.log(actor,'legal.agreement_shared','platform_agreement_acceptance',id,{recipient:to,providerMessageId:sent.id,digest:row.digest});
    return {sent:true,recipient:to,messageId:sent.id};
  }
  async acceptances(actor:AuthUser,lenderId?:string){
    requireRole(actor,'ADMIN');
    return (await this.pool.query(`SELECT a.id,a.lender_id,l.name AS lender_name,a.user_id,u.email,a.title,a.agreement_type,a.version,a.digest,a.signature_name,a.accepted_at,(SELECT reason FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW' LIMIT 1) AS withdrawal_reason,
      (SELECT count(*)::int FROM platform_agreement_events e WHERE e.acceptance_id=a.id AND e.event_type='DOWNLOAD') AS downloads,
      (SELECT count(*)::int FROM platform_agreement_events e WHERE e.acceptance_id=a.id AND e.event_type='SHARED') AS shares
      FROM platform_agreement_acceptances a JOIN lender_orgs l ON l.id=a.lender_id JOIN users u ON u.id=a.user_id
      WHERE ($1::text IS NULL OR a.lender_id=$1) ORDER BY a.accepted_at DESC LIMIT 500`,[lenderId??null])).rows;
  }
  async withdraw(actor:AuthUser,id:string,reason:string){
    if(actor.supportSessionId||!actor.roles.includes('SUPER_ADMIN'))throw new ForbiddenException();
    fresh(actor);
    await this.accepted(actor,id,true);
    const result=await this.pool.query(`INSERT INTO agreement_register_actions(acceptance_id,actor_id,action,status,reason)
      VALUES($1,$2,'WITHDRAW','RECORDED',$3) ON CONFLICT DO NOTHING RETURNING id`,[id,actor.id,reason]);
    if(!result.rowCount)throw new BadRequestException('This agreement is already withdrawn.');
    await this.audit.log(actor,'legal.agreement_withdrawn','platform_agreement_acceptance',id,{reason});
    return {withdrawn:true};
  }
  async renderForAdminShare(actor:AuthUser,id:string,lenderId:string){
    requireRole(actor,'ADMIN');const row=await this.accepted(actor,id,true);
    if(row.lender_id!==lenderId)throw new NotFoundException('Agreement does not belong to this lender.');
    if((row as {withdrawal_reason?:string}).withdrawal_reason)throw new BadRequestException('This agreement has been withdrawn.');
    return this.pdfBytes(row);
  }
  async recordProviderCaseShare(actor:AuthUser,id:string,lenderId:string,recipient:string,providerMessageId:string){
    requireRole(actor,'ADMIN');const row=await this.accepted(actor,id,true);
    if(row.lender_id!==lenderId)throw new NotFoundException('Agreement does not belong to this lender.');
    await this.pool.query(`INSERT INTO platform_agreement_events(acceptance_id,actor_id,event_type,recipient,format) VALUES($1,$2,'SHARED',$3,'pdf')`,[id,actor.id,recipient]);
    await this.audit.log(actor,'legal.agreement_shared_in_provider_case','platform_agreement_acceptance',id,{recipient,providerMessageId,digest:row.digest});
  }
}

@Controller('lender/legal-agreements') @Roles('LENDER')
export class LenderPlatformAgreementsController{
  constructor(private service:PlatformAgreementsService){}
  @Get() list(@CurrentUser() actor:AuthUser){return this.service.lenderView(actor);}
  @Post(':templateId/accept') accept(@CurrentUser() actor:AuthUser,@Param('templateId') id:string,@Body() body:unknown){const input=parse(z.object({accepted:z.literal(true),signature:z.string().max(180000),saveProfile:z.boolean().default(false),initials:z.string().trim().regex(/^[A-Za-z]{1,8}$/).optional(),digest:z.string().regex(/^[0-9a-f]{64}$/)}).strict(),body);return this.service.accept(actor,id,input.signature,input.saveProfile,input.digest,input.initials);}
  @Get('acceptances/:id/preview') @Header('Cache-Control','private, no-store') async preview(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Res() res:Response){
    const file=await this.service.pdf(actor,id,false,false);res.type('application/pdf').setHeader('Content-Disposition','inline; filename="agreement.pdf"').send(Buffer.from(file.bytes));
  }
  @Get('acceptances/:id/pdf') @Header('Cache-Control','private, no-store') async download(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Res() res:Response){const file=await this.service.pdf(actor,id);res.type('application/pdf').setHeader('Content-Disposition',`attachment; filename="${encodeURIComponent(file.name)}"`).send(Buffer.from(file.bytes));}
}

@Controller('admin/legal-agreements') @Roles('ADMIN','SUPER_ADMIN')
export class AdminPlatformAgreementsController{
  constructor(private service:PlatformAgreementsService){}
  @Get('templates') templates(@CurrentUser() actor:AuthUser){return this.service.templates(actor);}
  @Post('templates') create(@CurrentUser() actor:AuthUser,@Body() body:unknown){const input=parse(z.object({agreementType:z.enum(agreementTypes),audience:z.enum(['LENDER','PARTNER']),title:text(200),version:text(40),terms:z.string().trim().min(150).max(22000),legalApprovalRef:text(150),status:z.enum(['DRAFT','ACTIVE']),approved:z.boolean()}).strict(),body);return this.service.createTemplate(actor,input);}
  @Post('templates/:id/activate') activate(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:unknown){const input=parse(z.object({approved:z.literal(true)}).strict(),body);return this.service.activateTemplate(actor,id,input.approved);}
  @Post('templates/:id/retire') retire(@CurrentUser() actor:AuthUser,@Param('id') id:string){return this.service.retireTemplate(actor,id);}
  @Get('acceptances') acceptances(@CurrentUser() actor:AuthUser,@Query('lenderId') lenderId?:string){return this.service.acceptances(actor,lenderId);}
  @Get('acceptances/:id/preview') @Header('Cache-Control','private, no-store') async preview(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Res() res:Response){
    const file=await this.service.pdf(actor,id,true,false);res.type('application/pdf').setHeader('Content-Disposition','inline; filename="agreement.pdf"').send(Buffer.from(file.bytes));
  }
  @Get('acceptances/:id/pdf') @Header('Cache-Control','private, no-store') async download(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Res() res:Response){const file=await this.service.pdf(actor,id,true);res.type('application/pdf').setHeader('Content-Disposition',`attachment; filename="${encodeURIComponent(file.name)}"`).send(Buffer.from(file.bytes));}
  @Post('acceptances/:id/withdraw') withdraw(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:unknown){
    const input=parse(z.object({reason:z.string().trim().min(10).max(1000),confirmed:z.literal(true)}).strict(),body);
    return this.service.withdraw(actor,id,input.reason);
  }
  @Post('acceptances/:id/share') share(@CurrentUser() actor:AuthUser,@Param('id') id:string,@Body() body:unknown){const input=parse(z.object({recipient:z.email().max(254)}).strict(),body);return this.service.share(actor,id,input.recipient);}
}
