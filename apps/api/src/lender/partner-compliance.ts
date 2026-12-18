import { PaymentPartnerCorrespondence } from './payment-partner-correspondence';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Headers, HttpCode, Injectable, NotFoundException, Param, Post, Put, Req, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { convert } from 'html-to-text';
import { formatPartnerEmail } from './partner-email-format';
import { CurrentUser, Public, Roles, type AuthUser } from '../common/auth';
import { InjectDb } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import type { Db, DbOrTx } from '../db/client';
import { lenderOrgs, users } from '../db/schema';
import { eq } from 'drizzle-orm';
import { makeAgencyPdf, makeAgencyDocx, validateContractText } from './agency-exports';
import { Res } from '@nestjs/common';
import type { Response } from 'express';
import { encryptIdentity, decryptIdentity } from '../auth/identity-crypto';

const keys = ['COMPANY_INTAKE','PROVISIONAL_APPROVAL','PRIMARY_CONTACT_CHECK','DIRECTOR_CHECK','NCR_PROOF','STEP3_ISSUED','STEP3_SIGNED','STEP3_RETURNED','STEP3_ACCEPTED','SANDBOX_FORM','SANDBOX_API_ACCESS','SANDBOX_TESTS','ENTITY_ROLES_CONFIRMED','LENDER_ACCOUNT_APPROVED','PAYMENT_SERVICES_APPROVED','OPERATOR_REVIEW'] as const;
const states = ['NOT_STARTED','REQUESTED','SUBMITTED','CONFIRMED','DECLINED','NOT_REQUIRED'] as const;
const reference = z.string().trim().min(3).max(150).regex(/^[a-zA-Z0-9 ._:/-]+$/);
const taskInput = z.object({ key:z.string().refine(k=>keys.includes(k as typeof keys[number]) || /^PERSON_[A-F0-9]{32}$/.test(k)), status:z.enum(states), evidence:reference.optional(), assignee:z.string().trim().max(100).regex(/^[a-zA-Z .'-]*$/).optional() }).strict();
const memberInput = z.object({email:z.string().email().max(254),access:z.enum(['VIEWER','EDITOR'])}).strict();
const personInput = z.object({ name:z.string().trim().min(2).max(100).regex(/^[a-zA-Z .'-]+$/), role:z.enum(['PRIMARY_CONTACT','DIRECTOR','OTHER']), email:z.string().email().max(254) }).strict();
const caseInput = z.object({ reference }).strict();
const reviewInput = z.object({summary:z.string().trim().min(10).max(1000),verified:z.literal(true)}).strict();
const inboxInput = z.object({ optInReference:reference.optional(), authorised:z.literal(true).optional(), providerAcceptanceReference:reference.optional(),
 address:z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,59}@partners\.xtra-cash\.com$/).optional() }).strict();
const draftInput = z.object({ to:z.string().email().max(254), subject:z.string().trim().min(3).max(160), body:z.string().trim().min(3).max(4000), replyToId:z.string().uuid().optional() }).strict();
const parse = <T>(schema:z.ZodType<T>, value:unknown):T => {
 const r=schema.safeParse(value); if(!r.success) throw new BadRequestException('Check the selected values and references.'); return r.data;
};
const clean = (s:string) => !s.includes('://') && !/www[.]|\b\d{4,}\b|[\u0000-\u0008\u000b\u000c\u000e-\u001f]|liveness|one.time|verification code|password|bank account|identity number|id number|biometric/i.test(s);
const domain = () => 'partners.xtra-cash.com';
// Copies are explicitly scoped to named compliance cases. Never copy private handoffs.
export function correspondenceCopy(key:string) {
 const address=process.env.PARTNER_CORRESPONDENCE_COPY_EMAIL?.trim().toLowerCase();
 const keys=(process.env.PARTNER_CORRESPONDENCE_COPY_CASE_KEYS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 return address && z.string().email().safeParse(address).success && keys.includes(key.toLowerCase()) ? address : null;
}
export function partnerTransportReady() {
 return process.env.PARTNER_INBOX_ENABLED === 'true' && process.env.PARTNER_RESEND_API_KEY && process.env.PARTNER_RESEND_RECEIVING_KEY &&
  process.env.PARTNER_RESEND_WEBHOOK_SECRET && process.env.PARTNER_INBOX_DOMAIN_VERIFIED === 'true';
}
function portal(name:'VERIFLOW'|'CLICK2PAY') {
 try {
  const u=new URL(process.env[name+'_PORTAL_URL'] ?? '');
  const hosts=(process.env[name+'_PORTAL_HOSTS'] ?? '').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  return u.protocol==='https:' && !u.username && !u.password && !u.search && !u.hash && hosts.includes(u.hostname.toLowerCase()) ? u.toString() : null;
 } catch { return null; }
}
type Case = { id:string; entity_key:string; lender_id:string|null; provider_reference:string|null; tasks:Record<string,{status:string;evidence?:string;assignee?:string;personRole?:string;userId?:string;by:string;at:string}>; inbox_address:string|null; inbox_enabled:boolean; inbox_opt_in_ref:string|null; inbox_provider_ref:string|null; office_copy_email:string|null };
@Injectable()
export class PartnerCompliance {
 constructor(@InjectDb() private db:Db, private audit:AuditService, private partnerMail:PaymentPartnerCorrespondence) {}
 private async access(actor:AuthUser, key:string, tx:DbOrTx=this.db) {
  if(actor.supportSessionId) throw new ForbiddenException('Use your own account for partner compliance.');
  const office=actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN');
  if(key==='PLATFORM') { if(!office) throw new ForbiddenException(); return {name:'XTRA-CASH',id:null}; }
  if(!/^[a-f0-9-]{36}$/i.test(key)) throw new NotFoundException();
  const [org]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,key));
  if(!org || (!org.agencyOnboarding && !office && org.ownerUserId!==actor.id && !(await tx.execute(sql`SELECT 1 FROM partner_compliance_cases WHERE lender_id=${key}`)).rows.length)) throw new NotFoundException();
  const member=office || org.ownerUserId===actor.id ? true : !!(await tx.execute(sql`SELECT 1 FROM partner_inbox_members m
   JOIN partner_compliance_cases c ON c.id=m.case_id WHERE c.lender_id=${org.id} AND m.user_id=${actor.id}`)).rows.length;
  if(!member) throw new NotFoundException();
  return {name:org.name,id:org.id};
 }
 private office(actor:AuthUser) {
  if(actor.supportSessionId || !actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')) throw new ForbiddenException();
 }
 async officeInboxes(actor:AuthUser) {
  this.office(actor);
  return (await this.db.execute(sql`SELECT c.entity_key AS key,l.name,c.inbox_address AS address
   FROM partner_compliance_cases c JOIN lender_orgs l ON l.id=c.lender_id
   WHERE c.inbox_enabled=true ORDER BY l.name`)).rows;
 }

 async forwardingRules(actor:AuthUser,key:string) {
  this.office(actor);const org=await this.access(actor,key);
  if(!org.id)throw new NotFoundException();
  const owner=(await this.db.execute<{email:string}>(sql`SELECT u.email FROM lender_orgs l JOIN users u ON u.id=l.owner_user_id WHERE l.id=${org.id}`)).rows[0];
  const records=(await this.db.execute(sql`SELECT m.id AS message_id,r.id AS rule_id,r.active,f.status
   FROM partner_correspondence m JOIN partner_compliance_cases c ON c.id=m.case_id
   LEFT JOIN partner_email_forward_rules r ON r.message_id=m.id
   LEFT JOIN partner_email_forwards f ON f.message_id=m.id WHERE c.entity_key=${key}
   AND (r.id IS NOT NULL OR f.message_id IS NOT NULL)`)).rows;
  return {email:owner?.email??null,records};
 }

 async authorizeForward(actor:AuthUser,key:string,id:string,input:unknown) {
  this.office(actor);
  const d=parse(z.object({confirmed:z.literal(true),future:z.boolean(),original:z.boolean().default(false)}).strict(),input);
  await this.access(actor,key);
  if(!z.string().uuid().safeParse(id).success)throw new NotFoundException();
  const row=(await this.db.execute<{id:string;case_id:string;thread_ref:string|null}>(sql`SELECT m.id,m.case_id,m.thread_ref
   FROM partner_correspondence m JOIN partner_compliance_cases c ON c.id=m.case_id
   WHERE m.id=${id} AND c.entity_key=${key} AND c.inbox_enabled=true AND m.direction='INBOUND'`)).rows[0];
  if(!row)throw new NotFoundException();
  if(d.future && !row.thread_ref)throw new BadRequestException('This message has no thread identifier. Forward it once only.');
  if(d.original) {
   if(d.future)throw new BadRequestException('Original messages can only be forwarded individually.');
   const original=await this.originalForLinkedLender(key,id);
   return this.forwardContent(actor,key,id,{subject:original.subject,body:original.text??'',held:false},null,original.html??undefined);
  }
  const content=await this.readInbound(actor,key,id);
  if(content.held || content.privateMessage)throw new BadRequestException('Use Forward original to send this message to the linked lender only.');
  let ruleId:string|null=null;
  if(d.future) {
   const rule=(await this.db.execute<{id:string}>(sql`INSERT INTO partner_email_forward_rules(id,case_id,message_id,root_message_id,authorized_by)
    VALUES(${randomUUID()},${row.case_id},${id},${row.thread_ref!},${actor.id})
    ON CONFLICT(case_id,root_message_id) DO UPDATE SET active=true,authorized_by=excluded.authorized_by RETURNING id`)).rows[0];
   ruleId=rule!.id;
   await this.audit.log(actor,'partner.forward_rule_authorized','partner_message',id,{ruleId});
  }
  const prior=(await this.db.execute<{status:string}>(sql`SELECT status FROM partner_email_forwards WHERE message_id=${id}`)).rows[0];
  if(prior)return {accepted:prior.status==='ACCEPTED_BY_PROVIDER',alreadyAttempted:true};
  return this.forwardContent(actor,key,id,content,ruleId);
 }

 async sendInboxLink(actor:AuthUser,key:string,id:string,input:unknown) {
  this.office(actor);
  parse(z.object({confirmed:z.literal(true)}).strict(),input);
  await this.access(actor,key);
  if(!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(key).success) throw new NotFoundException();
  return this.db.transaction(async tx=>{
   const row=(await tx.execute<{user_id:string;email:string}>(sql`
    SELECT u.id AS user_id,u.email FROM partner_correspondence m
    JOIN partner_compliance_cases c ON c.id=m.case_id
    JOIN lender_orgs l ON l.id=c.lender_id JOIN users u ON u.id=l.owner_user_id
    WHERE m.id=${id} AND c.entity_key=${key} AND c.inbox_enabled=true
      AND m.direction='INBOUND' AND u.status='ACTIVE' FOR UPDATE OF m`)).rows[0];
   if(!row?.email || !z.string().email().safeParse(row.email).success)
    throw new BadRequestException('The linked lender profile needs a valid email address.');
   const recent=(await tx.execute(sql`SELECT id FROM activity_notifications WHERE user_id=${row.user_id}
    AND event_key LIKE ${'partner-inbox-link:'+id+':%'} AND created_at>now()-interval '15 minutes' LIMIT 1`)).rows[0];
   if(recent) throw new BadRequestException('A secure inbox link was requested recently. Check delivery before sending again.');
   const notice=(await tx.execute<{id:string}>(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
    VALUES(${row.user_id},${'partner-inbox-link:'+id+':'+randomUUID()},'New partner inbox message',
     'Sign in to your XTRA-CASH partner inbox to read the message and open any available provider action.',
     ${'/lender/inbox?case='+key+'&message='+id},'Open partner inbox','Lender') RETURNING id`)).rows[0]!;
   await this.audit.log(actor,'partner.secure_inbox_link_requested','partner_message',id,{notificationId:notice.id},tx);
   return {queued:true};
  });
 }

 async revokeForward(actor:AuthUser,key:string,id:string) {
  this.office(actor);await this.access(actor,key);
  if(!z.string().uuid().safeParse(id).success)throw new NotFoundException();
  const updated=await this.db.execute(sql`UPDATE partner_email_forward_rules r SET active=false
   FROM partner_compliance_cases c WHERE r.case_id=c.id AND c.entity_key=${key} AND r.id=${id} RETURNING r.id`);
  if(!updated.rows.length)throw new NotFoundException();
  await this.audit.log(actor,'partner.forward_rule_revoked','partner_forward_rule',id,{});
  return {revoked:true};
 }

 // Raw content stays server-side and is sent only to the linked lender's account.
 private async originalForLinkedLender(key:string,id:string) {
  if(!partnerTransportReady())throw new ServiceUnavailableException('Partner mail is unavailable.');
  const row=(await this.db.execute<{provider_event_id:string;sender:string;inbox_address:string}>(sql`
   SELECT m.provider_event_id,m.sender,c.inbox_address FROM partner_correspondence m
   JOIN partner_compliance_cases c ON c.id=m.case_id
   WHERE m.id=${id} AND c.entity_key=${key} AND c.inbox_enabled=true AND m.direction='INBOUND'`)).rows[0];
  if(!row || !z.string().uuid().safeParse(row.provider_event_id).success)throw new NotFoundException();
  const allowed=(process.env.PARTNER_PROVIDER_RECIPIENTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(row.sender!=='noreply@veriflowportal.co.za' && !allowed.includes(row.sender))throw new BadRequestException('Sender is not an approved provider.');
  const response=await fetch('https://api.resend.com/emails/receiving/'+row.provider_event_id+'?html_format=cid',{
   headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_RECEIVING_KEY},redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new ServiceUnavailableException('Original email is unavailable.');
  const parsed=z.object({from:z.string(),to:z.array(z.string()),subject:z.string().optional(),
   text:z.string().nullable().optional(),html:z.string().nullable().optional()}).safeParse(await response.json());
  if(!parsed.success)throw new ServiceUnavailableException('Original email is unavailable.');
  const address=(v:string)=>v.match(/(?:^|<)([^<>\s]+@[^<>\s]+)(?:>|$)/)?.[1]?.toLowerCase();
  if(address(parsed.data.from)!==row.sender || !parsed.data.to.some(v=>address(v)===row.inbox_address))
   throw new ForbiddenException();
  if(!parsed.data.html && !parsed.data.text)throw new BadRequestException('The original message has no readable body.');
  return {...parsed.data,subject:(parsed.data.subject??'Provider email').replace(/[\r\n]/g,' ').slice(0,150)};
 }

 private async forwardContent(actor:AuthUser,key:string,id:string,content:{subject:string;body:string;held:boolean;privateMessage?:boolean},ruleId:string|null,originalHtml?:string) {
  if(content.held || content.privateMessage || !partnerTransportReady())throw new BadRequestException('Private messages cannot be forwarded.');
  const row=(await this.db.execute<{email:string;inbox_address:string}>(sql`SELECT u.email,c.inbox_address
   FROM partner_correspondence m JOIN partner_compliance_cases c ON c.id=m.case_id
   JOIN lender_orgs l ON l.id=c.lender_id JOIN users u ON u.id=l.owner_user_id
   WHERE m.id=${id} AND c.entity_key=${key} AND c.inbox_enabled=true AND u.status='ACTIVE'`)).rows[0];
  if(!row?.email || !z.string().email().safeParse(row.email).success)throw new BadRequestException('The lender profile has no valid email.');
  const claim=await this.db.execute(sql`INSERT INTO partner_email_forwards(message_id,rule_id,authorized_by,recipient,status)
   VALUES(${id},${ruleId},${actor.id},${row.email},'SENDING') ON CONFLICT(message_id) DO NOTHING RETURNING message_id`);
  if(!claim.rows.length)throw new BadRequestException('This message has already been forwarded or attempted. Check its delivery record.');
  let accepted=false;
  try {
   const res=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'partner-forward-'+id},
    body:JSON.stringify({from:'XTRA-CASH Partner Inbox <'+row.inbox_address+'>',to:[row.email],
     subject:'Fwd: '+content.subject.replace(/[\r\n]/g,' ').slice(0,150),text:originalHtml?content.body:'Forwarded from your XTRA-CASH partner inbox.\n\n'+content.body,...(originalHtml?{html:originalHtml}:{})})});
   accepted=res.ok;
  } catch { /* An uncertain delivery must be reviewed before retrying. */ }
  await this.db.execute(sql`UPDATE partner_email_forwards SET status=${accepted?'ACCEPTED_BY_PROVIDER':'DELIVERY_UNCONFIRMED'},updated_at=now() WHERE message_id=${id}`);
  await this.audit.log(actor,'partner.email_forwarded','partner_message',id,{accepted,ruleId});
  return {accepted};
 }
 private async ensure(actor:AuthUser,key:string,tx:DbOrTx) {
  const org=await this.access(actor,key,tx);
  await tx.execute(sql`INSERT INTO partner_compliance_cases(id,entity_key,lender_id) VALUES(${randomUUID()},${key},${org.id}) ON CONFLICT(entity_key) DO NOTHING`);
  const c=(await tx.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE entity_key=${key} FOR UPDATE`)).rows[0]!;
  return c;
 }
 async read(actor:AuthUser,key:string) {
  const org=await this.access(actor,key);
  const c=(await this.db.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE entity_key=${key}`)).rows[0];
  const messages=c ? (await this.db.execute(sql`SELECT id,direction,sender,recipient,subject,CASE WHEN direction='INBOUND' AND status<>'REVIEWED' THEN '' ELSE body END AS body,thread_ref,status,created_at,sent_at
    FROM partner_correspondence WHERE case_id=${c.id} ORDER BY created_at DESC LIMIT 100`)).rows : [];
  const owner=org.id ? (await this.db.select({owner:lenderOrgs.ownerUserId}).from(lenderOrgs).where(eq(lenderOrgs.id,org.id)))[0]?.owner : null;
  const membership=c ? (await this.db.execute<{access:string}>(sql`SELECT access FROM partner_inbox_members WHERE case_id=${c.id} AND user_id=${actor.id}`)).rows[0] : null;
  const office=actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN');
  if(owner!==actor.id && !office && membership) {
   return {entity:org.name,key,inboxOnly:true,canManageMembers:false,canDraft:membership.access==='EDITOR',
    members:[],case:c?{inbox_address:c.inbox_address,inbox_enabled:c.inbox_enabled,tasks:{},provider_reference:null}:null,
    messages,keys:[],states:[],portals:{veriflow:null,click2pay:null},
    transportReady:false,reviewReady:false,agencySigned:false,livePayments:false};
  }
  const t=c?.tasks ?? {};
  const confirmed=(k:string)=>t[k]?.status==='CONFIRMED';
  const signed=key==='PLATFORM' || !!(await this.db.execute(sql`SELECT 1 FROM lender_agency_contracts c
   WHERE c.lender_id=${key} AND c.superseded_at IS NULL AND
   (SELECT count(*) FROM lender_agency_signatures s WHERE s.contract_id=c.id)=2 LIMIT 1`)).rows.length;
  const people=Object.entries(t).filter(([k])=>k.startsWith('PERSON_')).map(([,v])=>v);
  const peopleComplete=people.some(p=>p.personRole==='PRIMARY_CONTACT') &&
   (t.DIRECTOR_CHECK?.status==='NOT_REQUIRED'||people.some(p=>p.personRole==='DIRECTOR')) && people.every(p=>p.status==='CONFIRMED');
  const required=['COMPANY_INTAKE','PROVISIONAL_APPROVAL','PRIMARY_CONTACT_CHECK','DIRECTOR_CHECK','NCR_PROOF',
   'STEP3_ISSUED','STEP3_SIGNED','STEP3_RETURNED','STEP3_ACCEPTED','ENTITY_ROLES_CONFIRMED','OPERATOR_REVIEW',
   ...(key==='PLATFORM'?[]:['LENDER_ACCOUNT_APPROVED','PAYMENT_SERVICES_APPROVED'])];
  const ready=signed && peopleComplete && !!c?.provider_reference && required.every(k=>confirmed(k) || (['DIRECTOR_CHECK','NCR_PROOF'].includes(k) && t[k]?.status==='NOT_REQUIRED'));
  const members=c && owner===actor.id ? (await this.db.execute(sql`SELECT m.user_id,m.access,u.email FROM partner_inbox_members m JOIN users u ON u.id=m.user_id WHERE m.case_id=${c.id}`)).rows : [];
  return { entity:org.name, key, inboxOnly:false, canManageMembers:owner===actor.id, canDraft:!!actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')||owner===actor.id||membership?.access==='EDITOR',
   members, case:c ?? null, messages, keys:[...keys,...Object.keys(t).filter(k=>k.startsWith('PERSON_'))], states, portals:{veriflow:portal('VERIFLOW'),click2pay:portal('CLICK2PAY')},
   transportReady:!!partnerTransportReady(), reviewReady:ready, agencySigned:signed, livePayments:false };
 }
 async cover(actor:AuthUser,key:string,format:string) {
  if(format!=='pdf' && format!=='docx') throw new NotFoundException();
  const org=await this.access(actor,key);
  const office=actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN');
  if(org.id && !office && !(await this.db.select({owner:lenderOrgs.ownerUserId}).from(lenderOrgs).where(eq(lenderOrgs.id,org.id))).some(x=>x.owner===actor.id))
   throw new ForbiddenException();
  const row=org.id ? (await this.db.execute<{png:Buffer}>(sql`SELECT v.png FROM lender_logo_versions v JOIN lender_orgs l
    ON l.active_logo_version=v.id AND l.id=v.lender_id WHERE l.id=${org.id}`)).rows[0] : undefined;
  const lines=['Provider document cover sheet',org.name,'Prepared by XTRA-CASH on behalf of the named entity.',
   'This cover sheet does not alter or replace any official provider, NCR or bank form.'];
  await validateContractText(lines);
  const brand={name:org.name,logo:row?Buffer.from(row.png):undefined};
  return format==='pdf' ? makeAgencyPdf(lines,brand) : makeAgencyDocx(lines,brand);
 }
 async mine(actor:AuthUser) {
  if(actor.supportSessionId) throw new ForbiddenException();
  await this.notifyInbox(actor.id);
  return (await this.db.execute(sql`SELECT DISTINCT l.id,l.name FROM lender_orgs l
   LEFT JOIN partner_compliance_cases c ON c.lender_id=l.id LEFT JOIN partner_inbox_members m ON m.case_id=c.id
   WHERE (l.agency_onboarding OR c.inbox_enabled) AND (l.owner_user_id=${actor.id} OR m.user_id=${actor.id})`)).rows;
 }
 // Metadata-only notifications also cover messages received before notifications were enabled.
 private async notifyInbox(userId?:string,caseId?:string) {
  await this.db.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
   SELECT DISTINCT recipient.user_id,'partner-inbox:'||m.id,'New partner email',
    'A new message is waiting in your XTRA-CASH partner inbox.',
    '/app/partner-inbox?case='||c.lender_id||'&message='||m.id,'Read email','Lender'
   FROM partner_correspondence m JOIN partner_compliance_cases c ON c.id=m.case_id
   JOIN lender_orgs l ON l.id=c.lender_id
   JOIN LATERAL (SELECT l.owner_user_id AS user_id UNION SELECT p.user_id FROM partner_inbox_members p WHERE p.case_id=c.id) recipient ON true
   JOIN users u ON u.id=recipient.user_id AND u.status='ACTIVE'
   WHERE c.inbox_enabled=true AND m.direction='INBOUND'
    AND (${userId??null}::text IS NULL OR recipient.user_id=${userId??null})
    AND (${caseId??null}::text IS NULL OR c.id=${caseId??null})
   ON CONFLICT(user_id,event_key) DO NOTHING`);
 }

 async syncInbox(actor:AuthUser,key:string) {
  const org=await this.access(actor,key);
  if(!org.id || !partnerTransportReady())throw new ServiceUnavailableException('Partner inbox is unavailable.');
  const c=(await this.db.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE entity_key=${key} AND inbox_enabled=true`)).rows[0];
  if(!c?.inbox_address)throw new NotFoundException('Partner inbox is not enabled.');
  return this.syncCase(c);
 }

 async syncEnabledInboxes() {
  if(!partnerTransportReady())return {configured:false};
  const cases=(await this.db.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE inbox_enabled=true AND inbox_address IS NOT NULL`)).rows;
  let imported=0, failed=0;
  for(let i=0;i<cases.length;i+=3) {
   const results=await Promise.allSettled(cases.slice(i,i+3).map(c=>this.syncCase(c)));
   for(const r of results)if(r.status==='fulfilled')imported+=r.value.imported;else failed++;
  }
  return {configured:true,imported,failed};
 }

 private async syncCase(c:Case) {
  if(!c.inbox_address)return {imported:0};
  let after='';
  let imported=0;
  for(let page=0;page<5;page++) {
   const query=new URLSearchParams({to:c.inbox_address,limit:'100',...(after?{after}:{})});
   let response:Awaited<ReturnType<typeof fetch>>;
   try {
    response=await fetch('https://api.resend.com/emails/receiving?'+query,{headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_RECEIVING_KEY,'User-Agent':'XTRA-CASH/1.0'},redirect:'error',signal:AbortSignal.timeout(8000)});
   } catch {throw new ServiceUnavailableException('Could not refresh the inbox. Try again.');}
   if(!response.ok)throw new ServiceUnavailableException('Could not refresh the inbox. Check the receiving integration.');
   const parsed=z.object({has_more:z.boolean(),data:z.array(z.object({id:z.string().uuid(),to:z.array(z.string()),from:z.string(),subject:z.string().nullable().optional(),message_id:z.string().nullable().optional()}))}).safeParse(await response.json());
   if(!parsed.success)throw new ServiceUnavailableException('The mail provider returned an unexpected response.');
   for(const m of parsed.data.data) {
    if(!m.to.some(v=>v.trim().toLowerCase()===c.inbox_address))continue;
    const sender=m.from.match(/(?:^|<)([^<>\s]+@[^<>\s]+)(?:>|$)/)?.[1]?.toLowerCase();
    const thread=m.message_id && /^<[a-zA-Z0-9._+@-]{3,240}>$/.test(m.message_id)?m.message_id:null;
    const raw=m.subject??'';
    const subject=raw && !/https?:|\b\d{4,}\b|liveness|one.time|verification code|password|biometric|bank account|identity number|id number/i.test(raw)
      ?raw.replace(/[\r\n]/g,' ').slice(0,200):'Private or untitled message';
    const inserted=await this.db.execute(sql`INSERT INTO partner_correspondence(id,case_id,direction,provider_event_id,sender,subject,body,status,thread_ref)
     VALUES(${randomUUID()},${c.id},'INBOUND',${m.id},${sender??null},${subject},'','QUARANTINED',${thread})
     ON CONFLICT(provider_event_id) DO NOTHING RETURNING id`);
    imported+=inserted.rows.length;
   }
   if(!parsed.data.has_more || !parsed.data.data.length)break;
   after=parsed.data.data[parsed.data.data.length-1]!.id;
  }
  await this.notifyInbox(undefined,c.id);
  await this.acknowledgeInbox(c);
  await this.processForwardRules(c);
  return {imported};
 }

 private async acknowledgeInbox(c:Case) {
  if(!c.inbox_enabled || !c.inbox_address || !partnerTransportReady())return;
  const messages=(await this.db.execute<{id:string;sender:string;provider_event_id:string}>(sql`SELECT m.id,m.sender,m.provider_event_id FROM partner_correspondence m
   LEFT JOIN partner_email_acknowledgements a ON a.message_id=m.id
   WHERE m.case_id=${c.id} AND m.direction='INBOUND' AND m.created_at>now()-interval '7 days'
    AND a.message_id IS NULL AND m.sender IS NOT NULL ORDER BY m.created_at DESC LIMIT 25`)).rows;
  for(const m of messages) {
   if(!z.string().email().safeParse(m.sender).success || m.sender===c.inbox_address ||
      !z.string().uuid().safeParse(m.provider_event_id).success)continue;
   let automated=false;
   try {
    const response=await fetch('https://api.resend.com/emails/receiving/'+m.provider_event_id,{headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_RECEIVING_KEY},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok)continue;
    const data=z.object({headers:z.record(z.string(),z.string()).nullable().optional()}).safeParse(await response.json());
    if(!data.success)continue;
    const headers=Object.fromEntries(Object.entries(data.data.headers??{}).map(([k,v])=>[k.toLowerCase(),v.toLowerCase()]));
    automated=!!(headers['auto-submitted']&&headers['auto-submitted']!=='no')||!!headers['list-id']||!!headers['x-auto-response-suppress'];
   } catch {continue;}
   const claim=await this.db.execute(sql`INSERT INTO partner_email_acknowledgements(message_id,status)
    VALUES(${m.id},${automated?'SKIPPED_AUTOMATED':'SENDING'}) ON CONFLICT(message_id) DO NOTHING RETURNING message_id`);
   if(!claim.rows.length)continue;
   if(automated)continue;
   let accepted=false;
   try {
    const res=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
     headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'partner-ack-'+m.id},
     body:JSON.stringify({from:'XTRA-CASH Partnerships <'+c.inbox_address+'>',reply_to:c.inbox_address,to:[m.sender],headers:{'Auto-Submitted':'auto-replied'},
      subject:'XTRA-CASH partnership correspondence received',
      text:'Thank you for contacting XTRA-CASH Partnerships. We have received your message and will review it. Please continue the conversation using this partner email address.'})});
    accepted=res.ok;
   } catch { /* Do not resend automatically when delivery is uncertain. */ }
   await this.db.execute(sql`UPDATE partner_email_acknowledgements SET status=${accepted?'ACCEPTED_BY_PROVIDER':'DELIVERY_UNCONFIRMED'},updated_at=now() WHERE message_id=${m.id}`);
   await this.audit.log(null,'partner.acknowledgement','partner_message',m.id,{accepted});
  }
 }

 private async processForwardRules(c:Case) {
  const rules=(await this.db.execute<{id:string;root_message_id:string;authorized_by:string;sender:string}>(sql`
   SELECT r.id,r.root_message_id,r.authorized_by,m.sender FROM partner_email_forward_rules r
   JOIN partner_correspondence m ON m.id=r.message_id
   WHERE r.case_id=${c.id} AND r.active=true`)).rows;
  if(!rules.length)return;
  const allowed=(process.env.PARTNER_PROVIDER_RECIPIENTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  const pending=(await this.db.execute<{id:string;sender:string;provider_event_id:string}>(sql`SELECT m.id,m.sender,m.provider_event_id
   FROM partner_correspondence m LEFT JOIN partner_email_forwards f ON f.message_id=m.id
   WHERE m.case_id=${c.id} AND m.direction='INBOUND' AND f.message_id IS NULL
    AND m.created_at>now()-interval '7 days' ORDER BY m.created_at DESC LIMIT 50`)).rows;
  for(const m of pending) {
   if(!allowed.includes(m.sender) || !z.string().uuid().safeParse(m.provider_event_id).success)continue;
   const possible=rules.filter(r=>r.sender===m.sender);
   if(!possible.length)continue;
   try {
    const res=await fetch('https://api.resend.com/emails/receiving/'+m.provider_event_id,{headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_RECEIVING_KEY},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!res.ok)continue;
    const data=z.object({headers:z.record(z.string(),z.string()).nullable().optional()}).safeParse(await res.json());
    if(!data.success)continue;
    const refs=Object.entries(data.data.headers??{}).filter(([k])=>['in-reply-to','references'].includes(k.toLowerCase())).map(([,v])=>v).join(' ');
    const referenceIds=new Set<string>(refs.match(/<[^<>\s]+>/g) ?? []);
    const rule=possible.find(r=>referenceIds.has(r.root_message_id));
    if(!rule)continue;
    const user=await this.db.query.users.findFirst({where:eq(users.id,rule.authorized_by)});
    if(!user || user.status!=='ACTIVE'||!user.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN'))continue;
    const actor:AuthUser={id:user.id,email:user.email,roles:user.roles};
    const content=await this.readInbound(actor,c.entity_key,m.id);
    if(!content.held && !content.privateMessage)await this.forwardContent(actor,c.entity_key,m.id,content,rule.id);
   } catch { /* Leave unmatched or unavailable messages for manual review. */ }
  }
 }

 async replyToInbound(actor:AuthUser,key:string,id:string,input:unknown) {
  const d=parse(z.object({body:z.string().trim().min(3).max(4000),subject:z.string().trim().min(3).max(160)}).strict(),input);
  if(!clean(d.body)||!clean(d.subject)) throw new BadRequestException('Remove links and verification codes.');
  const org=await this.access(actor,key);
  if(!org.id) throw new ForbiddenException();
  const c=(await this.db.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE entity_key=${key}`)).rows[0];
  const owner=(await this.db.select({id:lenderOrgs.ownerUserId}).from(lenderOrgs).where(eq(lenderOrgs.id,org.id)))[0]?.id;
  if(!c?.inbox_enabled || (owner!==actor.id && !(await this.db.execute(sql`SELECT 1 FROM partner_inbox_members WHERE case_id=${c.id} AND user_id=${actor.id} AND access='EDITOR'`)).rows.length))
   throw new ForbiddenException('Your inbox access is read only.');
  const content=await this.readInbound(actor,key,id);
  if(content.held || content.privateMessage) throw new BadRequestException('Handle private verification messages through the provider.');
  const parent=(await this.db.execute<{sender:string}>(sql`SELECT sender FROM partner_correspondence WHERE id=${id} AND case_id=${c.id} AND direction='INBOUND'`)).rows[0];
  const allowed=(process.env.PARTNER_PROVIDER_RECIPIENTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(!parent?.sender || !allowed.includes(parent.sender)) throw new BadRequestException('This sender is not an approved provider recipient.');
  const messageId=randomUUID();
  await this.db.execute(sql`INSERT INTO partner_correspondence(id,case_id,direction,recipient,subject,body,thread_ref,status,created_by)
   VALUES(${messageId},${c.id},'DRAFT',${parent.sender},${d.subject},${d.body},${id},'PENDING_REVIEW',${actor.id})`);
  return this.send(actor,key,messageId,true);
 }
 async member(actor:AuthUser,key:string,input:unknown,remove=false) {
  if(actor.supportSessionId || !actor.authenticatedAt || Math.floor(Date.now()/1000)-actor.authenticatedAt>300 || !actor.sessionId)
   throw new ForbiddenException('Sign in again before changing inbox access.');
  const d=parse(memberInput,input);
  return this.db.transaction(async tx=>{
   const org=await this.access(actor,key,tx);
   if(!org.id) throw new ForbiddenException();
   const [l]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,org.id)).for('update');
   if(l?.ownerUserId!==actor.id) throw new ForbiddenException('Only the lender owner can grant inbox access.');
   const c=await this.ensure(actor,key,tx);
   const [u]=await tx.select().from(users).where(eq(users.email,d.email.toLowerCase()));
   if(!u || u.status!=='ACTIVE' || u.id===actor.id) throw new BadRequestException('Choose another active registered account.');
   if(remove) await tx.execute(sql`DELETE FROM partner_inbox_members WHERE case_id=${c.id} AND user_id=${u.id}`);
   else await tx.execute(sql`INSERT INTO partner_inbox_members(case_id,user_id,access,granted_by) VALUES(${c.id},${u.id},${d.access},${actor.id})
    ON CONFLICT(case_id,user_id) DO UPDATE SET access=excluded.access,granted_by=excluded.granted_by`);
   await this.audit.log(actor,remove?'partner.member_revoked':'partner.member_granted','partner_case',c.id,{userId:u.id,access:d.access},tx);
   return {saved:true};
  });
 }
 async updateReference(actor:AuthUser,key:string,input:unknown) {
  this.office(actor); const data=parse(caseInput,input);
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   const duplicate=(await tx.execute(sql`SELECT 1 FROM partner_compliance_cases WHERE provider_reference=${data.reference} AND id<>${c.id}`)).rows.length;
   if(duplicate) throw new BadRequestException('This provider reference belongs to another entity.');
   if(c.provider_reference && c.provider_reference!==data.reference) throw new BadRequestException('Create a new review before changing an established provider case.');
   await tx.execute(sql`UPDATE partner_compliance_cases SET provider_reference=${data.reference},updated_at=now() WHERE id=${c.id}`);
   await this.audit.log(actor,'partner.case_reference','partner_case',c.id,{entity:key},tx);
   return {saved:true};
  });
 }
 async task(actor:AuthUser,key:string,input:unknown) {
  this.office(actor); const d=parse(taskInput,input);
  if(d.status==='NOT_REQUIRED' && !['DIRECTOR_CHECK','NCR_PROOF'].includes(d.key)) throw new BadRequestException('This step requires explicit confirmation.');
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   if(d.key.startsWith('PERSON_') && !c.tasks[d.key]) throw new NotFoundException();
   if(d.key.startsWith('PERSON_') && d.assignee && d.assignee!==c.tasks[d.key]?.assignee) throw new BadRequestException('Named verification identity cannot be changed.');
   const evidence=d.evidence??(d.status==='NOT_STARTED'?undefined:'XC-REVIEW-'+randomUUID());
   const tasks={...c.tasks,[d.key]:{...c.tasks[d.key],status:d.status,evidence,assignee:d.assignee??c.tasks[d.key]?.assignee,by:actor.id,at:new Date().toISOString()}};
   await tx.execute(sql`UPDATE partner_compliance_cases SET tasks=${JSON.stringify(tasks)}::jsonb,updated_at=now() WHERE id=${c.id}`);
   if(d.key.startsWith('PERSON_') && d.status==='CONFIRMED') await tx.execute(sql`UPDATE partner_verification_handoffs SET encrypted_url=NULL WHERE case_id=${c.id} AND task_key=${d.key} AND opened_at IS NULL`);
   await this.audit.log(actor,'partner.task_reviewed','partner_case',c.id,{key:d.key,status:d.status,evidence},tx);
   return {saved:true};
  });
 }
 async addPerson(actor:AuthUser,key:string,input:unknown) {
  this.office(actor); const d=parse(personInput,input);
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   const [user]=await tx.select().from(users).where(eq(users.email,d.email.toLowerCase()));
   if(!user || user.status!=='ACTIVE') throw new BadRequestException('Choose an active XTRA-CASH account for this person.');
   const taskKey='PERSON_'+randomUUID().replace(/-/g,'').toUpperCase();
   const tasks={...c.tasks,[taskKey]:{status:'REQUESTED',assignee:d.name,personRole:d.role,userId:user.id,by:actor.id,at:new Date().toISOString()}};
   await tx.execute(sql`UPDATE partner_compliance_cases SET tasks=${JSON.stringify(tasks)}::jsonb,updated_at=now() WHERE id=${c.id}`);
   await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
    VALUES(${user.id},${'partner-check:'+taskKey},'Personal verification requested',
     'Check your own email for the provider verification request. Do not share verification links or codes.',
     '/app/profile','Open profile','Account')`);
   await this.audit.log(actor,'partner.person_assigned','partner_case',c.id,{taskKey,role:d.role,userId:user.id},tx);
   return {key:taskKey};
  });
 }
 async handoff(actor:AuthUser,key:string,input:unknown) {
  this.office(actor);
  const d=parse(z.object({taskKey:z.string().regex(/^PERSON_[A-F0-9]{32}$/),url:z.string().url().max(2048)}).strict(),input);
  let url:URL;
  try { url=new URL(d.url); } catch { throw new BadRequestException('Enter a valid provider link.'); }
  const hosts=(process.env.VERIFLOW_PORTAL_HOSTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(url.protocol!=='https:'||url.username||url.password||url.port||!hosts.includes(url.hostname.toLowerCase()))
   throw new BadRequestException('Use an approved VeriFlow HTTPS host.');
  if(!process.env.IDENTITY_ENCRYPTION_KEY || process.env.IDENTITY_ENCRYPTION_KEY.length<32)
   throw new ServiceUnavailableException('Configure the document encryption key before sending verification links.');
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx), person=c.tasks[d.taskKey];
   if(!person?.userId || person.status==='CONFIRMED') throw new BadRequestException('Select an outstanding named verification.');
   await tx.execute(sql`UPDATE partner_verification_handoffs SET encrypted_url=NULL WHERE case_id=${c.id} AND task_key=${d.taskKey} AND opened_at IS NULL`);
   const id=randomUUID();
   await tx.execute(sql`INSERT INTO partner_verification_handoffs(id,case_id,task_key,user_id,encrypted_url,expires_at,created_by)
    VALUES(${id},${c.id},${d.taskKey},${person.userId},${encryptIdentity(d.url)},now()+interval '24 hours',${actor.id})`);
   await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
    VALUES(${person.userId},${'partner-handoff:'+id},'Private verification link ready',
     'Sign in to open your personal verification link. It expires in 24 hours.',
     '/app/partner-verification','Open verification','Account')`);
   await this.audit.log(actor,'partner.handoff_created','partner_case',c.id,{taskKey:d.taskKey,handoffId:id},tx);
   return {created:true};
  });
 }
 async myHandoffs(actor:AuthUser) {
  if(actor.supportSessionId) throw new ForbiddenException();
  return (await this.db.execute(sql`SELECT h.id,h.expires_at FROM partner_verification_handoffs h
   WHERE h.user_id=${actor.id} AND h.encrypted_url IS NOT NULL AND h.expires_at>now() ORDER BY h.created_at DESC`)).rows;
 }
 async openHandoff(actor:AuthUser,id:string) {
  if(actor.supportSessionId||!actor.sessionId||!actor.authenticatedAt||Math.floor(Date.now()/1000)-actor.authenticatedAt>300)
   throw new ForbiddenException('Sign in again to open your private verification.');
  if(!z.string().uuid().safeParse(id).success) throw new NotFoundException();
  return this.db.transaction(async tx=>{
   const row=(await tx.execute<{encrypted_url:string;case_id:string}>(sql`SELECT encrypted_url,case_id FROM partner_verification_handoffs
    WHERE id=${id} AND user_id=${actor.id} AND encrypted_url IS NOT NULL AND expires_at>now() FOR UPDATE`)).rows[0];
   if(!row) throw new NotFoundException('This verification link has expired or was already opened.');
   const url=decryptIdentity(row.encrypted_url);
   const target=new URL(url),hosts=(process.env.VERIFLOW_PORTAL_HOSTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
   if(target.protocol!=='https:'||target.username||target.password||target.port||!hosts.includes(target.hostname.toLowerCase())) throw new BadRequestException('This provider link is no longer approved.');
   await tx.execute(sql`UPDATE partner_verification_handoffs SET encrypted_url=NULL,opened_at=now() WHERE id=${id}`);
   await this.audit.log(actor,'partner.handoff_opened','partner_case',row.case_id,{handoffId:id},tx);
   return {url};
  });
 }
 async enableInbox(actor:AuthUser,key:string,input:unknown) {
  this.office(actor); const d=parse(inboxInput,input);
  if(key==='PLATFORM') throw new BadRequestException('Partner inboxes are for lender entities.');
  if(!d.authorised && !d.optInReference) throw new BadRequestException('Confirm lender authorisation first.');
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx), org=await this.access(actor,key,tx);
   if(!partnerTransportReady()) throw new ServiceUnavailableException('Verify the partner domain and configure the mail transport first.');
   const slug=org.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
   if(!slug) throw new BadRequestException('A valid lender name is required.');
   const requested=d.address || null;
   if(c.inbox_address && requested && c.inbox_address!==requested) throw new BadRequestException('The existing partner address must be retained.');
   const address=c.inbox_address || requested || slug+'@'+domain();
   const duplicate=(await tx.execute(sql`SELECT 1 FROM partner_compliance_cases WHERE inbox_address=${address} AND id<>${c.id}`)).rows.length;
   if(duplicate) throw new BadRequestException('This partner address is already allocated.');
   await tx.execute(sql`UPDATE partner_compliance_cases SET inbox_address=${address},inbox_opt_in_ref=${d.optInReference??'XC-OPTIN-'+randomUUID()},
    inbox_provider_ref=${d.providerAcceptanceReference??null},inbox_enabled=true,updated_at=now() WHERE id=${c.id}`);
   await this.audit.log(actor,'partner.inbox_enabled','partner_case',c.id,{address},tx); return {address};
  });
 }
 async disableInbox(actor:AuthUser,key:string) {
  this.office(actor); return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   await tx.execute(sql`UPDATE partner_compliance_cases SET inbox_enabled=false,updated_at=now() WHERE id=${c.id}`);
   await this.audit.log(actor,'partner.inbox_disabled','partner_case',c.id,{},tx); return {saved:true};
  });
 }
 async setOfficeCopy(actor:AuthUser,key:string,input:unknown) {
  this.office(actor);
  if(key==='PLATFORM') throw new BadRequestException('Select a lender case.');
  const d=parse(z.object({email:z.string().trim().toLowerCase().email().max(254)}).strict(),input);
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   await tx.execute(sql`UPDATE partner_compliance_cases SET office_copy_email=${d.email},updated_at=now() WHERE id=${c.id}`);
   await this.audit.log(actor,'partner.office_copy_configured','partner_case',c.id,{},tx);
   return {saved:true};
  });
 }
 // Read a single provider message on demand. The signed event and case membership
 // determine access; message bodies and attachments are never copied into the database.
 async readInbound(actor:AuthUser,key:string,id:string):Promise<{held:boolean;subject:string;body:string;privateMessage?:boolean;links:string[];linkLabels?:string[]}> {
  if(!z.string().uuid().safeParse(id).success || !partnerTransportReady()) throw new NotFoundException();
  const org=await this.access(actor,key);
  if(!org.id) throw new NotFoundException();
  const row=(await this.db.execute<{provider_event_id:string;sender:string;inbox_address:string}>(sql`
   SELECT m.provider_event_id,m.sender,c.inbox_address FROM partner_correspondence m
   JOIN partner_compliance_cases c ON c.id=m.case_id
   WHERE m.id=${id} AND c.entity_key=${key} AND c.inbox_enabled=true
   AND m.direction='INBOUND' AND m.status IN ('QUARANTINED','REVIEWED')`)).rows[0];
  if(!row?.sender || !row.inbox_address || !z.string().uuid().safeParse(row.provider_event_id).success) throw new NotFoundException();
  let response:Awaited<ReturnType<typeof fetch>>;
  try {
   response=await fetch('https://api.resend.com/emails/receiving/'+row.provider_event_id+'?html_format=cid',{
    headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_RECEIVING_KEY},redirect:'error',signal:AbortSignal.timeout(8000)});
  } catch { throw new ServiceUnavailableException('Email is temporarily unavailable. Try again.'); }
  if(!response.ok) throw new ServiceUnavailableException('Email is temporarily unavailable. Try again.');
  const parsed=z.object({from:z.string(),to:z.array(z.string()),subject:z.string().optional(),text:z.string().nullable().optional(),html:z.string().nullable().optional()})
   .safeParse(await response.json());
  if(!parsed.success) throw new ServiceUnavailableException('Email content is unavailable.');
  const data=parsed.data;
  const address=(v:string)=>v.match(/(?:^|<)([^<>\s]+@[^<>\s]+)(?:>|$)/)?.[1]?.toLowerCase();
  if(address(data.from)!==row.sender || !data.to.some(v=>address(v)===row.inbox_address)) throw new ForbiddenException();
  const subject=(data.subject??'Email').replace(/[\r\n]/g,' ').slice(0,200);
  const body=(data.text || (data.html ? convert(data.html.slice(0,200000),{
   wordwrap:false,selectors:[{selector:'a',options:{ignoreHref:true}},{selector:'img',format:'skip'}]
  }) : '')).slice(0,30000);
  const sensitive=/liveness|one.time|verification code|password|sign.in|biometric|security code|authentication code|bank account|identity number|id number/i;
  await this.db.execute(sql`INSERT INTO partner_message_reads(message_id,user_id) VALUES(${id},${actor.id})
   ON CONFLICT(message_id,user_id) DO UPDATE SET read_at=now()`);
  await this.audit.log(actor,'partner.inbound_read','partner_message',id,{});
  if(row.sender==='noreply@veriflowportal.co.za' || sensitive.test(subject+' '+body)) {
   // Verification messages belong to the lender inbox. Office access alone
   // must never expose their links or codes.
   const authorized=(await this.db.execute(sql`SELECT 1 FROM lender_orgs l
     JOIN partner_compliance_cases c ON c.lender_id=l.id
     WHERE c.entity_key=${key} AND (l.owner_user_id=${actor.id} OR EXISTS
       (SELECT 1 FROM partner_inbox_members m WHERE m.case_id=c.id AND m.user_id=${actor.id}))`)).rows.length>0;
   if(!authorized) return {held:true,subject:'Private verification message',body:'',links:[]};
   const hosts=new Set(['veriflowportal.co.za','internalapi.veriflowportal.co.za',...(process.env.VERIFLOW_PORTAL_HOSTS??'').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean)]);
   const formatted=formatPartnerEmail(data.text,data.html,hosts);
   return {held:false,privateMessage:true,subject,...formatted};
  }
  return {held:false,subject,...formatPartnerEmail(data.text,data.html,new Set())};
 }
 async previewInbound(actor:AuthUser,key:string,id:string) {
  this.office(actor);
  if(!z.string().uuid().safeParse(id).success || !partnerTransportReady()) throw new NotFoundException();
  const c=(await this.db.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE entity_key=${key}`)).rows[0];
  await this.access(actor,key);
  if(!c || !c.inbox_enabled) throw new NotFoundException();
  const m=(await this.db.execute<{provider_event_id:string;sender:string|null}>(sql`SELECT provider_event_id,sender
   FROM partner_correspondence WHERE id=${id} AND case_id=${c.id} AND direction='INBOUND' AND status IN ('QUARANTINED','REVIEWED')`)).rows[0];
  if(!m || !m.sender || !z.string().uuid().safeParse(m.provider_event_id).success) throw new NotFoundException();
  const allowed=(process.env.PARTNER_PROVIDER_RECIPIENTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(!allowed.includes(m.sender)) throw new BadRequestException('Sender is not on the approved provider list.');
  const response=await fetch('https://api.resend.com/emails/receiving/'+m.provider_event_id,{
   headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_RECEIVING_KEY},redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new ServiceUnavailableException('Provider message is unavailable.');
  const data=z.object({from:z.string(),to:z.array(z.string()),text:z.string().nullable().optional()}).safeParse(await response.json());
  if(!data.success || !data.data.to.some(x=>x.toLowerCase()===c.inbox_address)) throw new BadRequestException('Message recipient does not match the case.');
  const sender=data.data.from.match(/(?:^|<)([^<>\s]+@[^<>\s]+)(?:>|$)/)?.[1]?.toLowerCase();
  if(sender!==m.sender) throw new BadRequestException('Message sender does not match the recorded event.');
  const text=data.data.text??'';
  if(/liveness|one.time|verification code|password|sign.in|bank account|identity number|id number|biometric/i.test(text))
   return {held:true,preview:'Sensitive message held. Review it privately with the provider.'};
  const safe=text.replace(/https?:\/\/[^\s]+|www\.[^\s]+/gi,'[link removed]').replace(/\b\d{4,}\b/g,'[number removed]').slice(0,4000);
  await this.audit.log(actor,'partner.inbound_previewed','partner_message',id,{});
  return {held:false,preview:safe};
 }
 async reviewInbound(actor:AuthUser,key:string,id:string,input:unknown) {
  this.office(actor); const d=parse(reviewInput,input);
  if(!z.string().uuid().safeParse(id).success || !clean(d.summary)) throw new BadRequestException('Use a short summary without links or codes.');
  const preview=await this.previewInbound(actor,key,id);
  if(preview.held) throw new BadRequestException('Sensitive messages must be handled privately with the provider.');
  const result=await this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   const updated=await tx.execute(sql`UPDATE partner_correspondence SET body=${d.summary},status='REVIEWED',approved_by=${actor.id}
    WHERE id=${id} AND case_id=${c.id} AND direction='INBOUND' AND status='QUARANTINED' AND sender IS NOT NULL RETURNING id`);
   if(!updated.rows.length) throw new NotFoundException();
   await this.audit.log(actor,'partner.inbound_reviewed','partner_message',id,{},tx); return {saved:true};
  });
  return {...result,copy:await this.copyReviewed(actor,key,id)};
 }
 // Only an approved, link-free summary is copied. Raw messages and attachments stay private.
 async copyReviewed(actor:AuthUser,key:string,id:string) {
  this.office(actor);
  if(!z.string().uuid().safeParse(id).success || !partnerTransportReady()) return 'UNAVAILABLE';
  const row=(await this.db.execute<{body:string;inbox_address:string;office_copy_email:string|null}>(sql`SELECT m.body,c.inbox_address,c.office_copy_email FROM partner_correspondence m
   JOIN partner_compliance_cases c ON c.id=m.case_id WHERE m.id=${id} AND c.entity_key=${key}
   AND c.inbox_enabled=true AND m.direction='INBOUND' AND m.status='REVIEWED'`)).rows[0];
  const to=row?.office_copy_email || correspondenceCopy(key);
  if(!to) return 'NOT_CONFIGURED';
  if(!row?.inbox_address || !clean(row.body)) return 'UNAVAILABLE';
  // A confirmed copy must never be sent again, even after the provider's
  // idempotency window expires.
  const prior=(await this.db.execute(sql`SELECT 1 FROM audit_logs WHERE action='partner.correspondence_copy'
   AND entity_id=${id} AND meta->>'accepted'='true' LIMIT 1`)).rows.length;
  if(prior) return 'ACCEPTED_BY_PROVIDER';
  let accepted=false;
  try {
   const res=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'partner-copy-'+id},
    body:JSON.stringify({from:'XTRA-CASH Partner Inbox <'+row.inbox_address+'>',to:[to],
     subject:'XTRA-CASH partner correspondence summary',text:'Inbox: '+row.inbox_address+'\n\n'+row.body})});
   accepted=res.ok;
  } catch { /* Delivery remains unconfirmed and can be retried with the same idempotency key. */ }
  await this.audit.log(actor,'partner.correspondence_copy','partner_message',id,{accepted});
  return accepted?'ACCEPTED_BY_PROVIDER':'DELIVERY_UNCONFIRMED';
 }
 async draft(actor:AuthUser,key:string,input:unknown) {
  const d=parse(draftInput,input);
  if(!clean(d.subject)||!clean(d.body)) throw new BadRequestException('Remove links and verification codes. Use the provider portal for sensitive data.');
  return this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   if(!c.inbox_enabled) throw new BadRequestException('Enable the approved partner inbox first.');
   const org=await this.access(actor,key,tx);
   const owner=org.id ? (await tx.select({id:lenderOrgs.ownerUserId}).from(lenderOrgs).where(eq(lenderOrgs.id,org.id)))[0]?.id : null;
   if(!actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN') && owner!==actor.id &&
     !(await tx.execute(sql`SELECT 1 FROM partner_inbox_members WHERE case_id=${c.id} AND user_id=${actor.id} AND access='EDITOR'`)).rows.length)
    throw new ForbiddenException('Your inbox access is read only.');
   if(d.replyToId && !(await tx.execute(sql`SELECT 1 FROM partner_correspondence WHERE id=${d.replyToId} AND case_id=${c.id} AND direction='INBOUND' AND status='REVIEWED'`)).rows.length)
     throw new NotFoundException();
   const id=randomUUID();
   await tx.execute(sql`INSERT INTO partner_correspondence(id,case_id,direction,recipient,subject,body,thread_ref,status,created_by)
    VALUES(${id},${c.id},'DRAFT',${d.to.toLowerCase()},${d.subject},${d.body},${d.replyToId??null},'PENDING_REVIEW',${actor.id})`);
   await this.audit.log(actor,'partner.draft_created','partner_case',c.id,{messageId:id},tx); return {id};
  });
 }
 async send(actor:AuthUser,key:string,messageId:string,verifiedReply=false) {
  if(!verifiedReply)this.office(actor);
  if(!z.string().uuid().safeParse(messageId).success) throw new NotFoundException();
  if(!partnerTransportReady()) throw new ServiceUnavailableException('Partner mail transport is not configured.');
  const allowed=(process.env.PARTNER_PROVIDER_RECIPIENTS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  // Claim before sending. A failed or uncertain delivery requires review and must never be resent automatically.
  const item=await this.db.transaction(async tx=>{
   const c=await this.ensure(actor,key,tx);
   const m=(await tx.execute<{recipient:string;subject:string;body:string;thread_ref:string|null;created_by:string}>(sql`SELECT recipient,subject,body,thread_ref,created_by FROM partner_correspondence
    WHERE id=${messageId} AND case_id=${c.id} AND direction='DRAFT' AND status='PENDING_REVIEW' FOR UPDATE`)).rows[0];
   if(!c.inbox_enabled||!c.inbox_address||!m||!allowed.includes(m.recipient)) throw new BadRequestException('Check the inbox and approved provider recipient.');
   if(verifiedReply && (m.created_by!==actor.id || !m.thread_ref))throw new ForbiddenException();
   await tx.execute(sql`UPDATE partner_correspondence SET status='SENDING',approved_by=${actor.id} WHERE id=${messageId}`);
   await this.audit.log(actor,'partner.send_approved','partner_case',c.id,{messageId},tx);
   let thread:string|null=null;
   if(m.thread_ref) {
    const parent=(await tx.execute<{sender:string|null;thread_ref:string|null}>(sql`SELECT sender,thread_ref FROM partner_correspondence
     WHERE id=${m.thread_ref} AND case_id=${c.id} AND direction='INBOUND' AND (status='REVIEWED' OR (${verifiedReply} AND status='QUARANTINED'))`)).rows[0];
    if(!parent || parent.sender!==m.recipient) throw new BadRequestException('Reply recipient must match the original sender.');
    thread=parent.thread_ref;
   }
   return {...m,from:c.inbox_address,thread,copy:c.office_copy_email||correspondenceCopy(key)};
  });
  let success=false;
  try {
   const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'partner-'+messageId},
    body:JSON.stringify({from:'XTRA-CASH on behalf of lender <'+item.from+'>',reply_to:item.from,to:[item.recipient],...(item.copy && item.copy!==item.recipient?{cc:[item.copy]}:{}),subject:item.subject,text:item.body})});
   success=response.ok;
  } catch { /* Unknown delivery is held for manual review. */ }
  await this.db.transaction(async tx=>{
   await tx.execute(sql`UPDATE partner_correspondence SET status=${success?'ACCEPTED_BY_PROVIDER':'DELIVERY_UNCONFIRMED'},
    sent_at=CASE WHEN ${success} THEN now() ELSE NULL END WHERE id=${messageId}`);
   await this.audit.log(actor,'partner.send_result','partner_message',messageId,{accepted:success},tx);
  });
  return {accepted:success};
 }
 async inbound(raw:Buffer|undefined,headers:Record<string,unknown>,input:unknown) {
  const secret=process.env.PARTNER_RESEND_WEBHOOK_SECRET;
  if(!partnerTransportReady()||!secret?.startsWith('whsec_')) throw new ServiceUnavailableException('Partner inbox is disabled.');
  const id=headers['svix-id'],ts=headers['svix-timestamp'],sig=headers['svix-signature'];
  if(!raw||typeof id!=='string'||typeof ts!=='string'||typeof sig!=='string'||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300) throw new UnauthorizedException();
  const mac=createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(id+'.'+ts+'.').update(raw).digest();
  if(!sig.split(' ').some(s=>{const b=Buffer.from(s.replace(/^v1,/,''),'base64');return s.startsWith('v1,')&&b.length===mac.length&&timingSafeEqual(b,mac);})) throw new UnauthorizedException();
  await this.partnerMail.deliveryEvent(input);
  const event=z.object({type:z.literal('email.received'),data:z.object({email_id:z.string().uuid(),to:z.array(z.string()),from:z.string().max(254),message_id:z.string().max(254).optional(),subject:z.string().max(1000).optional()})}).safeParse(input);
  if(!event.success) return {accepted:false};
  const recipients=event.data.data.to.map(s=>s.trim().toLowerCase());
  if(!recipients.length || recipients.length>20) return {accepted:false};
  const cases=(await this.db.execute<Case>(sql`SELECT * FROM partner_compliance_cases WHERE inbox_enabled=true AND inbox_address IN (${sql.join(recipients.map(s=>sql`${s}`),sql`,`)})`)).rows;
  if(cases.length!==1) return {accepted:false};
  const address=event.data.data.from.match(/(?:^|<)([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+)(?:>|$)/)?.[1]?.toLowerCase();
  const messageId=event.data.data.message_id;
  const thread=messageId && /^<[a-zA-Z0-9._+@-]{3,240}>$/.test(messageId) ? messageId : null;
  const rawSubject=event.data.data.subject??'';
  const subject=rawSubject && !/https?:|\b\d{4,}\b|liveness|one.time|verification code|password|biometric|bank account|identity number|id number/i.test(rawSubject)
   ? rawSubject.replace(/[\r\n]/g,' ').slice(0,200) : 'Private or untitled message';
  // Store metadata only. Bodies and attachments remain with the mail provider.
  await this.db.execute(sql`INSERT INTO partner_correspondence(id,case_id,direction,provider_event_id,sender,subject,body,status,thread_ref)
   VALUES(${randomUUID()},${cases[0]!.id},'INBOUND',${event.data.data.email_id},${address??null},${subject},'','QUARANTINED',${thread})
   ON CONFLICT(provider_event_id) DO NOTHING`);
  await this.notifyInbox(undefined,cases[0]!.id);
  await this.acknowledgeInbox(cases[0]!);
  return {accepted:true};
 }
}
@Controller('partner-compliance')
export class PartnerComplianceController {
 constructor(private service:PartnerCompliance) {}
 @Public() @Get('inbox/process') @HttpCode(200)
 async processInboxes(@Headers('authorization') authorization='') {
  const secret=process.env.CRON_SECRET;
  if(!secret)throw new UnauthorizedException();
  const expected=Buffer.from('Bearer '+secret),given=Buffer.from(authorization);
  if(expected.length!==given.length||!timingSafeEqual(expected,given))throw new UnauthorizedException();
  return this.service.syncEnabledInboxes();
 }
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Get(':key/cover/:format')
 async cover(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('format') f:string,@Res() res:Response) {
  const bytes=await this.service.cover(a,k,f);
  res.type(f==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Disposition','attachment; filename="provider-cover.'+f+'"');
  res.send(Buffer.from(bytes));
 }
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Get('mine') mine(@CurrentUser() a:AuthUser){return this.service.mine(a);}
 @Roles('ADMIN','SUPER_ADMIN') @Get('office/inboxes') @Header('Cache-Control','private, no-store')
 officeInboxes(@CurrentUser() a:AuthUser){return this.service.officeInboxes(a);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Get(':key') @Header('Cache-Control','private, no-store') read(@CurrentUser() a:AuthUser,@Param('key') k:string){return this.service.read(a,k);}
 @Roles('ADMIN','SUPER_ADMIN') @Put(':key/reference') reference(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.updateReference(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Put(':key/task') task(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.task(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/handoffs') handoff(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.handoff(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Get('handoffs/mine') @Header('Cache-Control','private, no-store') mineHandoffs(@CurrentUser() a:AuthUser){return this.service.myHandoffs(a);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Post('handoffs/:id/open') @Header('Cache-Control','private, no-store') openHandoff(@CurrentUser() a:AuthUser,@Param('id') id:string){return this.service.openHandoff(a,id);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/people') person(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.addPerson(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/inbox/enable') enable(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.enableInbox(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/inbox/disable') disable(@CurrentUser() a:AuthUser,@Param('key') k:string){return this.service.disableInbox(a,k);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Get(':key/messages/:id/read') @Header('Cache-Control','private, no-store') readMessage(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string){return this.service.readInbound(a,k,id);}
 @Roles('ADMIN','SUPER_ADMIN') @Get(':key/forwarding') @Header('Cache-Control','private, no-store')
 forwarding(@CurrentUser() a:AuthUser,@Param('key') k:string){return this.service.forwardingRules(a,k);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/messages/:id/forward') @Throttle({default:{limit:10,ttl:60000}})
 forward(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string,@Body() b:unknown){return this.service.authorizeForward(a,k,id,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/messages/:id/send-inbox-link') @Throttle({default:{limit:10,ttl:60000}})
 sendInboxLink(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string,@Body() b:unknown){return this.service.sendInboxLink(a,k,id,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/forwarding/:id/revoke')
 revokeForward(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string){return this.service.revokeForward(a,k,id);}
 @Roles('LENDER','CONSUMER','AFFILIATE','SALES_REP') @Post(':key/messages/:id/reply') @Throttle({default:{limit:10,ttl:60000}})
 replyMessage(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string,@Body() b:unknown){return this.service.replyToInbound(a,k,id,b);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Post(':key/inbox/sync') @Throttle({default:{limit:5,ttl:60000}})
 sync(@CurrentUser() a:AuthUser,@Param('key') k:string){return this.service.syncInbox(a,k);}
 @Roles('ADMIN','SUPER_ADMIN') @Get(':key/messages/:id/preview') @Header('Cache-Control','private, no-store') preview(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string){return this.service.previewInbound(a,k,id);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/messages/:id/review') review(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string,@Body() b:unknown){return this.service.reviewInbound(a,k,id,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/messages/:id/copy') async copy(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string){return {status:await this.service.copyReviewed(a,k,id)};}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/office-copy') officeCopy(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.setOfficeCopy(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Post(':key/members') member(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.member(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Post(':key/members/revoke') revoke(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.member(a,k,b,true);}
 @Roles('ADMIN','SUPER_ADMIN','LENDER','CONSUMER','AFFILIATE','SALES_REP') @Post(':key/drafts') draft(@CurrentUser() a:AuthUser,@Param('key') k:string,@Body() b:unknown){return this.service.draft(a,k,b);}
 @Roles('ADMIN','SUPER_ADMIN') @Post(':key/drafts/:id/send') send(@CurrentUser() a:AuthUser,@Param('key') k:string,@Param('id') id:string){return this.service.send(a,k,id);}
 @Public() @Post('inbound/email') @HttpCode(200) @Throttle({default:{limit:120,ttl:60000}})
 inbound(@Req() r:{rawBody?:Buffer;headers:Record<string,unknown>;body:unknown}){return this.service.inbound(r.rawBody,r.headers,r.body);}
}
