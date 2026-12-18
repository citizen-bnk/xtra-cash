import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Inject, Injectable, NotFoundException, Param, Post, Put, Res, ServiceUnavailableException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Pool } from 'pg';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { PG_POOL } from '../common/db.module';
import { AuditService } from '../common/audit.service';
import { FILE_STORAGE } from '../integrations/integrations.module';
import type { FileStorage } from '../integrations/storage';
import { parse } from '../payday/payday.dto';
import { PlatformAgreementsService } from './platform-agreements';
import { LenderAgencyContracts } from './agency-contract';
import { correspondenceCopy, partnerTransportReady } from './partner-compliance';

const status = z.enum(['DRAFT','AWAITING_LENDER','SUBMITTED_TO_PROVIDER','UNDER_REVIEW','PROVIDER_APPROVED','SANDBOX','PRODUCTION_REVIEW','PRODUCTION_APPROVED','DECLINED','PAUSED','CLOSED']);
const agreementType = z.enum(['XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','PROVIDER_MERCHANT_TERMS','PROVIDER_MANDATE_TERMS','WHOLESALE_FACILITY','BACKUP_STEP_IN','NDA_NON_CIRCUMVENTION']);
const safeText = (max: number) => z.string().trim().max(max);

function assertAdmin(actor: AuthUser) {
  if (actor.supportSessionId || !actor.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN')) throw new ForbiddenException();
}

function html(value: string) {
  return value.replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]!));
}

@Injectable()
export class ProviderOnboardingService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    @Inject(FILE_STORAGE) private files: FileStorage,
    private audit: AuditService,
    private platformAgreements:PlatformAgreementsService,
    private agency:LenderAgencyContracts,
  ) {}

  async providers(actor: AuthUser) {
    assertAdmin(actor);
    const result = await this.pool.query(`
      SELECT p.*,
        COALESCE(json_agg(json_build_object('id', sp.id, 'platformKey', sp.platform_key, 'name', sp.name,
          'serviceType', sp.service_type, 'status', sp.status, 'sourceNote', sp.source_note,
          'evidenceUrl', sp.evidence_url, 'confirmedAt', sp.confirmed_at)
          ORDER BY sp.name) FILTER (WHERE sp.id IS NOT NULL), '[]'::json) AS platforms,
        (SELECT count(*)::int FROM lender_provider_cases c WHERE c.provider_id=p.id AND c.status NOT IN ('CLOSED','DECLINED')) AS open_cases
      FROM service_providers p LEFT JOIN service_provider_platforms sp ON sp.provider_id=p.id
      GROUP BY p.id ORDER BY p.display_name`);
    return result.rows;
  }

  async updateProvider(actor:AuthUser,providerId:string,input:{commercialStatus:string;commercialEvidenceUrl?:string;contactName:string;contactEmail:string;contactPhone?:string;notes:string}) {
    assertAdmin(actor);
    if(input.commercialEvidenceUrl && new URL(input.commercialEvidenceUrl).protocol!=='https:') throw new BadRequestException('Evidence links must use HTTPS.');
    if(input.commercialStatus==='CONTRACTED' && !input.commercialEvidenceUrl) throw new BadRequestException('Link the executed provider agreement before marking the relationship contracted.');
    if(input.commercialStatus!=='DISCOVERED' && input.notes.trim().length<12) throw new BadRequestException('Add a brief note describing the current provider relationship.');
    const result=await this.pool.query(`UPDATE service_providers SET commercial_status=$1,commercial_evidence_url=$2,
      contact_name=$3,contact_email=$4,contact_phone=$5,notes=$6,updated_at=now() WHERE id=$7
      RETURNING id,display_name,commercial_status,commercial_evidence_url,contact_name,contact_email,contact_phone,notes`,[
        input.commercialStatus,input.commercialEvidenceUrl??null,input.contactName.trim(),input.contactEmail.trim().toLowerCase(),input.contactPhone?.trim()||null,input.notes.trim(),providerId]);
    if(!result.rowCount) throw new NotFoundException('Payment provider record not found.');
    await this.audit.log(actor,'provider.profile_updated','service_provider',providerId,{commercialStatus:input.commercialStatus,commercialEvidenceUrl:input.commercialEvidenceUrl??null});
    return result.rows[0];
  }

  async cases(actor: AuthUser, lenderId?: string) {
    assertAdmin(actor);
    const result = await this.pool.query(`
      SELECT c.id, c.lender_id, l.name AS lender_name, l.registration_number AS lender_registration_number,
        l.ncr_number AS lender_ncr_number, l.contact_email AS lender_email, l.contact_phone AS lender_phone,
        c.provider_id, p.display_name AS provider_name, p.contact_email AS provider_email,
        c.platform_id, sp.name AS platform_name, sp.platform_key, sp.status AS platform_status,
        c.status, c.provider_reference, c.secure_intake_url, c.evidence_name, c.next_action, c.notes,
        c.created_at, c.updated_at,
        (l.contact_email IS NOT NULL AND p.contact_email IS NOT NULL AND
          (SELECT count(DISTINCT a.agreement_type) FROM (
            SELECT a.agreement_type FROM lender_agreements a WHERE a.lender_id=l.id AND a.status='EXECUTED'
            UNION SELECT a.agreement_type FROM platform_agreement_acceptances a WHERE a.lender_id=l.id AND NOT EXISTS (SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW')
            UNION SELECT 'XTRACASH_AGENCY_SAAS'::text WHERE EXISTS(SELECT 1 FROM lender_agency_contracts c WHERE c.lender_id=l.id AND c.superseded_at IS NULL AND (SELECT count(*) FROM lender_agency_signatures s WHERE s.contract_id=c.id)=2)
          ) a WHERE a.agreement_type IN ('XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','NDA_NON_CIRCUMVENTION'))=5
         AND EXISTS(SELECT 1 FROM partner_compliance_cases pc WHERE pc.lender_id=l.id AND pc.inbox_enabled=true)
         AND c.status IN ('DRAFT','AWAITING_LENDER')) AS referral_ready,
        COALESCE((SELECT json_agg(json_build_object('id', m.id, 'recipient',m.recipient,'subject',m.subject,
          'status',m.status,'errorCode',m.error_code,'attachments',m.attachment_manifest,'sentAt',m.sent_at,'createdAt',m.created_at) ORDER BY m.created_at DESC)
          FROM provider_communications m WHERE m.case_id=c.id), '[]'::json) AS communications
      FROM lender_provider_cases c
      JOIN lender_orgs l ON l.id=c.lender_id
      JOIN service_providers p ON p.id=c.provider_id
      JOIN service_provider_platforms sp ON sp.id=c.platform_id
      WHERE ($1::text IS NULL OR c.lender_id=$1)
      ORDER BY c.updated_at DESC LIMIT 300`, [lenderId ?? null]);
    return result.rows;
  }

  async createCase(actor: AuthUser, input: { lenderId: string; platformId: string }) {
    assertAdmin(actor);
    const lender = await this.pool.query('SELECT id FROM lender_orgs WHERE id=$1', [input.lenderId]);
    if (!lender.rowCount) throw new NotFoundException('Microlender record not found.');
    const platform = await this.pool.query('SELECT id,provider_id,status FROM service_provider_platforms WHERE id=$1', [input.platformId]);
    if (!platform.rowCount) throw new NotFoundException('Payment platform record not found.');
    const existing = await this.pool.query(`SELECT id,status FROM lender_provider_cases
      WHERE lender_id=$1 AND platform_id=$2 AND status NOT IN ('CLOSED','DECLINED')
      ORDER BY created_at DESC LIMIT 1`, [input.lenderId,input.platformId]);
    if (existing.rowCount) return { ...existing.rows[0], alreadyOpen:true };
    const id = randomUUID();
    try {
      await this.pool.query(`INSERT INTO lender_provider_cases(id,lender_id,provider_id,platform_id,status,updated_by)
        VALUES($1,$2,$3,$4,'DRAFT',$5)`, [id,input.lenderId,platform.rows[0].provider_id,input.platformId,actor.id]);
    } catch (error) {
      if ((error as {code?:string}).code !== '23505') throw error;
      const raced = await this.pool.query(`SELECT id,status FROM lender_provider_cases
        WHERE lender_id=$1 AND platform_id=$2 AND status NOT IN ('CLOSED','DECLINED')
        ORDER BY created_at DESC LIMIT 1`, [input.lenderId,input.platformId]);
      if (raced.rowCount) return { ...raced.rows[0], alreadyOpen:true };
      throw error;
    }
    await this.audit.log(actor,'provider.onboarding_case_created','lender_provider_case',id,{ lenderId:input.lenderId, providerId:platform.rows[0].provider_id, platformId:input.platformId });
    return { id, status:'DRAFT', platformStatus:platform.rows[0].status, alreadyOpen:false };
  }

  async caseDocuments(actor:AuthUser,caseId:string) {
    assertAdmin(actor);
    const result=await this.pool.query(`SELECT d.id,d.case_id,d.source_kind,d.accreditation_document_id,d.lender_agreement_id,d.required_by_provider,d.status,
      d.provider_reference,d.note,d.submitted_at,d.updated_at,COALESCE(a.type::text,la.agreement_type,pa.agreement_type) AS document_type,
      COALESCE(a.file_name,la.original_name,la.title,pa.title) AS file_name,COALESCE(a.status::text,la.status,CASE WHEN pa.id IS NOT NULL THEN 'EXECUTED' END) AS accreditation_status,
      a.analysis_status,a.analysis_note,l.id AS lender_id,l.name AS lender_name
      FROM lender_provider_case_documents d LEFT JOIN accreditation_documents a ON a.id=d.accreditation_document_id
      LEFT JOIN lender_agreements la ON la.id=d.lender_agreement_id
      LEFT JOIN platform_agreement_acceptances pa ON pa.id=d.legal_acceptance_id
      JOIN lender_provider_cases c ON c.id=d.case_id JOIN lender_orgs l ON l.id=c.lender_id
      WHERE d.case_id=$1 ORDER BY d.updated_at DESC`,[caseId]);
    if(!result.rowCount) {
      const exists=await this.pool.query('SELECT 1 FROM lender_provider_cases WHERE id=$1',[caseId]);
      if(!exists.rowCount) throw new NotFoundException('Provider onboarding case not found.');
    }
    return result.rows;
  }

  async linkCaseDocument(actor:AuthUser,caseId:string,input:{sourceKind:'ACCREDITATION'|'AGREEMENT'|'LEGAL_ACCEPTANCE';documentId:string;requiredByProvider:boolean}) {
    assertAdmin(actor);
    const column=input.sourceKind==='ACCREDITATION'?'accreditation_document_id':input.sourceKind==='AGREEMENT'?'lender_agreement_id':'legal_acceptance_id';
    const check=input.sourceKind==='ACCREDITATION'
      ? await this.pool.query(`SELECT c.id,a.id AS document_id,a.type AS title,a.file_name FROM lender_provider_cases c JOIN accreditation_documents a ON a.lender_id=c.lender_id WHERE c.id=$1 AND a.id=$2`,[caseId,input.documentId])
      : input.sourceKind==='AGREEMENT'
        ? await this.pool.query(`SELECT c.id,a.id AS document_id,a.agreement_type AS title,COALESCE(a.original_name,a.title) AS file_name FROM lender_provider_cases c JOIN lender_agreements a ON a.lender_id=c.lender_id WHERE c.id=$1 AND a.id=$2`,[caseId,input.documentId])
        : await this.pool.query(`SELECT c.id,a.id AS document_id,a.agreement_type AS title,a.title AS file_name FROM lender_provider_cases c JOIN platform_agreement_acceptances a ON a.lender_id=c.lender_id WHERE c.id=$1 AND a.id=$2 AND NOT EXISTS (SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW')`,[caseId,input.documentId]);
    if(!check.rowCount) throw new NotFoundException('Choose a file from this microlender’s profile.');
    const id=randomUUID();
    await this.pool.query(`INSERT INTO lender_provider_case_documents(id,case_id,source_kind,${column},required_by_provider,linked_by)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[id,caseId,input.sourceKind,input.documentId,input.requiredByProvider,actor.id]);
    const row=await this.pool.query(`SELECT id FROM lender_provider_case_documents WHERE case_id=$1 AND ${column}=$2`,[caseId,input.documentId]);
    await this.audit.log(actor,'provider.case_document_linked','lender_provider_case',caseId,{ documentId:input.documentId, sourceKind:input.sourceKind, title:check.rows[0].title, requiredByProvider:input.requiredByProvider });
    return { id:row.rows[0].id,alreadyLinked:row.rows[0].id!==id };
  }

  async updateCaseDocument(actor:AuthUser,caseId:string,documentId:string,input:{status:string;providerReference?:string;note:string}) {
    assertAdmin(actor);
    const allowed=new Set(['READY','SUBMITTED_TO_PROVIDER','ACCEPTED_BY_PROVIDER','REJECTED_BY_PROVIDER','NOT_REQUIRED']);
    if(!allowed.has(input.status)) throw new BadRequestException('Choose a valid document status.');
    return this.pool.connect().then(async client=>{
      try {
        await client.query('BEGIN');
        const result=await client.query(`SELECT d.id,d.status AS link_status,d.required_by_provider,d.source_kind,d.accreditation_document_id,d.lender_agreement_id,d.legal_acceptance_id,
          COALESCE(a.status::text,la.status,CASE WHEN pa.id IS NOT NULL THEN 'EXECUTED' END) AS source_status,c.secure_intake_url,c.lender_id
          FROM lender_provider_case_documents d LEFT JOIN accreditation_documents a ON a.id=d.accreditation_document_id
          LEFT JOIN lender_agreements la ON la.id=d.lender_agreement_id
          LEFT JOIN platform_agreement_acceptances pa ON pa.id=d.legal_acceptance_id
          JOIN lender_provider_cases c ON c.id=d.case_id WHERE d.id=$1 AND d.case_id=$2 FOR UPDATE`,[documentId,caseId]);
        const row=result.rows[0];
        if(!row) throw new NotFoundException('Linked lender document not found.');
        if(input.status==='READY' && row.source_status!==(row.source_kind==='ACCREDITATION'?'ACCEPTED':'EXECUTED')) throw new BadRequestException(row.source_kind==='ACCREDITATION'?'Accept this document in the lender’s accreditation review before preparing it for FlexiFusions.':'Only an executed lender agreement can be prepared for FlexiFusions.');
        if(input.status==='SUBMITTED_TO_PROVIDER' && (row.link_status!=='READY'||!row.secure_intake_url||!input.providerReference?.trim()))
          throw new BadRequestException('Mark the document ready, open the provider’s secure intake page, then record the provider receipt reference.');
        if(['ACCEPTED_BY_PROVIDER','REJECTED_BY_PROVIDER'].includes(input.status) && row.link_status!=='SUBMITTED_TO_PROVIDER')
          throw new BadRequestException('Record submission before entering the provider’s document decision.');
        if(input.status==='REJECTED_BY_PROVIDER' && input.note.trim().length<3) throw new BadRequestException('Add the provider’s correction request.');
        if(input.status==='NOT_REQUIRED' && input.note.trim().length<3) throw new BadRequestException('Record why this document is not required.');
        const updated=await client.query(`UPDATE lender_provider_case_documents SET status=$1,provider_reference=$2,note=$3,
          submitted_by=CASE WHEN $1='SUBMITTED_TO_PROVIDER' THEN $4 ELSE submitted_by END,
          submitted_at=CASE WHEN $1='SUBMITTED_TO_PROVIDER' THEN now() ELSE submitted_at END,updated_at=now()
          WHERE id=$5 RETURNING id,status,provider_reference,note,submitted_at,updated_at`,[
          input.status,input.providerReference?.trim()||row.provider_reference,input.note.trim(),actor.id,documentId]);
        await client.query('COMMIT');
        await this.audit.log(actor,'provider.case_document_status_updated','lender_provider_case',caseId,{documentId,status:input.status,providerReference:input.providerReference??null});
        return updated.rows[0];
      } catch(error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    });
  }

  async packageEmailSettings(actor:AuthUser,caseId:string) {
    assertAdmin(actor);
    const {rows}=await this.pool.query(`SELECT p.contact_email AS recipient,pc.inbox_address AS sender,
      pc.inbox_enabled AS enabled,pc.office_copy_email AS copy,concat_ws(' ',u.first_name,u.last_name) AS contact_name,l.id AS lender_id,l.name AS lender_name,p.display_name AS provider_name
      FROM lender_provider_cases c JOIN service_providers p ON p.id=c.provider_id
      JOIN lender_orgs l ON l.id=c.lender_id JOIN users u ON u.id=l.owner_user_id
      LEFT JOIN partner_compliance_cases pc ON pc.lender_id=c.lender_id WHERE c.id=$1`,[caseId]);
    if(!rows.length)throw new NotFoundException('Provider case not found.');
    return rows[0];
  }

  async shareSelectedDocuments(actor:AuthUser,caseId:string,input:{documents:{sourceKind:'ACCREDITATION'|'AGREEMENT'|'LEGAL_ACCEPTANCE';documentId:string}[]}) {
    assertAdmin(actor);
    const settings=await this.packageEmailSettings(actor,caseId);
    if(!settings.recipient)throw new BadRequestException('Record the provider contact under Payment partners first.');
    const ids:string[]=[];
    for(const item of input.documents){
      const linked=await this.linkCaseDocument(actor,caseId,{...item,requiredByProvider:false});
      ids.push(linked.id);
    }
    return this.sendDocumentPackage(actor,caseId,{recipient:settings.recipient,documentIds:ids});
  }

  async sendDocumentPackage(actor:AuthUser,caseId:string,input:{recipient:string;documentIds:string[]}) {
    assertAdmin(actor);
    if(!partnerTransportReady()) throw new ServiceUnavailableException('Partner email sending is not configured. No files were sent.');
    const settings=await this.packageEmailSettings(actor,caseId);
    if(!settings.enabled || !/^[a-z0-9][a-z0-9-]{1,59}@partners\.xtra-cash\.com$/.test(settings.sender??''))
      throw new BadRequestException('Enable this lender’s partner inbox before sending documents.');
    if(!settings.recipient || settings.recipient.toLowerCase()!==input.recipient.trim().toLowerCase())
      throw new BadRequestException('Use the recorded provider contact. Update the contact under Payment partners if needed.');
    await this.agreements(actor,settings.lender_id);
    const recipient=parse(z.email().max(254),input.recipient).toLowerCase();
    const ids=[...new Set(input.documentIds)];
    if(!ids.length||ids.length>12) throw new BadRequestException('Select between one and twelve reviewed files.');
    const result=await this.pool.query(`SELECT c.id,c.lender_id,l.name AS lender_name,p.display_name AS provider_name,
      d.id AS link_id,d.source_kind,d.accreditation_document_id,d.lender_agreement_id,d.status,
      a.storage_key,a.status AS source_status,la.status AS agreement_status,a.file_name AS original_name,la.storage_key AS agreement_storage_key,
      la.version AS agreement_version,d.legal_acceptance_id,pa.title AS legal_title,COALESCE(la.original_name,la.title) AS agreement_name
      FROM lender_provider_cases c JOIN lender_orgs l ON l.id=c.lender_id
      JOIN service_providers p ON p.id=c.provider_id JOIN lender_provider_case_documents d ON d.case_id=c.id
      LEFT JOIN accreditation_documents a ON a.id=d.accreditation_document_id
      LEFT JOIN lender_agreements la ON la.id=d.lender_agreement_id
      LEFT JOIN platform_agreement_acceptances pa ON pa.id=d.legal_acceptance_id
      WHERE c.id=$1 AND d.id=ANY($2::text[])`,[caseId,ids]);
    if(result.rows.length!==ids.length||result.rows.some(row=>!['LINKED','READY','SUBMITTED_TO_PROVIDER','ACCEPTED_BY_PROVIDER','REJECTED_BY_PROVIDER'].includes(row.status))) throw new BadRequestException('Select existing files belonging to this lender’s provider case.');
    if(result.rows.some(r=>r.source_kind==='AGREEMENT'&&r.agreement_status!=='EXECUTED'))
      throw new BadRequestException('A source document changed. Review the lender files before sending.');
    let totalBytes=0;
    const attachments=await Promise.all(result.rows.map(async row=>{
      const key=row.source_kind==='AGREEMENT'?row.agreement_storage_key:row.storage_key;
      const buffer=row.source_kind==='LEGAL_ACCEPTANCE'
        ? (await this.platformAgreements.renderForAdminShare(actor,String(row.legal_acceptance_id),String(row.lender_id))).bytes
        : key?await this.files.get(key):null;
      if(!buffer) throw new BadRequestException('A selected lender record has no stored file. Add the file to the lender vault first.');
      totalBytes+=buffer.length;
      if(buffer.length>5*1024*1024||totalBytes>18*1024*1024) throw new BadRequestException('Selected files exceed the safe email attachment size. Send fewer or smaller files.');
      return {filename:String(row.source_kind==='AGREEMENT'?row.agreement_name:row.source_kind==='LEGAL_ACCEPTANCE'?`${row.legal_title}-signed.pdf`:row.original_name).replace(/[\r\n"\\]/g,'_').slice(0,180),content:buffer.toString('base64'),linkId:row.link_id,legalAcceptanceId:row.source_kind==='LEGAL_ACCEPTANCE'?String(row.legal_acceptance_id):row.source_kind==='AGREEMENT'&&String(row.agreement_version).startsWith('legal:')?String(row.agreement_version).slice(6):null};
    }));
    const lenderName=String(result.rows[0].lender_name);
    const providerName=String(result.rows[0].provider_name);
    const subject=`${providerName} onboarding documents — ${lenderName} [${caseId.slice(0,8)}]`;
    const commId=randomUUID();
    await this.pool.query(`INSERT INTO provider_communications(id,case_id,provider_id,channel,recipient,subject,status,sent_by,attachment_manifest)
      SELECT $1,c.id,c.provider_id,'EMAIL',$2,$3,'QUEUED',$4,$5::jsonb FROM lender_provider_cases c WHERE c.id=$6`,[
      commId,recipient,subject,actor.id,JSON.stringify(attachments.map(a=>({fileName:a.filename,caseDocumentId:a.linkId}))),caseId]);
    const signature=[settings.contact_name||lenderName,lenderName,settings.sender].join("\n");
    const body=`${lenderName} onboarding documents are attached for the recorded provider case ${caseId}. These files were selected for sharing by an authorised XTRA-CASH administrator. Please reply with your provider case reference and any outstanding requirements.\n\n${signature}`;
    try {
      const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'xtra-provider-documents/'+commId},body:JSON.stringify({from:(settings.contact_name||lenderName).replace(/[<>\r\n"]/g,'')+' <'+settings.sender+'>',to:[recipient],reply_to:settings.sender,...(settings.copy&&settings.copy!==recipient?{cc:[settings.copy]}:{}),subject,text:body,html:`<div style="font-family:Arial,sans-serif;color:#1b1030;line-height:1.55"><h2 style="color:#a617d3">${html(subject)}</h2><p>${html(body).replace(/\n/g,'<br/>')}</p><p>Reply with the provider case reference and any outstanding requirements.</p><p>XTRA-CASH Partner Onboarding</p></div>`,attachments:attachments.map(({filename,content})=>({filename,content}))}),signal:AbortSignal.timeout(12000)});
      if(!response.ok) throw new Error('EMAIL_HTTP_'+response.status);
      const sent=await response.json() as {id?:string};
      if(!sent.id) throw new Error('EMAIL_RESPONSE');
      const deliveryRef=`XTRA-EMAIL-${sent.id}`;
      await this.pool.query(`UPDATE provider_communications SET status='SENT',provider_message_id=$1,sent_at=now() WHERE id=$2`,[sent.id,commId]);
      await this.pool.query(`UPDATE lender_provider_case_documents SET status='SUBMITTED_TO_PROVIDER',provider_reference=$1,submitted_by=$2,submitted_at=now(),updated_at=now() WHERE id=ANY($3::text[])`,[deliveryRef,actor.id,ids]);
      for(const attachment of attachments)if(attachment.legalAcceptanceId)await this.platformAgreements.recordProviderCaseShare(actor,attachment.legalAcceptanceId,String(result.rows[0].lender_id),recipient,sent.id);
      await this.audit.log(actor,'provider.case_documents_emailed','lender_provider_case',caseId,{recipient,caseDocumentIds:attachments.map(a=>a.linkId),providerEmailId:sent.id});
      return {status:'SENT',recipient,deliveryReference:deliveryRef,files:attachments.map(a=>a.filename)};
    } catch(cause) {
      const code=cause instanceof Error&&/^EMAIL_/.test(cause.message)?cause.message:'PROVIDER_UNAVAILABLE';
      await this.pool.query("UPDATE provider_communications SET status='FAILED',error_code=$1 WHERE id=$2",[code,commId]);
      throw new ServiceUnavailableException('Delivery is unconfirmed. Check the case email log and the receiving inbox before sending this pack again.');
    }
  }

  async updatePlatform(actor: AuthUser, platformId: string, input: { status: string; sourceNote: string; evidenceUrl?: string }) {
    assertAdmin(actor);
    if (input.status !== 'PROPOSAL_ONLY' && input.sourceNote.trim().length < 12)
      throw new BadRequestException('Record the provider evidence or confirmation before changing this status.');
    if (input.evidenceUrl && new URL(input.evidenceUrl).protocol !== 'https:') throw new BadRequestException('Evidence links must use HTTPS.');
    const result = await this.pool.query(`UPDATE service_provider_platforms SET status=$1, source_note=$2,
      evidence_url=$3, confirmed_at=CASE WHEN $1='PROPOSAL_ONLY' THEN NULL ELSE COALESCE(confirmed_at,now()) END,
      updated_at=now() WHERE id=$4 RETURNING id,platform_key,status,source_note,evidence_url,confirmed_at`,
      [input.status,input.sourceNote.trim(),input.evidenceUrl ?? null,platformId]);
    if (!result.rowCount) throw new NotFoundException('Payment platform record not found.');
    await this.audit.log(actor,'provider.platform_status_updated','service_provider_platform',platformId,{ status:input.status, evidenceUrl:input.evidenceUrl ?? null });
    return result.rows[0];
  }

  async updateCase(actor: AuthUser, caseId: string, input: { status: string; providerReference?: string; secureIntakeUrl?: string; nextAction: string; notes: string }) {
    assertAdmin(actor);
    if (input.secureIntakeUrl && new URL(input.secureIntakeUrl).protocol !== 'https:') throw new BadRequestException('Provider intake links must use HTTPS.');
    if (input.status === 'PRODUCTION_APPROVED') {
      const check = await this.pool.query(`
        SELECT l.accreditation_status, sp.status AS platform_status, provider.commercial_status, provider.commercial_evidence_url,
          ARRAY(SELECT DISTINCT a.agreement_type FROM (
            SELECT a.agreement_type FROM lender_agreements a WHERE a.lender_id=l.id AND a.status='EXECUTED'
            UNION SELECT a.agreement_type FROM platform_agreement_acceptances a WHERE a.lender_id=l.id AND NOT EXISTS (SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW')
            UNION SELECT 'XTRACASH_AGENCY_SAAS'::text WHERE EXISTS(SELECT 1 FROM lender_agency_contracts c WHERE c.lender_id=l.id AND c.superseded_at IS NULL AND (SELECT count(*) FROM lender_agency_signatures s WHERE s.contract_id=c.id)=2)
          ) a) AS agreements
        FROM lender_provider_cases c JOIN lender_orgs l ON l.id=c.lender_id
        JOIN service_provider_platforms sp ON sp.id=c.platform_id
        JOIN service_providers provider ON provider.id=c.provider_id WHERE c.id=$1`,[caseId]);
      if (!check.rowCount) throw new NotFoundException('Provider onboarding case not found.');
      const row=check.rows[0];
      const required=['XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','PROVIDER_MERCHANT_TERMS'];
      const missing=required.filter(v=>!(row.agreements as string[]).includes(v));
      if (row.accreditation_status!=='ACCREDITED' || row.platform_status!=='PRODUCTION_APPROVED' || row.commercial_status!=='CONTRACTED' || !row.commercial_evidence_url || missing.length || !input.providerReference?.trim())
        throw new BadRequestException('Production readiness needs lender accreditation, provider confirmation for this platform, a provider case reference and executed lender/provider agreements. XTRA-CASH payment rails remain separately disabled until the provider API and live controls are released.');
    }
    const result = await this.pool.query(`UPDATE lender_provider_cases SET status=$1,
      provider_reference=$2, secure_intake_url=$3, next_action=$4, notes=$5, updated_by=$6, updated_at=now()
      WHERE id=$7 RETURNING id,status,provider_reference,secure_intake_url,next_action,notes,updated_at`,
      [input.status,input.providerReference?.trim() || null,input.secureIntakeUrl?.trim() || null,input.nextAction.trim(),input.notes.trim(),actor.id,caseId]);
    if (!result.rowCount) throw new NotFoundException('Provider onboarding case not found.');
    await this.audit.log(actor,'provider.onboarding_case_updated','lender_provider_case',caseId,{ status:input.status, providerReference:input.providerReference ?? null });
    return result.rows[0];
  }

  private async indexSignedDocuments(actor:AuthUser,lenderId:string) {
    const signed=await this.pool.query(`SELECT c.id,'agency' AS source,'XTRACASH_AGENCY_SAAS' AS type,
       'Lender agency agreement' AS title,c.snapshot->>'version' AS version,max(s.signed_at) AS signed_at,
       string_agg(concat_ws(' ',u.first_name,u.last_name),', ' ORDER BY s.side) AS signed_by
      FROM lender_agency_contracts c JOIN lender_agency_signatures s ON s.contract_id=c.id
      JOIN users u ON u.id=s.user_id WHERE c.lender_id=$1 AND c.superseded_at IS NULL
      GROUP BY c.id HAVING count(*)=2
      UNION ALL
      SELECT p.id,'legal',p.agreement_type,p.title,p.version,p.accepted_at,p.signature_name
      FROM platform_agreement_acceptances p WHERE p.lender_id=$1
       AND NOT EXISTS(SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=p.id AND e.action='WITHDRAW')`,[lenderId]);
    const versions=signed.rows.map(r=>r.source+':'+r.id);
    await this.pool.query(`UPDATE lender_agreements SET status='SUPERSEDED',updated_at=now()
      WHERE lender_id=$1 AND (version LIKE 'agency:%' OR version LIKE 'legal:%')
       AND NOT(version=ANY($2::text[])) AND status='EXECUTED'`,[lenderId,versions]);
    for(const record of signed.rows){
      const version=record.source+':'+record.id;
      if((await this.pool.query('SELECT id FROM lender_agreements WHERE lender_id=$1 AND agreement_type=$2 AND version=$3',[lenderId,record.type,version])).rows.length)continue;
      const bytes=record.source==='agency'?Buffer.from(await this.agency.download(actor,lenderId,record.id,'pdf',false)):
        Buffer.from((await this.platformAgreements.renderForAdminShare(actor,record.id,lenderId)).bytes);
      const filename=(record.title+'-'+record.version+'-signed.pdf').replace(/[^a-zA-Z0-9._-]/g,'-');
      const key=await this.files.put(bytes,filename);
      const inserted=await this.pool.query(`INSERT INTO lender_agreements(id,lender_id,agreement_type,title,version,status,
        storage_key,original_name,signed_by,signed_at,notes,created_by)
        VALUES($1,$2,$3,$4,$5,'EXECUTED',$6,$7,$8,$9,$10,$11)
        ON CONFLICT(lender_id,agreement_type,version) DO NOTHING RETURNING id`,
        [randomUUID(),lenderId,record.type,record.title,version,key,filename,record.signed_by,record.signed_at,
         'Signed platform record '+record.id+' · version '+record.version,actor.id]);
      if(inserted.rows.length)await this.audit.log(actor,'provider.signed_document_indexed','lender_agreement',inserted.rows[0].id,{lenderId,source:record.source,sourceId:record.id});
    }
  }

  async agreements(actor: AuthUser, lenderId: string) {
    assertAdmin(actor);
    await this.indexSignedDocuments(actor,lenderId);
    const result=await this.pool.query(`SELECT a.id,a.lender_id,a.provider_case_id,a.agreement_type,a.title,a.version,a.status,
      a.original_name,a.source_link,a.signed_by,a.signed_at,a.notes,a.created_at,a.updated_at,
      (a.storage_key IS NOT NULL) AS has_file,
      CASE WHEN a.storage_key IS NOT NULL THEN '/admin/lenders/'||a.lender_id||'/agreements/'||a.id||'/file' ELSE NULL END AS file_url
      FROM lender_agreements a WHERE a.lender_id=$1 ORDER BY a.created_at DESC`,[lenderId]);
    return result.rows;
  }

  async addAgreement(actor: AuthUser, lenderId: string, input: { agreementType: string; title: string; version: string; status: string; signedBy?: string; signedAt?: string; notes: string; sourceLink?: string }, file?: Express.Multer.File) {
    assertAdmin(actor);
    const lender=await this.pool.query('SELECT id FROM lender_orgs WHERE id=$1',[lenderId]);
    if(!lender.rowCount) throw new NotFoundException('Microlender record not found.');
    if(file && (file.mimetype!=='application/pdf' || file.buffer.length<5 || file.buffer.subarray(0,5).toString()!=='%PDF-'))
      throw new BadRequestException('Upload a valid PDF agreement.');
    if(!file && !input.sourceLink) throw new BadRequestException('Attach a PDF or link the approved Drive document.');
    if(input.status==='EXECUTED' && (!input.signedBy?.trim() || !input.signedAt))
      throw new BadRequestException('An executed agreement needs the signatory name and signing date.');
    if(input.status==='EXECUTED' && !file) throw new BadRequestException('Upload the executed PDF as evidence of signature.');
    if(input.sourceLink && new URL(input.sourceLink).protocol!=='https:') throw new BadRequestException('Source links must use HTTPS.');
    const storageKey=file ? await this.files.put(file.buffer,file.originalname) : null;
    const id=randomUUID();
    const providerCase=await this.pool.query(`SELECT id FROM lender_provider_cases WHERE lender_id=$1 AND status NOT IN ('CLOSED','DECLINED') ORDER BY updated_at DESC LIMIT 1`,[lenderId]);
    try {
      await this.pool.query(`INSERT INTO lender_agreements(id,lender_id,provider_case_id,agreement_type,title,version,status,storage_key,original_name,
        signed_by,signed_at,source_link,notes,created_by,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())`,[
          id,lenderId,providerCase.rows[0]?.id ?? null,input.agreementType,input.title.trim(),input.version.trim(),input.status,storageKey,file?.originalname.slice(0,200) ?? null,
          input.signedBy?.trim()||null,input.signedAt||null,input.sourceLink?.trim()||null,input.notes.trim(),actor.id]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      if (message.includes('lender_agreements_lender_id_agreement_type_version_key')) throw new BadRequestException('That agreement type and version already exist for this microlender.');
      throw cause;
    }
    await this.audit.log(actor,'provider.lender_agreement_uploaded','lender_agreement',id,{ lenderId, agreementType:input.agreementType, status:input.status, version:input.version });
    return { id,lenderId,agreementType:input.agreementType,title:input.title,status:input.status,version:input.version,originalName:file?.originalname ?? null };
  }

  async agreementFile(actor: AuthUser,lenderId:string,agreementId:string) {
    assertAdmin(actor);
    const row=await this.pool.query('SELECT storage_key,original_name FROM lender_agreements WHERE id=$1 AND lender_id=$2',[agreementId,lenderId]);
    if(!row.rowCount || !row.rows[0].storage_key) throw new NotFoundException('Agreement file not found.');
    return {name:row.rows[0].original_name,buffer:await this.files.get(row.rows[0].storage_key)};
  }

  async sendIntro(actor:AuthUser,caseId:string) {
    assertAdmin(actor);
    if(!partnerTransportReady())
      throw new ServiceUnavailableException('Partner email sending is not configured. No enquiry was sent.');
    const result=await this.pool.query(`SELECT c.id,c.lender_id,l.name,p.id AS provider_id,p.contact_email,
      pc.inbox_address,pc.inbox_enabled,pc.office_copy_email FROM lender_provider_cases c
      JOIN lender_orgs l ON l.id=c.lender_id JOIN service_providers p ON p.id=c.provider_id
      LEFT JOIN partner_compliance_cases pc ON pc.lender_id=l.id WHERE c.id=$1`,[caseId]);
    const c=result.rows[0];
    if(!c) throw new NotFoundException('Provider case not found.');
    if(c.provider_id!=='flexifusions-sa'||!c.contact_email||!c.inbox_address||!c.inbox_enabled||!c.office_copy_email)
      throw new BadRequestException('Set the provider contact, lender partner address and XTRA-CASH copy address first.');
    const id=randomUUID(),subject=`Partner onboarding enquiry — ${c.name}`;
    const claimed=await this.pool.query(`INSERT INTO provider_communications(id,case_id,provider_id,channel,recipient,subject,status,sent_by)
      VALUES($1,$2,$3,'EMAIL',$4,$5,'QUEUED',$6) ON CONFLICT DO NOTHING RETURNING id`,[id,caseId,c.provider_id,c.contact_email,subject,actor.id]);
    if(!claimed.rowCount) throw new BadRequestException('An enquiry is already recorded. Review its delivery status before sending again.');
    const textBody=`Hello FlexiFusions team,\n\nXTRA-CASH would like to begin a separate collections partner onboarding case for ${c.name}. Please confirm the required documents, agreements and secure submission process.\n\nThe lender correspondence address is ${c.inbox_address}. Please keep XTRA-CASH copied on communications. Private identity checks and verification codes should be sent directly to the authorised individual.\n\nPlease also confirm the available sandbox steps and the lender-specific collection services. We are not requesting activation of live payments or collections.\n\nKind regards,\nXTRA-CASH`;
    try {
      const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'xtra-provider-intro/'+caseId},body:JSON.stringify({from:c.inbox_address,to:[c.contact_email],cc:[c.office_copy_email],reply_to:c.inbox_address,subject,text:textBody}),signal:AbortSignal.timeout(10000)});
      if(!response.ok) throw new Error('EMAIL_HTTP_'+response.status);
      const sent=await response.json() as {id?:string}; if(!sent.id) throw new Error('EMAIL_RESPONSE');
      await this.pool.query("UPDATE provider_communications SET status='SENT',provider_message_id=$1,sent_at=now() WHERE id=$2",[sent.id,id]);
      await this.audit.log(actor,'provider.intro_sent','lender_provider_case',caseId,{communicationId:id,providerMessageId:sent.id});
      return {status:'SENT',recipient:c.contact_email};
    } catch {
      await this.pool.query("UPDATE provider_communications SET status='FAILED',error_code='DELIVERY_UNCONFIRMED' WHERE id=$1",[id]);
      await this.audit.log(actor,'provider.intro_unconfirmed','lender_provider_case',caseId,{communicationId:id});
      throw new ServiceUnavailableException('Enquiry delivery is unconfirmed. Check the email provider before retrying.');
    }
  }

  async sendReferral(actor: AuthUser, caseId: string) {
    assertAdmin(actor);
    if(!partnerTransportReady())
      throw new ServiceUnavailableException('Partner email sending is not configured. No provider referral email was sent.');
    const result=await this.pool.query(`
      SELECT c.id,c.status,l.id AS lender_id,l.name,l.registration_number,l.ncr_number,l.contact_email,l.contact_phone,
        p.id AS provider_id,p.contact_name,p.contact_email AS provider_email,sp.name AS platform_name,
        ARRAY(SELECT DISTINCT a.agreement_type FROM (
          SELECT a.agreement_type FROM lender_agreements a WHERE a.lender_id=l.id AND a.status='EXECUTED'
          UNION SELECT a.agreement_type FROM platform_agreement_acceptances a WHERE a.lender_id=l.id AND NOT EXISTS (SELECT 1 FROM agreement_register_actions e WHERE e.acceptance_id=a.id AND e.action='WITHDRAW')
          UNION SELECT 'XTRACASH_AGENCY_SAAS'::text WHERE EXISTS(SELECT 1 FROM lender_agency_contracts c WHERE c.lender_id=l.id AND c.superseded_at IS NULL AND (SELECT count(*) FROM lender_agency_signatures s WHERE s.contract_id=c.id)=2)
        ) a) AS agreements,
        (SELECT inbox_address FROM partner_compliance_cases pc WHERE pc.lender_id=l.id AND pc.inbox_enabled=true) AS partner_email,
        (SELECT office_copy_email FROM partner_compliance_cases pc WHERE pc.lender_id=l.id AND pc.inbox_enabled=true) AS office_copy_email
      FROM lender_provider_cases c JOIN lender_orgs l ON l.id=c.lender_id
      JOIN service_providers p ON p.id=c.provider_id JOIN service_provider_platforms sp ON sp.id=c.platform_id
      WHERE c.id=$1`,[caseId]);
    if(!result.rowCount) throw new NotFoundException('Provider onboarding case not found.');
    const c=result.rows[0];
    if(c.provider_id!=='flexifusions-sa') throw new BadRequestException('Referral email is not enabled for this provider.');
    const required=['XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','NDA_NON_CIRCUMVENTION'];
    const missing=required.filter(v=>!(c.agreements as string[]).includes(v));
    if(missing.length) throw new BadRequestException('Record the lender-specific agency, fee/SLA, data-processing, collection-authority and confidentiality agreements before referral.');
    if(!c.partner_email) throw new BadRequestException('Enable the lender’s approved partner inbox before sending the referral.');
    if(!c.provider_email || !c.contact_email) throw new BadRequestException('Provider and microlender contact emails are required before referral.');
    if(['PROVIDER_APPROVED','SANDBOX','PRODUCTION_REVIEW','PRODUCTION_APPROVED','DECLINED','PAUSED','CLOSED'].includes(c.status))
      throw new BadRequestException('This case is already past the referral stage or closed.');
    const subject=`Microlender onboarding referral — ${c.name} [${String(c.id).slice(0,8)}]`;
    const id=randomUUID();
    await this.pool.query(`INSERT INTO provider_communications(id,case_id,provider_id,channel,recipient,subject,status,sent_by)
      VALUES($1,$2,$3,'EMAIL',$4,$5,'QUEUED',$6)`,[id,caseId,c.provider_id,c.provider_email,subject,actor.id]);
    const textBody=[
      `Hello ${c.contact_name || 'FlexiFusions onboarding team'},`,
      '',
      `XTRA-CASH is referring ${c.name} for a separate microlender onboarding assessment for ${c.platform_name}.`,
      '',
      `Legal name: ${c.name}`,
      `Company registration: ${c.registration_number || 'To be supplied directly by the lender'}`,
      `Applicable credit-provider reference: ${c.ncr_number || 'To be supplied directly by the lender'}`,
      `Lender correspondence: ${c.partner_email}`,
      `XTRA-CASH case reference: ${c.id}`,
      '',
      'Please issue the lender-specific secure application link, current checklist, required direct agreements, applicable product eligibility and sandbox/API onboarding instructions to the lender contact above.',
      'The lender will submit its own application and contract directly with FlexiFusions. No identity, bank evidence, customer records or payment credentials are attached to this referral.',
      '',
      'Regards,',
      'XTRA-CASH Partner Onboarding'
    ].join('\n');
    try {
      const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.PARTNER_RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'xtra-provider-referral/'+id},body:JSON.stringify({from:c.partner_email,to:[c.provider_email],reply_to:c.partner_email,...((c.office_copy_email||correspondenceCopy(c.lender_id))?{cc:[c.office_copy_email||correspondenceCopy(c.lender_id)]}:{}),subject,text:textBody,html:`<div style="font-family:Arial,sans-serif;color:#1b1030;line-height:1.55"><h2 style="color:#a617d3">Microlender onboarding referral</h2><pre style="white-space:pre-wrap;font:inherit">${html(textBody)}</pre></div>`}),signal:AbortSignal.timeout(7000)});
      if(!response.ok) throw new Error('EMAIL_HTTP_'+response.status);
      const sent=await response.json() as {id?:string};
      if(!sent.id) throw new Error('EMAIL_RESPONSE');
      await this.pool.query("UPDATE provider_communications SET status='SENT',provider_message_id=$1,sent_at=now() WHERE id=$2",[sent.id,id]);
      await this.pool.query("UPDATE lender_provider_cases SET status='SUBMITTED_TO_PROVIDER',next_action='FlexiFusions to issue its secure lender-specific application and checklist.',updated_by=$1,updated_at=now() WHERE id=$2",[actor.id,caseId]);
      await this.audit.log(actor,'provider.referral_email_sent','lender_provider_case',caseId,{ providerMessageId:sent.id, platform:c.platform_name });
      return { status:'SENT', providerMessageId:sent.id, recipient:c.provider_email };
    } catch (cause) {
      const code=cause instanceof Error && /^EMAIL_/.test(cause.message)?cause.message:'PROVIDER_UNAVAILABLE';
      await this.pool.query("UPDATE provider_communications SET status='FAILED',error_code=$1 WHERE id=$2",[code,id]);
      throw new ServiceUnavailableException('FlexiFusions could not be reached by email. The referral remains recorded; no provider approval or onboarding completion is implied.');
    }
  }
}

@Roles('ADMIN','SUPER_ADMIN')
@Controller('admin')
export class ProviderOnboardingController {
  constructor(private service: ProviderOnboardingService) {}

  @Get('service-providers') providers(@CurrentUser() actor:AuthUser) { return this.service.providers(actor); }
  @Put('service-providers/:providerId') updateProvider(@CurrentUser() actor:AuthUser,@Param('providerId') id:string,@Body() body:unknown) {
    const input=parse(z.object({commercialStatus:z.enum(['DISCOVERED','OUTREACH','ONBOARDING','CONTRACTED','SUSPENDED']),commercialEvidenceUrl:z.string().url().max(2000).optional(),contactName:z.string().trim().min(2).max(160),contactEmail:z.email().max(254),contactPhone:z.string().trim().max(30).optional(),notes:z.string().trim().max(3000).default('')}).strict(),body);
    return this.service.updateProvider(actor,id,input);
  }
  @Get('provider-onboarding/cases') cases(@CurrentUser() actor:AuthUser) { return this.service.cases(actor); }
  @Get('lenders/:lenderId/provider-cases') lenderCases(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string) { return this.service.cases(actor,lenderId); }
  @Post('lenders/:lenderId/provider-cases') createCase(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Body() body:unknown) {
    const input=parse(z.object({platformId:z.string().min(1).max(120)}).strict(),body);
    return this.service.createCase(actor,{lenderId,...input});
  }
  @Get('provider-onboarding/cases/:caseId/documents') caseDocuments(@CurrentUser() actor:AuthUser,@Param('caseId') id:string) { return this.service.caseDocuments(actor,id); }
  @Post('provider-onboarding/cases/:caseId/documents') linkDocument(@CurrentUser() actor:AuthUser,@Param('caseId') id:string,@Body() body:unknown) {
    const input=parse(z.object({sourceKind:z.enum(['ACCREDITATION','AGREEMENT','LEGAL_ACCEPTANCE']),documentId:z.string().uuid(),requiredByProvider:z.boolean().default(false)}).strict(),body);
    return this.service.linkCaseDocument(actor,id,input);
  }
  @Put('provider-onboarding/cases/:caseId/documents/:documentId') updateDocument(@CurrentUser() actor:AuthUser,@Param('caseId') id:string,@Param('documentId') documentId:string,@Body() body:unknown) {
    const input=parse(z.object({status:z.enum(['READY','SUBMITTED_TO_PROVIDER','ACCEPTED_BY_PROVIDER','REJECTED_BY_PROVIDER','NOT_REQUIRED']),providerReference:z.string().trim().max(150).optional(),note:z.string().trim().max(1500).default('')}).strict(),body);
    return this.service.updateCaseDocument(actor,id,documentId,input);
  }
  @Post('provider-onboarding/cases/:caseId/share-documents')
  shareDocuments(@CurrentUser() actor:AuthUser,@Param('caseId') id:string,@Body() body:unknown){
    const input=parse(z.object({documents:z.array(z.object({sourceKind:z.enum(['ACCREDITATION','AGREEMENT','LEGAL_ACCEPTANCE']),documentId:z.string().uuid()}).strict()).min(1).max(12)}).strict(),body);
    throw new BadRequestException('Open Payment Partner Correspondence to draft, review and send these files.');
  }
  @Get('provider-onboarding/cases/:caseId/email-settings')
  packageEmailSettings(@CurrentUser() actor:AuthUser,@Param('caseId') id:string){return this.service.packageEmailSettings(actor,id);}
  @Post('provider-onboarding/cases/:caseId/documents/send') sendDocuments(@CurrentUser() actor:AuthUser,@Param('caseId') id:string,@Body() body:unknown) {
    const input=parse(z.object({recipient:z.email().max(254),documentIds:z.array(z.string().uuid()).min(1).max(12)}).strict(),body);
    throw new BadRequestException('Open Payment Partner Correspondence to review and explicitly send the email.');
  }
  @Put('provider-platforms/:platformId') updatePlatform(@CurrentUser() actor:AuthUser,@Param('platformId') id:string,@Body() body:unknown) {
    const input=parse(z.object({status:z.enum(['PROPOSAL_ONLY','CONFIRMATION_REQUIRED','CONFIRMED','SANDBOX_READY','PRODUCTION_APPROVED','SUSPENDED']),sourceNote:z.string().trim().min(3).max(2000),evidenceUrl:z.string().url().max(2000).optional()}).strict(),body);
    return this.service.updatePlatform(actor,id,input);
  }
  @Put('provider-onboarding/cases/:caseId') updateCase(@CurrentUser() actor:AuthUser,@Param('caseId') id:string,@Body() body:unknown) {
    const input=parse(z.object({status,providerReference:safeText(120).optional(),secureIntakeUrl:z.string().url().max(2000).optional(),nextAction:z.string().trim().min(3).max(500),notes:z.string().trim().max(3000).default('')}).strict(),body);
    return this.service.updateCase(actor,id,input);
  }
  @Post('provider-onboarding/cases/:caseId/referral-email') sendReferral(@CurrentUser() actor:AuthUser,@Param('caseId') id:string) { return this.service.sendReferral(actor,id); }
  @Post('provider-onboarding/cases/:caseId/intro-email') sendIntro(@CurrentUser() actor:AuthUser,@Param('caseId') id:string) { return this.service.sendIntro(actor,id); }
  @Get('lenders/:lenderId/agreements') agreements(@CurrentUser() actor:AuthUser,@Param('lenderId') id:string) { return this.service.agreements(actor,id); }
  @Post('lenders/:lenderId/agreements')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:4*1024*1024}}))
  addAgreement(@CurrentUser() actor:AuthUser,@Param('lenderId') id:string,@Body() body:unknown,@UploadedFile() file?:Express.Multer.File) {
    const input=parse(z.object({agreementType,title:z.string().trim().min(3).max(200),version:z.string().trim().min(1).max(30),status:z.enum(['DRAFT','LEGAL_REVIEW','READY_TO_SIGN','SENT_FOR_SIGNATURE','PARTIALLY_SIGNED','EXECUTED','REJECTED','SUPERSEDED']),signedBy:z.string().trim().min(2).max(160).optional(),signedAt:z.string().datetime().optional(),notes:z.string().trim().max(3000).default(''),sourceLink:z.string().url().max(2000).optional()}).strict(),body);
    return this.service.addAgreement(actor,id,input,file);
  }
  @Get('lenders/:lenderId/agreements/:agreementId/file')
  @Header('Cache-Control','private, no-store')
  async agreementFile(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Param('agreementId') agreementId:string,@Res() res:Response) {
    const result=await this.service.agreementFile(actor,lenderId,agreementId);
    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition',`inline; filename="${encodeURIComponent(result.name)}"`);
    res.send(result.buffer);
  }
}
