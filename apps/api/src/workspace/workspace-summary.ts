import { Controller, ForbiddenException, Get, Header, Injectable, NotFoundException, Param } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DOCUMENT_LABELS, REQUIRED_DOCUMENTS } from '@xtra/shared';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { InjectDb } from '../common/db.module';
import type { Db } from '../db/client';

@Injectable()
export class WorkspaceSummary {
 constructor(@InjectDb() private db:Db){}
 async get(actor:AuthUser,scope:'office'|'lender',lenderId?:string) {
  if(actor.supportSessionId || (scope==='office'&&!actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')) ||
    (scope==='lender'&&!actor.roles.includes('LENDER')))throw new ForbiddenException();
  const orgs=(await this.db.execute<{id:string;name:string;agency_onboarding:boolean;accreditation_status:string}>(sql`
   SELECT id,name,agency_onboarding,accreditation_status FROM lender_orgs
   WHERE (${scope==='office'} OR owner_user_id=${actor.id}) AND (${lenderId??null}::text IS NULL OR id=${lenderId??null})
   ORDER BY name`)).rows;
  if(lenderId && !orgs.length)throw new NotFoundException();
  if(scope==='lender' && !orgs.length)throw new NotFoundException();
  const ids=orgs.map(o=>o.id);
  if(!ids.length)return {counts:{contracts:0,awaiting:0,completed:0,unread:0,incoming:0},contracts:[],emails:[],activities:[]};
  const inIds=sql.join(ids.map(id=>sql`${id}`),sql`,`);
  const contracts=(await this.db.execute<{id:string;lender_id:string;name:string;lender_signed:boolean;platform_signed:boolean;lender_user_id:string;platform_user_id:string;version:string}>(sql`
   SELECT c.id,c.lender_id,l.name,c.lender_user_id,c.platform_user_id,c.snapshot->>'version' AS version,
    EXISTS(SELECT 1 FROM lender_agency_signatures s WHERE s.contract_id=c.id AND s.side='LENDER') AS lender_signed,
    EXISTS(SELECT 1 FROM lender_agency_signatures s WHERE s.contract_id=c.id AND s.side='PLATFORM') AS platform_signed
   FROM lender_agency_contracts c JOIN lender_orgs l ON l.id=c.lender_id
   WHERE c.superseded_at IS NULL AND c.lender_id IN (${inIds}) ORDER BY c.issued_at DESC`)).rows;
  const emailRows=(await this.db.execute<{id:string;lender_id:string;name:string;subject:string;sender:string|null;created_at:Date;read:boolean;total:number;unread_count:number}>(sql`
   SELECT m.id,c.lender_id,l.name,m.subject,m.sender,m.created_at,(r.message_id IS NOT NULL) AS read,
    count(*) OVER()::int AS total, count(*) FILTER (WHERE r.message_id IS NULL) OVER()::int AS unread_count
   FROM partner_correspondence m JOIN partner_compliance_cases c ON c.id=m.case_id
   JOIN lender_orgs l ON l.id=c.lender_id LEFT JOIN partner_message_reads r ON r.message_id=m.id AND r.user_id=${actor.id}
   WHERE c.lender_id IN (${inIds}) AND c.inbox_enabled=true AND m.direction='INBOUND' ORDER BY m.created_at DESC LIMIT 10`)).rows;
  const activities:{label:string;status:'COMPLETED'|'OUTSTANDING';detail:string;target:string}[]=[];
  if(lenderId) {
   const docs=(await this.db.execute<{type:keyof typeof DOCUMENT_LABELS;status:string}>(sql`
    SELECT DISTINCT ON(type) type,status FROM accreditation_documents WHERE lender_id=${lenderId}
    ORDER BY type,version DESC,created_at DESC`)).rows;
   for(const type of REQUIRED_DOCUMENTS) {
    const doc=docs.find(d=>d.type===type);
    activities.push({label:DOCUMENT_LABELS[type],status:doc?.status==='ACCEPTED'?'COMPLETED':'OUTSTANDING',
     detail:doc?.status??'MISSING',target:'accreditation-documents'});
   }
   const contract=contracts[0];
   if(contract || orgs[0]!.agency_onboarding) {
    activities.push({label:'Lender signature',status:contract?.lender_signed?'COMPLETED':'OUTSTANDING',detail:contract?.lender_signed?'SIGNED':contract?'AWAITING SIGNATURE':'NOT ISSUED',target:'agency-agreement'});
    activities.push({label:'XTRA-CASH countersignature',status:contract?.platform_signed?'COMPLETED':'OUTSTANDING',detail:contract?.platform_signed?'SIGNED':contract?.lender_signed?'AWAITING SIGNATURE':'WAITING FOR LENDER',target:'agency-agreement'});
   }
   if(!orgs[0]!.agency_onboarding)activities.push({label:'Lender accreditation',status:orgs[0]!.accreditation_status==='ACCREDITED'?'COMPLETED':'OUTSTANDING',detail:orgs[0]!.accreditation_status,target:'lender-review'});
  }
  return {counts:{contracts:contracts.length,awaiting:contracts.filter(c=>!c.lender_signed||!c.platform_signed).length,
   completed:contracts.filter(c=>c.lender_signed&&c.platform_signed).length,unread:emailRows[0]?.unread_count??0,incoming:emailRows[0]?.total??0},
   contracts:contracts.slice(0,10).map(c=>({id:c.id,lenderId:c.lender_id,name:c.name,version:c.version,
    status:c.platform_signed?'COMPLETED':c.lender_signed?'COUNTERSIGNATURE':'LENDER SIGNATURE',
    needsMe:!c.lender_signed?c.lender_user_id===actor.id:c.platform_user_id===actor.id&&!c.platform_signed})),
   emails:emailRows.slice(0,10).map(m=>({id:m.id,lenderId:m.lender_id,name:m.name,subject:m.subject,sender:m.sender,createdAt:m.created_at,read:m.read})),activities};
 }
}

@Controller('workspace')
export class WorkspaceController {
 constructor(private summary:WorkspaceSummary){}
 @Roles('ADMIN','SUPER_ADMIN') @Get('office') @Header('Cache-Control','private, no-store')
 office(@CurrentUser() a:AuthUser){return this.summary.get(a,'office');}
 @Roles('ADMIN','SUPER_ADMIN') @Get('office/lenders/:id') @Header('Cache-Control','private, no-store')
 officeLender(@CurrentUser() a:AuthUser,@Param('id') id:string){return this.summary.get(a,'office',id);}
 @Roles('LENDER') @Get('lender') @Header('Cache-Control','private, no-store')
 lender(@CurrentUser() a:AuthUser){return this.summary.get(a,'lender');}
}
