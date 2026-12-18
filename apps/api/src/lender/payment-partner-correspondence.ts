import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Headers, Inject, Injectable, NotFoundException, Param, Post, Put, Query, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { convert } from 'html-to-text';
import { PDFDocument } from 'pdf-lib';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { PG_POOL } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import { FILE_STORAGE } from '../integrations/integrations.module';
import type { FileStorage } from '../integrations/storage';
import { PlatformAgreementsService } from './platform-agreements';
import { LenderAgencyContracts } from './agency-contract';
import sharp from 'sharp';
const partnerTransportReady=()=>process.env.PARTNER_INBOX_ENABLED==='true'&&process.env.PARTNER_INBOX_DOMAIN_VERIFIED==='true'&&!!process.env.PARTNER_RESEND_API_KEY;
import { parse } from '../payday/payday.dto';

export const refSchema=z.object({kind:z.enum(['ACCREDITATION','AGREEMENT','LEGAL_ACCEPTANCE','AGENCY']),id:z.string().uuid()}).strict();
type Ref=z.infer<typeof refSchema>;
type FileRecord=Ref & {name:string;version:string;type:string;key?:string;status:string;restricted?:string};
type Envelope={from:string;to:string;cc:string[];subject:string;body:string;replyMessageId:string|null;references:string|null;files:{kind:string;id:string;name:string;version:string;sha256:string;size:number;mime:string}[]};
export const processSchema=z.enum(['ONBOARDING_INTAKE','AGENCY','PROVIDER_AGREEMENTS','KYC','SANDBOX','OPERATIONS','OTHER']);
export const draftSchema=z.object({process:processSchema.default('OTHER'),caseId:z.string().uuid(),purpose:z.string().trim().min(1).max(500),
  contactId:z.string().uuid(),ccIds:z.array(z.string().uuid()).max(10).default([]),refs:z.array(refSchema).max(12).default([]),
  subject:z.string().trim().min(1).max(200).regex(/^[^\r\n\0]+$/),
  body:z.string().trim().min(1).max(12000),replyToId:z.string().uuid().optional(),revision:z.number().int().positive().optional()}).strict();
type Draft=z.infer<typeof draftSchema>;
const cleanName=(s:string)=>s.replace(/[\r\n<>"]/g,' ').trim();
const digest=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const messageIdentifier=(value:unknown)=>typeof value==='string'&&/^<[^<>\s]{1,250}>$/.test(value)?value:null;
const key=(r:Ref)=>r.kind+':'+r.id;
const office=(a:AuthUser)=>{
 if(a.supportSessionId||!a.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN'))throw new ForbiddenException('Administrator access is required.');
};
export function documentRestriction(f:FileRecord):string|undefined {
 if(f.restricted)return f.restricted;
 if(f.status==='REJECTED'||f.status==='SUPERSEDED'||f.status==='WITHDRAWN')return 'This record is rejected, withdrawn or superseded. Choose its current version.';
 if(f.kind!=='ACCREDITATION'&&f.status!=='EXECUTED')return 'The agreement is not fully signed.';
 if(f.kind==='ACCREDITATION'&&(/DIRECTOR_ID|CIPC_DIRECTOR_RECORD|IDENTITY|BANK_CONFIRMATION|BANK_STATEMENT|PROOF_OF_|FICA_|TAX_CLEARANCE/.test(f.type)||
   /(?:passport|certified.id|bank.confirmation|bank.statement|proof.of.(?:residence|address)|payslip|tax.clearance)/i.test(f.name)))
   return 'This document contains identity, tax, address or bank evidence. Use the partner’s secure upload channel.';
 if(f.kind==='ACCREDITATION'&&f.type==='PROVIDER_INTAKE'&&!/brochure|profile|blank|sample/i.test(f.name))
   return 'Completed intake forms may contain identity and banking details. Use secure upload.';
}
export async function attachmentMime(bytes:Buffer):Promise<string>{
 if(bytes.length>5*1024*1024)throw new BadRequestException('Each attachment must be 5 MB or smaller.');
 if(bytes.subarray(0,5).toString()==='%PDF-'){
  try {await PDFDocument.load(bytes);}catch{throw new BadRequestException('The PDF is unreadable or encrypted. Upload a readable copy.');}
  return 'application/pdf';
 }
 const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':
   bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':null;
 if(mime){
  try {const m=await sharp(bytes,{limitInputPixels:40_000_000}).metadata();if(!m.width||!m.height)throw Error();return mime;}
  catch{throw new BadRequestException('This image is unreadable or too large.');}
 }
 throw new BadRequestException('Only PDF, PNG and JPEG attachments are supported.');
}
@Injectable()
export class PartnerMailTransport {
 private nextRequestAt=0;
 private async request(path:string,init:RequestInit={},receiving=false):Promise<any>{
  const token=receiving?process.env.PARTNER_RESEND_RECEIVING_KEY:init.method==='POST'?process.env.PARTNER_RESEND_API_KEY:(process.env.PARTNER_RESEND_READ_KEY||process.env.PARTNER_RESEND_RECEIVING_KEY||process.env.PARTNER_RESEND_API_KEY);
  if(!token)throw new ServiceUnavailableException('Partner mail is not configured.');
  for(let attempt=0;attempt<3;attempt++){
   const start=Math.max(Date.now(),this.nextRequestAt);this.nextRequestAt=start+600;
   if(start>Date.now())await new Promise(r=>setTimeout(r,start-Date.now()));
   const r=await fetch('https://api.resend.com/'+path,{...init,redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...init.headers}});
   if(r.status===429&&attempt<2){await r.arrayBuffer();await new Promise(r=>setTimeout(r,1500));continue;}
   if(!r.ok)throw new ServiceUnavailableException('Mail service unavailable. Check the message status before retrying.');
   return r.json();
  }
  throw new ServiceUnavailableException('Mail service is busy. Refresh correspondence shortly.');
 }
 async send(id:string,e:Envelope,files:{filename:string;content:string;content_type:string}[]){
  return this.request('emails',{method:'POST',headers:{'Idempotency-Key':'payment-partner/'+id},body:JSON.stringify({
   from:e.from,to:[e.to],cc:e.cc,reply_to:e.from.match(/<([^<>]+)>$/)?.[1],subject:e.subject,text:e.body,
   ...(e.replyMessageId?{headers:{'In-Reply-To':e.replyMessageId,References:e.references||e.replyMessageId}}:{}),
   ...(files.length?{attachments:files}:{})})});
 }
 async sent(id:string){if(!/^[a-f0-9-]{36}$/i.test(id))throw new BadRequestException();return this.request('emails/'+id);}
 async received(id:string){if(!/^[a-f0-9-]{36}$/i.test(id))throw new BadRequestException();return this.request('emails/receiving/'+id,{},true);}
 async receivedList(after?:string){return this.request('emails/receiving?limit=100'+(after?'&after='+encodeURIComponent(after):''),{},true);}
}
@Injectable()
export class PaymentPartnerCorrespondence {
 constructor(@Inject(PG_POOL) private pool:Pool,@Inject(FILE_STORAGE) private files:FileStorage,
   private audit:AuditService,private legal:PlatformAgreementsService,private agency:LenderAgencyContracts,private transport:PartnerMailTransport){}
 private async context(a:AuthUser,lenderId:string,caseId:string){
  office(a);
  const {rows}=await this.pool.query(`SELECT c.id,c.lender_id,c.status,p.display_name AS partner_name,p.commercial_status,
    COALESCE(c.provider_reference,c.id) AS reference,l.name AS lender_name,
    pc.inbox_address,pc.inbox_enabled,concat_ws(' ',u.first_name,u.last_name) AS contact_name
    FROM lender_provider_cases c JOIN lender_orgs l ON l.id=c.lender_id
    JOIN service_providers p ON p.id=c.provider_id JOIN users u ON u.id=l.owner_user_id
    LEFT JOIN partner_compliance_cases pc ON pc.lender_id=l.id WHERE c.id=$1 AND l.id=$2`,[caseId,lenderId]);
  if(!rows[0])throw new NotFoundException('This payment partner case does not belong to the lender.');
  return rows[0];
 }
 async options(a:AuthUser,lenderId:string){
  office(a);
  const {rows}=await this.pool.query(`SELECT c.id,p.display_name AS partner_name,COALESCE(c.provider_reference,c.id) AS reference,
    p.contact_name AS suggested_name,p.contact_email AS suggested_email,p.verification_checked_at,
    u.email AS lender_email,pc.inbox_address AS sender,pc.inbox_enabled,concat_ws(' ',u.first_name,u.last_name) AS sender_name,
    COALESCE((SELECT json_agg(json_build_object('id',v.id,'name',v.name,'email',v.email) ORDER BY v.name,v.email)
      FROM payment_partner_contacts v WHERE v.case_id=c.id AND v.active),'[]'::json) AS contacts
    FROM lender_provider_cases c JOIN service_providers p ON p.id=c.provider_id
    JOIN lender_orgs l ON l.id=c.lender_id JOIN users u ON u.id=l.owner_user_id
    LEFT JOIN partner_compliance_cases pc ON pc.lender_id=l.id
    WHERE c.lender_id=$1 AND c.status NOT IN ('CLOSED','DECLINED') AND p.commercial_status<>'SUSPENDED'
    ORDER BY p.display_name,c.created_at DESC`,[lenderId]);
  return rows;
 }
 async verifyContact(a:AuthUser,lenderId:string,caseId:string,input:{name:string;email:string;verified:true}){
  await this.context(a,lenderId,caseId);
  const d=parse(z.object({name:z.string().trim().min(2).max(120).regex(/^[^\r\n<>]+$/),email:z.string().trim().email().max(254),verified:z.literal(true)}).strict(),input);
  const {rows}=await this.pool.query(`INSERT INTO payment_partner_contacts(id,case_id,name,email,verified_by)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(case_id,email) DO UPDATE SET name=excluded.name,active=true,verified_by=excluded.verified_by,verified_at=now() RETURNING id`,
    [randomUUID(),caseId,d.name,d.email.toLowerCase(),a.id]);
  await this.audit.log(a,'payment_partner.contact_verified','lender_provider_case',caseId,{contactId:rows[0].id,email:d.email.toLowerCase()});
  return rows[0];
 }
 async catalog(a:AuthUser,lenderId:string,internal=false):Promise<FileRecord[]>{
  office(a);
  const {rows}=await this.pool.query(`SELECT 'ACCREDITATION' AS kind,id,file_name AS name,version::text,type::text,storage_key AS key,status::text
    FROM accreditation_documents WHERE lender_id=$1
    UNION ALL SELECT 'AGREEMENT',id,COALESCE(original_name,title),version,agreement_type,storage_key,status FROM lender_agreements WHERE lender_id=$1 AND version NOT LIKE 'agency:%' AND version NOT LIKE 'legal:%'
    UNION ALL SELECT 'LEGAL_ACCEPTANCE',p.id,p.title||'-signed.pdf',p.version,p.agreement_type,NULL,
      CASE WHEN EXISTS(SELECT 1 FROM agreement_register_actions x WHERE x.acceptance_id=p.id AND x.action='WITHDRAW') THEN 'WITHDRAWN' ELSE 'EXECUTED' END
      FROM platform_agreement_acceptances p WHERE p.lender_id=$1
    UNION ALL SELECT 'AGENCY',c.id,'Lender agency agreement-signed.pdf',COALESCE(c.snapshot->>'version','Unversioned'),'XTRACASH_AGENCY_SAAS',NULL,
      CASE WHEN EXISTS(SELECT 1 FROM agreement_register_actions x WHERE x.agency_contract_id=c.id AND x.action='WITHDRAW') THEN 'WITHDRAWN'
       WHEN c.superseded_at IS NOT NULL THEN 'SUPERSEDED' WHEN (SELECT count(*) FROM lender_agency_signatures s WHERE s.contract_id=c.id)=2 THEN 'EXECUTED' ELSE 'PARTIALLY_SIGNED' END
      FROM lender_agency_contracts c WHERE c.lender_id=$1`,[lenderId]);
  const rules=await this.pool.query('SELECT source_kind,document_id,reason FROM payment_partner_document_rules WHERE lender_id=$1 AND secure_upload_only',[lenderId]);
  const links=(await this.pool.query(`SELECT d.source_kind,d.document_id,d.case_id,d.process_key,p.display_name AS partner_name
   FROM payment_partner_document_processes d JOIN lender_provider_cases c ON c.id=d.case_id
   JOIN service_providers p ON p.id=c.provider_id WHERE d.lender_id=$1`,[lenderId])).rows;
  return rows.map(r=>{
   const rule=rules.rows.find(x=>x.source_kind===r.kind&&x.document_id===r.id);
   const record={...r,restricted:rule?.reason};
   const restricted=documentRestriction(record);
   return {...record,restricted,processes:links.filter(x=>x.source_kind===r.kind&&x.document_id===r.id),...(!internal?{key:undefined}:{})};
  });
 }
 async assignDocuments(a:AuthUser,lenderId:string,input:{caseId:string;process:z.infer<typeof processSchema>;refs:Ref[]}){
  await this.context(a,lenderId,input.caseId);
  const docs=await this.catalog(a,lenderId);
  if(input.refs.some(r=>!docs.some(d=>key(d)===key(r))))throw new NotFoundException('Choose documents belonging to this lender.');
  await this.pool.query(`INSERT INTO payment_partner_document_processes(lender_id,case_id,source_kind,document_id,process_key,assigned_by)
   SELECT $1,$2,r.kind,r.id,$3,$4 FROM jsonb_to_recordset($5::jsonb) AS r(kind text,id text)
   ON CONFLICT(lender_id,case_id,source_kind,document_id,process_key) DO UPDATE SET assigned_by=excluded.assigned_by,assigned_at=now()`,
   [lenderId,input.caseId,input.process,a.id,JSON.stringify(input.refs)]);
  await this.audit.log(a,'payment_partner.documents_categorised','lender_provider_case',input.caseId,{lenderId,process:input.process,refs:input.refs});
  return {ok:true};
 }
 async restrict(a:AuthUser,lenderId:string,input:Ref & {reason:string}){
  office(a);
  const all=await this.catalog(a,lenderId);
  if(!all.some(f=>key(f)===key(input)))throw new NotFoundException();
  await this.pool.query(`INSERT INTO payment_partner_document_rules(lender_id,source_kind,document_id,reason,updated_by)
   VALUES($1,$2,$3,$4,$5) ON CONFLICT(lender_id,source_kind,document_id)
   DO UPDATE SET secure_upload_only=true,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=now()`,[lenderId,input.kind,input.id,input.reason,a.id]);
  await this.audit.log(a,'payment_partner.document_restricted','lender',lenderId,{kind:input.kind,documentId:input.id,reason:input.reason});
  return {ok:true};
 }
 async history(a:AuthUser,lenderId:string){
  office(a);
  return (await this.pool.query(`SELECT m.*,t.created_at AS thread_created,p.display_name AS partner_name,
   COALESCE(c.provider_reference,c.id) AS case_reference
   FROM payment_partner_messages m JOIN payment_partner_threads t ON t.id=m.thread_id
   JOIN lender_provider_cases c ON c.id=m.case_id JOIN service_providers p ON p.id=c.provider_id
   WHERE m.lender_id=$1 ORDER BY m.created_at DESC LIMIT 200`,[lenderId])).rows;
 }
 private async validateDraft(a:AuthUser,lenderId:string,d:Draft){
  const ctx=await this.context(a,lenderId,d.caseId);
  const contacts=(await this.pool.query('SELECT id,email,name FROM payment_partner_contacts WHERE case_id=$1 AND active',[d.caseId])).rows;
  if(!contacts.some(c=>c.id===d.contactId)||d.ccIds.some(id=>!contacts.some(c=>c.id===id)))throw new BadRequestException('Choose verified contacts linked to this partner case.');
  const catalog=await this.catalog(a,lenderId,true);
  if(new Set(d.refs.map(key)).size!==d.refs.length)throw new BadRequestException('Remove duplicate attachments.');
  for(const ref of d.refs){
   const f=catalog.find(f=>key(f)===key(ref));
   if(!f)throw new NotFoundException('A selected file does not belong to this lender.');
   if(f.restricted)throw new BadRequestException(f.name+': '+f.restricted);
  }
  return {ctx,contacts,catalog};
 }
 async save(a:AuthUser,lenderId:string,input:Draft,id?:string){
  office(a);const d=parse(draftSchema,input);
  await this.validateDraft(a,lenderId,d);
  const cx=await this.pool.connect();
  try{
   await cx.query('BEGIN');
   let row:any;
   if(id){
    row=(await cx.query("SELECT * FROM payment_partner_messages WHERE id=$1 AND lender_id=$2 FOR UPDATE",[id,lenderId])).rows[0];
    if(!row)throw new NotFoundException();
    if(row.status!=='DRAFT'||row.revision!==d.revision||row.case_id!==d.caseId||row.reply_to_id!==(d.replyToId??null))throw new ConflictException('This draft changed. Reopen it before editing.');
   }
   let parent:any;
   if(d.replyToId){
    parent=(await cx.query(`SELECT * FROM payment_partner_messages WHERE id=$1 AND lender_id=$2 AND case_id=$3
     AND status IN ('ACCEPTED','DELIVERED','RECEIVED')`,[d.replyToId,lenderId,d.caseId])).rows[0];
    if(!parent?.internet_message_id)throw new BadRequestException('Refresh the conversation before replying. A confirmed message identifier is required.');
   }
   const thread=row?.thread_id||parent?.thread_id||randomUUID();
   if(!row&&!parent)await cx.query('INSERT INTO payment_partner_threads(id,lender_id,case_id) VALUES($1,$2,$3)',[thread,lenderId,d.caseId]);
   const messageId=id||randomUUID();
   if(!id){
    await cx.query(`INSERT INTO payment_partner_messages(id,thread_id,lender_id,case_id,purpose,subject,body,contact_id,cc_contact_ids,document_refs,reply_to_id,created_by,process_key)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13)`,
      [messageId,thread,lenderId,d.caseId,d.purpose,d.subject,d.body,d.contactId,JSON.stringify(d.ccIds),JSON.stringify(d.refs),d.replyToId??null,a.id,d.process]);
   }else{
    await cx.query(`UPDATE payment_partner_messages SET purpose=$1,subject=$2,body=$3,contact_id=$4,cc_contact_ids=$5::jsonb,
     document_refs=$6::jsonb,revision=revision+1,review_snapshot=NULL,review_digest=NULL,reviewed_revision=NULL,review_file_keys=NULL,process_key=$8,updated_at=now() WHERE id=$7`,
     [d.purpose,d.subject,d.body,d.contactId,JSON.stringify(d.ccIds),JSON.stringify(d.refs),messageId,d.process]);
   }
   await cx.query('COMMIT');
   await this.audit.log(a,'payment_partner.draft_saved','payment_partner_message',messageId,{lenderId,caseId:d.caseId,attachmentIds:d.refs.map(key)});
   return this.message(a,lenderId,messageId);
  }catch(e){await cx.query('ROLLBACK');throw e;}finally{cx.release();}
 }
 async message(a:AuthUser,lenderId:string,id:string){
  office(a);
  const row=(await this.pool.query('SELECT * FROM payment_partner_messages WHERE id=$1 AND lender_id=$2',[id,lenderId])).rows[0];
  if(!row)throw new NotFoundException();return row;
 }
 private async build(a:AuthUser,lenderId:string,row:any,frozen=false){
  const d:Draft={process:row.process_key,caseId:row.case_id,purpose:row.purpose,contactId:row.contact_id,ccIds:row.cc_contact_ids,refs:row.document_refs,subject:row.subject,body:row.body,replyToId:row.reply_to_id??undefined};
  const {ctx,contacts,catalog}=await this.validateDraft(a,lenderId,d);
  if(!ctx.inbox_enabled||!/^[a-z0-9][a-z0-9-]{1,59}@partners\.xtra-cash\.com$/.test(ctx.inbox_address??''))throw new BadRequestException('Enable the lender’s verified partner inbox before sending.');
  if(ctx.commercial_status==='SUSPENDED'||['CLOSED','DECLINED'].includes(ctx.status))throw new BadRequestException('This partner case is unavailable for sending.');
  const blobs:{filename:string;content:string;content_type:string}[]=[],files:Envelope['files']=[];
  let total=0;
  for(const ref of d.refs){
   const f=catalog.find(f=>key(f)===key(ref))!;
   const frozenKey=frozen&&(row.review_file_keys??{})[key(f)];
   const bytes=frozenKey&&['AGENCY','LEGAL_ACCEPTANCE'].includes(f.kind)?await this.files.get(frozenKey):f.kind==='AGENCY'?Buffer.from(await this.agency.download(a,lenderId,f.id,'pdf',false)):
    f.kind==='LEGAL_ACCEPTANCE'?Buffer.from((await this.legal.renderForAdminShare(a,f.id,lenderId)).bytes):
    f.key?await this.files.get(f.key):null;
   if(!bytes)throw new BadRequestException('The attachment has no stored file.');
   const mime=await attachmentMime(bytes);
   total+=bytes.length;if(total>15*1024*1024)throw new BadRequestException('The attachments exceed 15 MB. Send a smaller selection.');
   const ext=mime==='application/pdf'?'.pdf':mime==='image/png'?'.png':'.jpg';
   const name=cleanName(f.name).replace(/[\/\\]/g,'-').slice(0,160);
   const filename=name.toLowerCase().endsWith(ext)?name:name+ext;
   files.push({kind:f.kind,id:f.id,name:filename,version:f.version,sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,mime});
   blobs.push({filename,content:bytes.toString('base64'),content_type:mime});
  }
  let replyMessageId:string|null=null,references:string|null=null;
  if(row.reply_to_id){
   const parent=await this.message(a,lenderId,row.reply_to_id);
   if(parent.case_id!==row.case_id||parent.thread_id!==row.thread_id||!parent.internet_message_id)throw new BadRequestException('Reply scope or message identifier changed.');
   replyMessageId=parent.internet_message_id;references=replyMessageId;
  }
  const e:Envelope={from:cleanName(ctx.contact_name||ctx.lender_name)+' <'+ctx.inbox_address+'>',to:contacts.find(c=>c.id===d.contactId)!.email,
   cc:[...new Set(d.ccIds.filter(id=>id!==d.contactId).map(id=>contacts.find(c=>c.id===id)!.email))].sort(),
   subject:d.subject,body:d.body,replyMessageId,references,files};
  return {envelope:e,blobs,context:{lender:ctx.lender_name,partner:ctx.partner_name,reference:ctx.reference,process:row.process_key}};
 }
 async review(a:AuthUser,lenderId:string,id:string,revision:number){
  const row=await this.message(a,lenderId,id);
  if(row.status!=='DRAFT'||row.revision!==revision)throw new ConflictException('Reopen the latest draft.');
  const {envelope,context,blobs}=await this.build(a,lenderId,row),hash=digest(envelope);
  const frozenKeys:Record<string,string>={};
  for(let i=0;i<envelope.files.length;i++){const f=envelope.files[i]!;if(['AGENCY','LEGAL_ACCEPTANCE'].includes(f.kind))frozenKeys[f.kind+':'+f.id]=await this.files.put(Buffer.from(blobs[i]!.content,'base64'),f.name);}
  const result=await this.pool.query(`UPDATE payment_partner_messages SET review_snapshot=$1::jsonb,review_digest=$2,reviewed_revision=revision,review_file_keys=$6::jsonb
   WHERE id=$3 AND lender_id=$4 AND revision=$5 AND status='DRAFT' RETURNING id`,[JSON.stringify(envelope),hash,id,lenderId,revision,JSON.stringify(frozenKeys)]);
  if(!result.rows.length)throw new ConflictException('The draft changed while preparing the review.');
  await this.audit.log(a,'payment_partner.draft_reviewed','payment_partner_message',id,{lenderId,revision,digest:hash});
  return {id,revision,digest:hash,envelope,context};
 }
 async send(a:AuthUser,lenderId:string,id:string,input:{revision:number;digest:string;confirmed:true}){
  office(a);
  const row=await this.message(a,lenderId,id);
  if(row.status!=='DRAFT')return {id,status:row.status,duplicate:true};
  if(row.revision!==input.revision||row.reviewed_revision!==row.revision||row.review_digest!==input.digest)throw new ConflictException('Review the latest draft before sending.');
  if(!partnerTransportReady())throw new ServiceUnavailableException('Partner email sending is not configured.');
  const {envelope,blobs}=await this.build(a,lenderId,row,true);
  if(digest(envelope)!==input.digest)throw new ConflictException('Recipients or attachments changed. Review again.');
  const claim=await this.pool.query(`UPDATE payment_partner_messages SET status='SENDING',sent_by=$1,updated_at=now()
   WHERE id=$2 AND lender_id=$3 AND status='DRAFT' AND revision=$4 AND review_digest=$5 RETURNING id`,[a.id,id,lenderId,input.revision,input.digest]);
  if(!claim.rows.length)return {id,status:(await this.message(a,lenderId,id)).status,duplicate:true};
  // No automated retry after an uncertain send. The same draft can only be claimed once.
  await this.audit.log(a,'payment_partner.send_requested','payment_partner_message',id,{lenderId,caseId:row.case_id,digest:input.digest});
  let sent:any;
  try{sent=await this.transport.send(id,envelope,blobs);if(!sent?.id)throw Error('Missing delivery identifier');}
  catch{
   await this.pool.query("UPDATE payment_partner_messages SET status='DELIVERY_UNCONFIRMED',updated_at=now() WHERE id=$1",[id]);
   await this.audit.log(a,'payment_partner.delivery_unconfirmed','payment_partner_message',id,{lenderId});
   return {id,status:'DELIVERY_UNCONFIRMED'};
  }
  // Persist acceptance before any enrichment, to avoid duplicate sends after a refresh.
  await this.pool.query("UPDATE payment_partner_messages SET status='ACCEPTED',provider_email_id=$1,sent_at=now(),updated_at=now() WHERE id=$2",[sent.id,id]);
  await this.audit.log(a,'payment_partner.email_accepted','payment_partner_message',id,{lenderId,providerEmailId:sent.id,attachments:envelope.files.map(f=>({id:f.id,name:f.name,version:f.version,sha256:f.sha256})),to:envelope.to,cc:envelope.cc});
  await this.syncSent(a,lenderId,id).catch(()=>undefined);
  return {id,status:(await this.message(a,lenderId,id)).status};
 }
 async syncSent(a:AuthUser,lenderId:string,id:string){
  const row=await this.message(a,lenderId,id);
  if(!row.provider_email_id)return {status:row.status};
  const data=await this.transport.sent(row.provider_email_id);
  const states:Record<string,string>={delivered:'DELIVERED',bounced:'BOUNCED',complained:'COMPLAINED',failed:'FAILED',sent:'ACCEPTED'};
  const next=states[data.last_event]??row.status;
  await this.pool.query(`UPDATE payment_partner_messages SET status=CASE WHEN status IN ('BOUNCED','COMPLAINED') OR (status='DELIVERED' AND $1='ACCEPTED') THEN status ELSE $1 END,
   internet_message_id=COALESCE($2,internet_message_id),updated_at=now() WHERE id=$3`,[next,messageIdentifier(data.message_id),id]);
  await this.audit.log(a,'payment_partner.delivery_checked','payment_partner_message',id,{status:next,providerEmailId:row.provider_email_id});
  return {status:next};
 }
 async deliveryEvent(input:unknown){
  const p=z.object({type:z.string(),created_at:z.string().optional(),data:z.object({email_id:z.string().uuid(),message_id:z.string().optional()})}).safeParse(input);
  if(!p.success)return;
  const states:Record<string,string>={'email.sent':'ACCEPTED','email.delivered':'DELIVERED','email.bounced':'BOUNCED','email.complained':'COMPLAINED','email.failed':'FAILED'};
  const next=states[p.data.type];if(!next)return;
  const at=p.data.created_at?new Date(p.data.created_at):new Date();
  if(!Number.isFinite(at.getTime()))return;
  const updated=await this.pool.query(`UPDATE payment_partner_messages SET status=$1,provider_event_at=$2,internet_message_id=COALESCE($4,internet_message_id),updated_at=now()
   WHERE provider_email_id=$3 AND (provider_event_at IS NULL OR provider_event_at<$2)
   AND NOT(status IN ('BOUNCED','COMPLAINED') AND $1 IN ('DELIVERED','ACCEPTED'))
   AND NOT(status='DELIVERED' AND $1='ACCEPTED') RETURNING id`,[next,at,p.data.data.email_id,messageIdentifier(p.data.data.message_id)]);
  for(const row of updated.rows)await this.audit.log(null,'payment_partner.delivery_event','payment_partner_message',row.id,{status:next,providerEmailId:p.data.data.email_id});
 }
 async process(){
  const actor={id:'system:partner-correspondence',roles:['ADMIN']} as AuthUser;
  const started=Date.now();
  const lenders=(await this.pool.query("SELECT DISTINCT lender_id FROM payment_partner_messages WHERE created_at>now()-interval '30 days' LIMIT 10")).rows;
  for(const l of lenders){
   if(Date.now()-started>45000)break;
   const messages=(await this.pool.query("SELECT id FROM payment_partner_messages WHERE lender_id=$1 AND provider_email_id IS NOT NULL AND direction='OUTBOUND' AND status IN ('ACCEPTED','SENDING') ORDER BY updated_at LIMIT 5",[l.lender_id])).rows;
   for(const m of messages)await this.syncSent(actor,l.lender_id,m.id).catch(()=>undefined);
   await this.syncReplies(actor,l.lender_id).catch(()=>undefined);
  }
  await this.pool.query("UPDATE payment_partner_messages SET status='DELIVERY_UNCONFIRMED',updated_at=now() WHERE status='SENDING' AND updated_at<now()-interval '10 minutes'");
  return {ok:true};
 }
 async syncReplies(a:AuthUser,lenderId:string){
  office(a);
  const options=await this.options(a,lenderId);
  let imported=0,after:string|undefined;
  for(let page=0;page<3;page++){
   const data=await this.transport.receivedList(after);
   for(const meta of data.data??[]){
    const emailId=meta.id;
    if(!emailId||!(meta.to??[]).some((v:string)=>options.some(c=>c.sender===v.toLowerCase())))continue;
    if((await this.pool.query('SELECT id FROM payment_partner_messages WHERE provider_email_id=$1',[emailId])).rows.length)continue;
    const msg=await this.transport.received(emailId);
    const headers:Record<string,string>={};
    for(const [name,value] of Object.entries(msg.headers??{}))if(typeof value==='string')headers[name.toLowerCase()]=value;
    const refs=(headers['in-reply-to']??'')+' '+(headers.references??'');
    const ids=refs.match(/<[^<>\s]{1,250}>/g)??[];
    if(!ids.length)continue;
    const sender=String(msg.from??'').match(/(?:^|<)([^<>\s]+@[^<>\s]+)(?:>|$)/)?.[1]?.toLowerCase();
    if(!sender)continue;
    const parent=(await this.pool.query(`SELECT m.* FROM payment_partner_messages m
      JOIN payment_partner_contacts v ON v.case_id=m.case_id AND lower(v.email)=$3 AND v.active
      JOIN partner_compliance_cases pc ON pc.lender_id=m.lender_id AND pc.inbox_enabled
      WHERE m.lender_id=$1 AND m.internet_message_id=ANY($2::text[]) AND pc.inbox_address=ANY($4::text[])
      ORDER BY m.created_at DESC LIMIT 1`,[lenderId,ids,sender,(msg.to??[]).map((v:string)=>v.toLowerCase())])).rows[0];
    if(!parent)continue;
    const subject=cleanName(String(msg.subject??'(No subject)')).slice(0,200);
    const body=typeof msg.text==='string'?msg.text.slice(0,30000):convert(String(msg.html??'').slice(0,150000),{wordwrap:false}).slice(0,30000);
    const attachments=(msg.attachments??[]).map((f:any)=>({name:cleanName(String(f.filename??'Attachment')),size:f.size??null,version:'Received',secureUploadOnly:true})).slice(0,50);
    const snapshot={from:sender,to:msg.to,cc:msg.cc??[],subject,body,files:attachments};
    const result=await this.pool.query(`INSERT INTO payment_partner_messages(id,thread_id,lender_id,case_id,direction,status,subject,body,
     provider_email_id,internet_message_id,reply_to_id,review_snapshot,process_key) VALUES($1,$2,$3,$4,'INBOUND','RECEIVED',$5,$6,$7,$8,$9,$10::jsonb,$11)
     ON CONFLICT(provider_email_id) DO NOTHING RETURNING id`,[randomUUID(),parent.thread_id,lenderId,parent.case_id,subject,body,emailId,messageIdentifier(msg.message_id),parent.id,JSON.stringify(snapshot),parent.process_key]);
    if(result.rows.length){imported++;await this.audit.log(a,'payment_partner.reply_received','payment_partner_message',result.rows[0].id,{lenderId,caseId:parent.case_id,providerEmailId:emailId});}
   }
   if(!data.has_more||!data.data?.length)break;
   after=data.data[data.data.length-1].id;
  }
  return {imported};
 }
}
@Controller('admin/lenders/:lenderId/payment-partner-mail')
@Roles('ADMIN','SUPER_ADMIN')
export class PaymentPartnerCorrespondenceController {
 constructor(private service:PaymentPartnerCorrespondence){}
 @Get('options') @Header('Cache-Control','private, no-store')
 options(@CurrentUser() a:AuthUser,@Param('lenderId') l:string){return this.service.options(a,l);}
 @Get('documents') @Header('Cache-Control','private, no-store')
 docs(@CurrentUser() a:AuthUser,@Param('lenderId') l:string){return this.service.catalog(a,l);}
 @Get() @Header('Cache-Control','private, no-store')
 history(@CurrentUser() a:AuthUser,@Param('lenderId') l:string){return this.service.history(a,l);}
 @Post('contacts')
 contact(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Body() b:unknown){
  const d=parse(z.object({caseId:z.string().uuid(),name:z.string(),email:z.string(),verified:z.literal(true)}).strict(),b);
  return this.service.verifyContact(a,l,d.caseId,{name:d.name,email:d.email,verified:d.verified});
 }
 @Post('documents/restrict')
 restrict(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Body() b:unknown){
  return this.service.restrict(a,l,parse(refSchema.extend({reason:z.string().trim().min(3).max(300)}),b));
 }
 @Post('documents/categorise')
 categorise(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Body() b:unknown){
  return this.service.assignDocuments(a,l,parse(z.object({caseId:z.string().uuid(),process:processSchema,refs:z.array(refSchema).min(1).max(100)}).strict(),b));
 }
 @Post('drafts') create(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Body() b:unknown){return this.service.save(a,l,parse(draftSchema,b));}
 @Put('drafts/:id') save(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Param('id') id:string,@Body() b:unknown){return this.service.save(a,l,parse(draftSchema,b),id);}
 @Post(':id/review') review(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Param('id') id:string,@Body() b:unknown){
  return this.service.review(a,l,id,parse(z.object({revision:z.number().int().positive()}).strict(),b).revision);
 }
 @Post(':id/send') @Throttle({default:{limit:10,ttl:60000}})
 send(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Param('id') id:string,@Body() b:unknown){
  return this.service.send(a,l,id,parse(z.object({revision:z.number().int().positive(),digest:z.string().regex(/^[a-f0-9]{64}$/),confirmed:z.literal(true)}).strict(),b));
 }
 @Post(':id/status') status(@CurrentUser() a:AuthUser,@Param('lenderId') l:string,@Param('id') id:string){return this.service.syncSent(a,l,id);}
 @Post('sync') @Throttle({default:{limit:4,ttl:60000}})
 async sync(@CurrentUser() a:AuthUser,@Param('lenderId') l:string){
  const h=await this.service.history(a,l);
  for(const m of h.filter(m=>m.direction==='OUTBOUND'&&m.provider_email_id&&!['BOUNCED','COMPLAINED'].includes(m.status)).slice(0,20))await this.service.syncSent(a,l,m.id);
  return this.service.syncReplies(a,l);
 }
}

@Controller('payment-partner-mail')
export class PaymentPartnerMailJobsController {
 constructor(private service:PaymentPartnerCorrespondence){}
 @Public() @Get('process')
 async process(@Headers('authorization') auth=''){
  const wanted=Buffer.from('Bearer '+(process.env.CRON_SECRET||'')),given=Buffer.from(auth);
  if(!process.env.CRON_SECRET||wanted.length!==given.length||!timingSafeEqual(wanted,given))throw new ForbiddenException();
  return this.service.process();
 }
}
