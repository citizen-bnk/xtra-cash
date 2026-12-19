import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Injectable, NotFoundException, Param, Post, Res, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { and, arrayContains, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { companyAddress, companySender } from '../common/company-email-directory';
import { InjectDb } from '../common/db.module';
import type { Db, DbOrTx } from '../db/client';
import { lenderOrgs, users } from '../db/schema';
import { parse } from '../payday/payday.dto';
import { makeAgencyPdf, makeAgencyDocx, validateContractText } from './agency-exports';
import { PDFDocument } from 'pdf-lib';
import { encryptIdentity, decryptIdentity } from '../auth/identity-crypto';
import { validateSignature } from '../auth/signature-image';

const safeLine = (max: number) => z.string().trim().min(2).max(max).regex(/^[^\u0000-\u001f\u007f]+$/u);
const preciousSource = {
  version: 'XC-PAH-001 v1.0',
  sha256: '947ad540982fb61e14b93831c5ce72b138f2b7196dac75776b0ae49452a5570b',
  url: 'https://drive.google.com/file/d/1m4ERkwWg8dCFCFgXNJgANXbhYcGCvWRN/view',
};
const isPrecious = (registration: string | null | undefined) => registration?.replace(/\s/g,'') === '2015/391145/07';
const issueInput = z.object({
  terms: z.string().trim().min(150).max(22000).transform(v => v.replace(/\r\n/g, '\n')),
  version: safeLine(80), legalApprovalRef: safeLine(150).optional(),
  lenderAuthorityRef: safeLine(150).optional(), platformAuthorityRef: safeLine(150).optional(),
  sourcePdfBase64: z.string().max(2_800_000).optional(),
  replaceDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  platformUserId: z.string().uuid().optional(),
  approved: z.literal(true),
}).strict();
const approvedTemplate = issueInput.pick({version:true,terms:true,legalApprovalRef:true});
function configuredTemplate() {
  if (!enabled() || !process.env.LENDER_AGENCY_APPROVED_TEMPLATE) return undefined;
  try {
    const rendered = approvedTemplate.safeParse(JSON.parse(process.env.LENDER_AGENCY_APPROVED_TEMPLATE));
    return rendered.success ? rendered.data : undefined;
  } catch {
    return undefined;
  }
}
const consent = z.object({
  contractId: z.string().uuid(), digest: z.string().regex(/^[0-9a-f]{64}$/),
  accept: z.literal(true), signature: z.string().max(180000), saveProfile: z.boolean().default(false), initials:z.string().trim().regex(/^[A-Za-z]{1,8}$/).optional(),
}).strict();
const id = (input: string) => parse(z.string().uuid(), input);
const enabled = () => process.env.LENDER_AGENCY_ESIGN_ENABLED === 'true';
type Side = 'LENDER' | 'PLATFORM';

export type AgencySnapshot = {
  version: string; terms: string; lenderName: string; lenderCompany: string; ncrNumber: string;
  logoVersionId?: string | null;
  lenderRepresentative: string; platformRepresentative: string;
  lenderAuthorityRef: string; platformAuthorityRef: string; legalApprovalRef: string;
  sourcePdfBase64?: string; sourceSha256?: string;
};
type Contract = {
  id: string; lender_id: string; lender_user_id: string; platform_user_id: string; snapshot: AgencySnapshot;
  digest: string; issued_at: Date;
};
export type AgencySignature = { side: Side; user_id: string; mark: string; signed_at: Date; authentication_at: Date };
const integrity = (snapshot: AgencySnapshot, contractId: string, lenderUser: string, platformUser: string) => {
  const ordered = Object.fromEntries(Object.entries(snapshot).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0));
  return createHash('sha256').update(JSON.stringify([contractId, lenderUser, platformUser, ordered])).digest('hex');
};
const platformRole = (actor: AuthUser) => actor.roles.includes('SUPER_ADMIN');
function realSession(actor: AuthUser) {
  if (actor.supportSessionId) throw new ForbiddenException('Support sessions cannot access signing records.');
}
function freshSession(actor: AuthUser) {
  realSession(actor);
  const seconds = Math.floor(Date.now() / 1000);
  if (!actor.sessionId || !actor.authenticatedAt || seconds - actor.authenticatedAt > 300 || actor.authenticatedAt > seconds + 10)
    throw new ForbiddenException('Sign in again, then return here to confirm this agreement within five minutes.');
  return new Date(actor.authenticatedAt * 1000);
}
function representative(u: { firstName: string; lastName: string }) {
  return parse(safeLine(160), [u.firstName,u.lastName].join(' ').trim());
}

@Injectable()
export class LenderAgencyContracts {
  constructor(@InjectDb() private db: Db, private audit: AuditService) {}

  private async current(tx: DbOrTx, lenderId: string) {
    return (await tx.execute<Contract>(sql`SELECT * FROM lender_agency_contracts
      WHERE lender_id=${lenderId} AND superseded_at IS NULL`)).rows[0];
  }

  private async signatures(tx: DbOrTx, contractId: string) {
    return (await tx.execute<AgencySignature>(sql`SELECT * FROM lender_agency_signatures WHERE contract_id=${contractId} ORDER BY signed_at, side`)).rows;
  }

  private async organisation(tx: DbOrTx, actor: AuthUser, lenderId?: string, lock = false) {
    realSession(actor);
    if (lenderId && !actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN')) throw new ForbiddenException();
    const query = tx.select().from(lenderOrgs).where(lenderId ? eq(lenderOrgs.id, lenderId) : eq(lenderOrgs.ownerUserId, actor.id));
    const [lender] = lock ? await query.for('update') : await query;
    return lender;
  }

  private async notify(tx: DbOrTx, userId: string, key: string, title: string, body: string, office = false, lenderId = '') {
    await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
      VALUES(${userId},${key},${title},${body},${(office ? '/lenders/' + lenderId : '/lender/accreditation')+'#agency-agreement'},'Open agreement',${office ? 'Admin' : 'Lender'})`);
  }

  async read(actor: AuthUser, lenderId?: string) {
    const org = await this.organisation(this.db, actor, lenderId);
    if (!org || (!org.agencyOnboarding && org.accreditationStatus !== 'ACCREDITED')) return { planned: false, enabled: !!lenderId && enabled() };
    const c = await this.current(this.db, org.id);
    if (!c) {
      const template=configuredTemplate();
      return { planned: true, enabled: enabled(),
        ...(template && lenderId ? { template } : {}),
        ...(template && !lenderId ? { preview: { version:template.version, terms:template.terms, lenderName:org.name, lenderCompany:org.registrationNumber, ncrNumber:org.ncrNumber } } : {}),
      };
    }
    const side = !lenderId && actor.id === c.lender_user_id ? 'LENDER' :
      lenderId && actor.id === c.platform_user_id ? 'PLATFORM' : null;
    const marks = await this.signatures(this.db,c.id);
    const pendingAuthorization=(await this.db.execute<{side:Side;expires_at:Date}>(sql`
      SELECT side,expires_at FROM agreement_sign_authorizations WHERE contract_id=${c.id}
      AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>now() LIMIT 1`)).rows[0];
    const { sourcePdfBase64: _privateSource, ...publicSnapshot } = c.snapshot;
    return { planned: true, enabled: enabled(), id: c.id, digest: c.digest, snapshot: publicSnapshot,
      side, pendingAuthorization:pendingAuthorization ? {side:pendingAuthorization.side,expiresAt:pendingAuthorization.expires_at} : null, signatures: marks.map(m => ({ side:m.side, signedAt:m.signed_at })),
      canSign: enabled() && !!side && !marks.some(m => m.side === side) &&
        (side !== 'PLATFORM' || marks.some(m => m.side === 'LENDER')) };
  }

  async signatories(actor:AuthUser,lenderId:string) {
    if(!platformRole(actor))throw new ForbiddenException();
    const org=await this.organisation(this.db,actor,lenderId);
    if(!org || (!org.agencyOnboarding && org.accreditationStatus !== 'ACCREDITED'))throw new NotFoundException('Lender onboarding record not found.');
    const lender=await this.db.query.users.findFirst({where:and(eq(users.id,org.ownerUserId),eq(users.status,'ACTIVE'))});
    const platform=(await this.db.select({id:users.id,firstName:users.firstName,lastName:users.lastName,email:users.email})
      .from(users).where(and(eq(users.status,'ACTIVE'),arrayContains(users.roles,['SUPER_ADMIN']))).limit(100))
      .filter(u=>u.id!==org.ownerUserId);
    const describe=(u:typeof platform[number])=>({id:u.id,name:[u.firstName,u.lastName].join(' ').trim(),email:u.email});
    const current=await this.current(this.db,org.id);
    return {lender:lender&&lender.roles.includes('LENDER')?describe(lender):null,platform:platform.map(describe),defaultPlatformId:current?.platform_user_id??actor.id,
      documentTitle:'Limited credit agency and software services agreement — '+org.name,
      ...(isPrecious(org.registrationNumber) ? { sourceCandidate: preciousSource } : {})};
  }

  async listForLender(actor:AuthUser,lenderId:string) {
    realSession(actor);
    if(!actor.roles.some(role=>role==='ADMIN'||role==='SUPER_ADMIN')) throw new ForbiddenException();
    return (await this.db.execute(sql`SELECT c.id,c.snapshot->>'version' AS version,c.issued_at,c.superseded_at,
      (SELECT count(*)::int FROM lender_agency_signatures s WHERE s.contract_id=c.id) AS signatures,
      (SELECT count(*)::int FROM lender_agency_downloads d WHERE d.contract_id=c.id) AS downloads,
      (SELECT reason FROM agreement_register_actions e WHERE e.agency_contract_id=c.id AND e.action='WITHDRAW' ORDER BY e.created_at DESC LIMIT 1) AS withdrawal_reason
      FROM lender_agency_contracts c WHERE c.lender_id=${lenderId} ORDER BY c.issued_at DESC`)).rows;
  }

  async listAll(actor:AuthUser) {
    realSession(actor);
    if(!actor.roles.some(role=>role==='ADMIN'||role==='SUPER_ADMIN')) throw new ForbiddenException();
    const [agency,uploaded,loans]=await Promise.all([
      this.db.execute(sql`SELECT c.id,c.lender_id,l.name AS lender_name,c.snapshot->>'version' AS version,c.digest,c.issued_at,c.superseded_at,
        (SELECT reason FROM agreement_register_actions e WHERE e.agency_contract_id=c.id AND e.action='WITHDRAW' ORDER BY e.created_at DESC LIMIT 1) AS withdrawal_reason,
        (SELECT count(*)::int FROM lender_agency_signatures s WHERE s.contract_id=c.id) AS signatures,
        (SELECT count(*)::int FROM lender_agency_downloads d WHERE d.contract_id=c.id) AS downloads
        FROM lender_agency_contracts c JOIN lender_orgs l ON l.id=c.lender_id ORDER BY c.issued_at DESC`),
      this.db.execute(sql`SELECT a.id,a.lender_id,l.name AS lender_name,a.agreement_type,a.title,a.version,a.status,a.original_name,a.source_link,a.signed_by,a.signed_at,a.created_at,
        (a.storage_key IS NOT NULL) AS has_file FROM lender_agreements a JOIN lender_orgs l ON l.id=a.lender_id ORDER BY a.updated_at DESC`),
      this.db.execute(sql`SELECT a.id,a.application_id,a.status,a.digest,a.created_at,l.name AS lender_name,
        concat_ws(' ',u.first_name,u.last_name) AS borrower_name,a.signature_protocol,
        (SELECT s.signed_at FROM personal_lender_signatures s WHERE s.agreement_id=a.id AND s.digest=a.digest) AS lender_signed_at,
        a.accepted_at FROM personal_agreements a JOIN lender_orgs l ON l.id=a.lender_id
        JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 500`),
    ]);
    return {agencyContracts:agency.rows,uploadedAgreements:uploaded.rows,loanAgreements:loans.rows};
  }

  issue(actor: AuthUser, lenderId: string, input: z.infer<typeof issueInput>) {
    if (!enabled() || !platformRole(actor)) throw new ForbiddenException('This signing workflow is not enabled.');
    freshSession(actor);
    return this.db.transaction(async tx => {
      const org = await this.organisation(tx,actor,lenderId,true);
      if (!org || (!org.agencyOnboarding && org.accreditationStatus !== 'ACCREDITED')) throw new NotFoundException('An accredited lender or lender onboarding record is required.');
      if (!org.registrationNumber || !org.ncrNumber || org.ownerUserId === actor.id)
        throw new BadRequestException('Confirm the lender registration and select separate company representatives.');
      const claimed = await tx.execute(sql`SELECT id FROM lender_onboarding_invites WHERE lender_id=${org.id} AND claimed_at IS NOT NULL LIMIT 1`);
      const lu = await tx.query.users.findFirst({where:eq(users.id,org.ownerUserId)});
      const pu = await tx.query.users.findFirst({where:eq(users.id,input.platformUserId??actor.id)});
      if ((org.agencyOnboarding && !claimed.rows.length) || !lu?.roles.includes('LENDER') || lu.status !== 'ACTIVE' || !pu || pu.status!=='ACTIVE' || !pu.roles.includes('SUPER_ADMIN') || pu.id===lu.id)
        throw new BadRequestException('The invited representative must claim their lender account first.');
      let source: {sourcePdfBase64: string; sourceSha256: string} | undefined;
      if (input.sourcePdfBase64) {
        const bytes = Buffer.from(input.sourcePdfBase64, 'base64');
        if (bytes.length > 2_000_000 || bytes.subarray(0,5).toString() !== '%PDF-')
          throw new BadRequestException('Upload a valid PDF under 2 MB.');
        try {
          const pdf = await PDFDocument.load(bytes);
          if (!pdf.getPageCount()) throw new Error();
        } catch { throw new BadRequestException('The original PDF could not be opened.'); }
        source = {sourcePdfBase64: bytes.toString('base64'), sourceSha256: createHash('sha256').update(bytes).digest('hex')};
      }
      if (isPrecious(org.registrationNumber) && (!source || source.sourceSha256 !== preciousSource.sha256 || input.version !== preciousSource.version))
        throw new BadRequestException('Use the exact XC-PAH-001 v1.0 reference PDF. Its fingerprint must match the approval records.');
      const previous = await this.current(tx,org.id);
      if (previous) {
        if (input.replaceDigest !== previous.digest || (await this.signatures(tx,previous.id)).length === 2)
          throw new ConflictException('Refresh this record. A fully signed agreement cannot be replaced.');
        await tx.execute(sql`UPDATE lender_agency_contracts SET superseded_at=now() WHERE id=${previous.id}`);
        await this.audit.log(actor,'lender.agency_contract_superseded','lender',org.id,{contractId:previous.id,digest:previous.digest},tx);
      }
      const logo = (await tx.execute<{active_logo_version:string|null}>(sql`SELECT active_logo_version FROM lender_orgs WHERE id=${org.id}`)).rows[0];
      const contractId = randomUUID();
      const snapshot: AgencySnapshot = {
        ...source,
        logoVersionId: logo?.active_logo_version ?? null,
        version:input.version, terms:input.terms, lenderName:org.name, lenderCompany:org.registrationNumber, ncrNumber:org.ncrNumber,
        lenderRepresentative:representative(lu), platformRepresentative:representative(pu),
        lenderAuthorityRef:input.lenderAuthorityRef ?? 'LENDER-AUTH-'+contractId,
        platformAuthorityRef:input.platformAuthorityRef ?? 'PLATFORM-AUTH-'+contractId,
        legalApprovalRef:input.legalApprovalRef ?? 'LEGAL-REVIEW-'+contractId,
      };
      await validateContractText(Object.entries(snapshot).filter(([key])=>key!=='sourcePdfBase64').map(([,v])=>v).filter((v): v is string => typeof v === 'string'));
      const digest = integrity(snapshot, contractId, lu.id, pu.id);
      await tx.execute(sql`INSERT INTO lender_agency_contracts(id,lender_id,lender_user_id,platform_user_id,snapshot,digest)
        VALUES(${contractId},${lenderId},${lu.id},${pu.id},${JSON.stringify(snapshot)}::jsonb,${digest})`);
      await this.notify(tx,lu.id,'agency-issued:'+contractId,'Agency agreement ready for review',
        'Sign in to review the exact version and sign for your company if authorised. No payment services are being activated.');
      await this.audit.log(actor,'lender.agency_contract_issued','lender',org.id,{contractId,digest,version:input.version},tx);
      return { id:contractId,digest };
    });
  }

  async sign(actor: AuthUser, lenderId: string | undefined, input: z.infer<typeof consent>, authorizationId?:string) {
    if (!enabled()) throw new ForbiddenException('Electronic signing is not enabled.');
    const authenticatedAt = authorizationId ? new Date(actor.authenticatedAt! * 1000) : freshSession(actor);
    const signature=validateSignature(input.signature);
    try {
      const check=await PDFDocument.create();
      await check.embedPng(Buffer.from(signature.split(',')[1],'base64'));
    } catch { throw new BadRequestException('The signature image could not be read. Draw it again.'); }
    const image = encryptIdentity(signature);
    return this.db.transaction(async tx => {
      const org = await this.organisation(tx,actor,lenderId,true);
      if (!org || (!org.agencyOnboarding && org.accreditationStatus !== 'ACCREDITED')) throw new NotFoundException();
      const contract = await this.current(tx,org.id);
      if (!contract || contract.id !== input.contractId || contract.digest !== input.digest)
        throw new ConflictException('The agreement changed. Open and review the current version.');
      const locked=await tx.execute(sql`SELECT id FROM lender_agency_contracts WHERE id=${contract.id} AND superseded_at IS NULL FOR UPDATE`);
      if(!locked.rows.length)throw new ConflictException('The agreement was withdrawn.');
      if (integrity(contract.snapshot,contract.id,contract.lender_user_id,contract.platform_user_id) !== contract.digest)
        throw new ConflictException('The agreement could not be verified. Contact compliance.');
      if (org.ownerUserId !== contract.lender_user_id || org.name !== contract.snapshot.lenderName ||
          org.registrationNumber !== contract.snapshot.lenderCompany || org.ncrNumber !== contract.snapshot.ncrNumber)
        throw new ConflictException('Company details changed. Ask compliance to reissue the agreement.');
      const side: Side = lenderId ? 'PLATFORM' : 'LENDER';
      const authId = side === 'LENDER' ? contract.lender_user_id : contract.platform_user_id;
      if (authId !== actor.id) throw new ForbiddenException('Only the named representative may sign for this company.');
      const name = side === 'LENDER' ? contract.snapshot.lenderRepresentative : contract.snapshot.platformRepresentative;
      const account = await tx.query.users.findFirst({where:and(eq(users.id,actor.id),eq(users.status,'ACTIVE'))});
      if (!account || (side==='PLATFORM' && !account.roles.includes('SUPER_ADMIN')) || (side==='LENDER' && !account.roles.includes('LENDER')) || representative(account) !== name)
        throw new BadRequestException('The named authorised representative must match the active account profile. Ask compliance to correct the agreement if needed.');
      if(authorizationId) {
        const auth=(await tx.execute<{id:string}>(sql`SELECT id FROM agreement_sign_authorizations WHERE id=${authorizationId}
          AND contract_id=${contract.id} AND user_id=${actor.id} AND side=${side} AND digest=${contract.digest}
          AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>now() FOR UPDATE`)).rows[0];
        if(!auth) throw new ConflictException('This signing authorization expired or was revoked.');
      }
      const marks = await this.signatures(tx,contract.id);
      if (marks.some(m=>m.side===side)) return { signed:true, fullySigned:marks.length===2 };
      if (side === 'PLATFORM' && !marks.some(m=>m.side==='LENDER')) throw new ConflictException('The lender must sign first.');
      await tx.execute(sql`INSERT INTO lender_agency_signatures(contract_id,side,user_id,mark,authentication_at,consent_version,image_encrypted,signer_initials)
        VALUES(${contract.id},${side},${actor.id},${name},${authenticatedAt},'agency-image-consent-v2',${image},${input.initials?.toUpperCase()??null})`);
      if(authorizationId) await tx.execute(sql`UPDATE agreement_sign_authorizations SET consumed_at=now() WHERE id=${authorizationId}`);
      if (input.saveProfile) await tx.execute(sql`INSERT INTO user_signatures(user_id,image_encrypted) VALUES(${actor.id},${image})
        ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`);
      await this.audit.log(actor,'lender.agency_contract_signed','lender',org.id,
        {contractId:contract.id,digest:contract.digest,side,consentVersion:'agency-image-consent-v2'},tx);
      return { signed:true, fullySigned:side === 'PLATFORM' };
    });
  }

  async applyAuthorized(actor:AuthUser,lenderId:string|undefined,input:{contractId:string;digest:string;accept:true;initials?:string}) {
    freshSession(actor);
    const side:Side=lenderId?'PLATFORM':'LENDER';
    const auth=(await this.db.execute<{id:string;image_encrypted:string}>(sql`
      SELECT id,image_encrypted FROM agreement_sign_authorizations
      WHERE contract_id=${input.contractId} AND user_id=${actor.id} AND side=${side}
      AND digest=${input.digest} AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>now()
      ORDER BY created_at DESC LIMIT 1`)).rows[0];
    if(!auth) throw new ConflictException('Your signing authorization expired. Add your signature again.');
    return this.sign(actor,lenderId,{...input,signature:decryptIdentity(auth.image_encrypted),saveProfile:false},auth.id);
  }

  async authorize(actor:AuthUser,lenderId:string|undefined,input:z.infer<typeof consent>) {
    if(!enabled()) throw new ForbiddenException('Electronic signing is not enabled.');
    const authenticatedAt=freshSession(actor);
    const signature=validateSignature(input.signature);
    try {const pdf=await PDFDocument.create();await pdf.embedPng(Buffer.from(signature.split(',')[1],'base64'));}
    catch {throw new BadRequestException('The signature image could not be read.');}
    return this.db.transaction(async tx=>{
      const org=await this.organisation(tx,actor,lenderId,true);
      if(!org || (!org.agencyOnboarding && org.accreditationStatus !== 'ACCREDITED')) throw new NotFoundException();
      const c=await this.current(tx,org.id);
      if(!c || c.id!==input.contractId || c.digest!==input.digest ||
        integrity(c.snapshot,c.id,c.lender_user_id,c.platform_user_id)!==c.digest)
        throw new ConflictException('The agreement changed. Review it again.');
      const side:Side=lenderId?'PLATFORM':'LENDER';
      if((side==='LENDER'?c.lender_user_id:c.platform_user_id)!==actor.id) throw new ForbiddenException();
      const marks=await this.signatures(tx,c.id);
      if(marks.some(m=>m.side===side)) throw new ConflictException('You already signed this agreement.');
      const user=await tx.query.users.findFirst({where:and(eq(users.id,actor.id),eq(users.status,'ACTIVE'))});
      if(!user || representative(user)!==(side==='LENDER'?c.snapshot.lenderRepresentative:c.snapshot.platformRepresentative))
        throw new ForbiddenException('The named representative must authorise this signature.');
      await tx.execute(sql`UPDATE agreement_sign_authorizations SET revoked_at=now() WHERE contract_id=${c.id} AND user_id=${actor.id} AND revoked_at IS NULL AND consumed_at IS NULL`);
      const image=encryptIdentity(signature);
      await tx.execute(sql`INSERT INTO agreement_sign_authorizations(contract_id,user_id,side,digest,image_encrypted,authenticated_at,expires_at)
        VALUES(${c.id},${actor.id},${side},${c.digest},${image},${authenticatedAt},now()+interval '24 hours')`);
      if(input.saveProfile) await tx.execute(sql`INSERT INTO user_signatures(user_id,image_encrypted) VALUES(${actor.id},${image}) ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`);
      await this.audit.log(actor,'legal.signature_pre_authorized','lender_agency_contract',c.id,{side,digest:c.digest,expiresInHours:24},tx);
      return {authorized:true};
    });
  }

  async activity(actor:AuthUser,contractId:string) {
    realSession(actor);
    if(!actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN'))throw new ForbiddenException();
    const exists=await this.db.execute(sql`SELECT id FROM lender_agency_contracts WHERE id=${contractId}`);
    if(!exists.rows.length)throw new NotFoundException();
    return (await this.db.execute(sql`
      SELECT 'SIGNED' AS action,s.side AS detail,s.signed_at AS occurred_at FROM lender_agency_signatures s WHERE s.contract_id=${contractId}
      UNION ALL SELECT 'DOWNLOADED',d.format,d.downloaded_at FROM lender_agency_downloads d WHERE d.contract_id=${contractId}
      UNION ALL SELECT 'FORWARD_'||f.status,f.recipient,f.created_at FROM lender_agency_forwards f WHERE f.contract_id=${contractId}
      UNION ALL SELECT e.action,COALESCE(e.reason,e.status),e.created_at FROM agreement_register_actions e WHERE e.agency_contract_id=${contractId}
      UNION ALL SELECT e.event_type,COALESCE(
        (SELECT string_agg(d.channel||': '||d.status, ', ' ORDER BY d.channel)
         FROM notification_deliveries d WHERE d.notification_id=e.notification_id),
        'Recorded') AS detail,e.occurred_at FROM agreement_workflow_events e WHERE e.contract_id=${contractId}
      UNION ALL SELECT 'SIGNATURE_AUTHORIZED',CASE WHEN consumed_at IS NOT NULL THEN 'Applied'
        WHEN revoked_at IS NOT NULL THEN 'Revoked' WHEN expires_at<=now() THEN 'Expired' ELSE 'Awaiting request' END,created_at
        FROM agreement_sign_authorizations WHERE contract_id=${contractId}
      ORDER BY occurred_at DESC`)).rows;
  }

  async requestSignature(actor:AuthUser,contractId:string) {
    if (!platformRole(actor)) throw new ForbiddenException();
    freshSession(actor);
    if (!enabled()) throw new ForbiddenException('Electronic signing is not enabled.');
    if (!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL)
      throw new ServiceUnavailableException('Signing emails are not configured.');
    const request = await this.db.transaction(async tx => {
      const c=(await tx.execute<Contract & {superseded_at:Date|null}>(sql`SELECT * FROM lender_agency_contracts WHERE id=${contractId} FOR UPDATE`)).rows[0];
      if(!c || c.superseded_at) throw new ConflictException('This agreement is no longer active.');
      const marks=await this.signatures(tx,c.id);
      if(marks.length===2) throw new ConflictException('Both representatives have already signed.');
      const side:Side=marks.some(m=>m.side==='LENDER')?'PLATFORM':'LENDER';
      const userId=side==='LENDER'?c.lender_user_id:c.platform_user_id;
      const user=await tx.query.users.findFirst({where:and(eq(users.id,userId),eq(users.status,'ACTIVE'))});
      if(!user) throw new ConflictException('The named signatory is not active. Reissue the agreement with an authorised representative.');
      const recent=await tx.execute(sql`SELECT id FROM agreement_register_actions WHERE agency_contract_id=${c.id} AND signatory_id=${userId} AND action='REQUEST_SIGNATURE' AND status IN ('QUEUED','SENT') AND created_at > now()-interval '15 minutes' LIMIT 1`);
      if(recent.rows.length) throw new ConflictException('A request was already sent recently. Please wait 15 minutes before sending another.');
      const event=(await tx.execute<{id:string}>(sql`INSERT INTO agreement_register_actions(agency_contract_id,actor_id,action,signatory_id,status) VALUES(${c.id},${actor.id},'REQUEST_SIGNATURE',${userId},'QUEUED') RETURNING id`)).rows[0]!;
      await this.notify(tx,userId,'agency-sign-request:'+event.id,'Agreement signature requested','Open the agreement to review and sign.',side==='PLATFORM',c.lender_id);
      return {eventId:event.id,email:user.email,side,lenderId:c.lender_id};
    });
    const authorization=(await this.db.execute<{id:string;user_id:string;digest:string;image_encrypted:string;authenticated_at:Date;email:string|null}>(sql`SELECT a.*,u.email FROM agreement_sign_authorizations a
      JOIN users u ON u.id=a.user_id JOIN lender_agency_contracts c ON c.id=a.contract_id
      WHERE a.contract_id=${contractId} AND a.side=${request.side} AND a.revoked_at IS NULL AND a.consumed_at IS NULL AND a.expires_at>now() LIMIT 1`)).rows[0];
    if(authorization) {
      const signer:AuthUser={id:authorization.user_id,email:authorization.email,roles:request.side==='PLATFORM'?['SUPER_ADMIN']:['LENDER'],
        authenticatedAt:Math.floor(new Date(authorization.authenticated_at).getTime()/1000)};
      try {
        await this.sign(signer,request.side==='PLATFORM'?request.lenderId:undefined,{contractId,digest:authorization.digest,accept:true,
          signature:decryptIdentity(authorization.image_encrypted),saveProfile:false},authorization.id);
        await this.db.execute(sql`UPDATE agreement_register_actions SET status='RECORDED' WHERE id=${request.eventId}`);
        await this.audit.log(actor,'legal.pre_authorized_signature_applied','lender_agency_contract',contractId,{side:request.side,authorizationId:authorization.id});
        return {sent:false,signed:true};
      } catch {
        await this.db.execute(sql`UPDATE agreement_register_actions SET status='FAILED' WHERE id=${request.eventId}`);
        throw new ConflictException('The pre-authorized signature could not be applied. Ask the signatory to review the agreement.');
      }
    }
    if(!request.email){
      await this.db.execute(sql`UPDATE agreement_register_actions SET status='FAILED' WHERE id=${request.eventId}`);
      throw new ConflictException('The signatory needs a verified email address before a request can be sent.');
    }
    const origin=request.side==='PLATFORM' ? process.env.ADMIN_APP_URL||'https://admin.xtra-cash.com' : process.env.CUSTOMER_APP_URL||'https://xtra-cash.com';
    const link=new URL(request.side==='PLATFORM'?'/lenders/'+request.lenderId:'/lender/accreditation',origin);
    link.hash='agency-agreement';
    let messageId:string|undefined;
    try {
      if(link.protocol!=='https:') throw new Error('HTTPS required');
      const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'agreement-sign/'+request.eventId},body:JSON.stringify({from:companySender('partners'),to:[request.email],reply_to:companyAddress('partners'),subject:'XTRA-CASH agreement ready to sign',text:'Please sign in to XTRA-CASH to review and sign your agreement: '+link.toString()}),signal:AbortSignal.timeout(12000)});
      if(response.ok) messageId=(await response.json() as {id?:string}).id;
    } catch { /* Record delivery failure without exposing provider details. */ }
    await this.db.execute(sql`UPDATE agreement_register_actions SET status=${messageId?'SENT':'FAILED'},provider_message_id=${messageId||null} WHERE id=${request.eventId}`);
    await this.audit.log(actor,'legal.signature_requested','lender_agency_contract',contractId,{eventId:request.eventId,side:request.side,emailAccepted:!!messageId});
    if(!messageId) throw new ServiceUnavailableException('The in-app request was recorded, but email could not be sent. Check email delivery and retry.');
    return {sent:true};
  }

  async withdraw(actor:AuthUser,contractId:string,reason:string) {
    if(!platformRole(actor)) throw new ForbiddenException();
    freshSession(actor);
    return this.db.transaction(async tx=>{
      const c=(await tx.execute<Contract & {superseded_at:Date|null}>(sql`SELECT * FROM lender_agency_contracts WHERE id=${contractId} FOR UPDATE`)).rows[0];
      if(!c || c.superseded_at) throw new ConflictException('This agreement is already withdrawn or superseded.');
      await tx.execute(sql`UPDATE lender_agency_contracts SET superseded_at=now() WHERE id=${contractId}`);
      await tx.execute(sql`INSERT INTO agreement_register_actions(agency_contract_id,actor_id,action,status,reason) VALUES(${contractId},${actor.id},'WITHDRAW','RECORDED',${reason})`);
      await this.audit.log(actor,'legal.agreement_withdrawn','lender_agency_contract',contractId,{reason,digest:c.digest},tx);
      return {withdrawn:true};
    });
  }

  async download(actor: AuthUser, lenderId: string | undefined, contractId: string, format: string, recordDownload = true) {
    if (format !== 'pdf' && format !== 'docx') throw new NotFoundException();
    const org = await this.organisation(this.db,actor,lenderId);
    if (!org || (!org.agencyOnboarding && org.accreditationStatus !== 'ACCREDITED')) throw new NotFoundException();
    const c = (await this.db.execute<Contract & {superseded_at:Date | null}>(sql`SELECT * FROM lender_agency_contracts
      WHERE id=${contractId} AND lender_id=${org.id}`)).rows[0];
    if (!c || (lenderId === undefined && c.lender_user_id !== actor.id)) throw new NotFoundException();
    if (integrity(c.snapshot,c.id,c.lender_user_id,c.platform_user_id) !== c.digest) throw new ConflictException('Agreement check failed.');
    const marks = await this.signatures(this.db,c.id);
    const withdrawn=c.superseded_at ? (await this.db.execute(sql`SELECT id FROM agreement_register_actions WHERE agency_contract_id=${c.id} AND action='WITHDRAW' LIMIT 1`)).rows.length>0 : false;
    const status = withdrawn ? 'WITHDRAWN from platform use' : c.superseded_at ? 'SUPERSEDED (not operative)' : marks.length === 2 ? 'EXECUTED (payments not activated)' : marks.length ? 'PARTIALLY SIGNED' : 'ISSUED FOR SIGNATURE';
    const s = c.snapshot;
    const lines = [
      'Limited credit agency and software services agreement', status,
      'Version: '+s.version, 'Agreement ID: '+c.id, 'Contract snapshot SHA-256: '+c.digest,
      'Issued UTC: '+new Date(c.issued_at).toISOString(), '',
      'Lender: '+s.lenderName+' | CIPC '+s.lenderCompany+' | '+s.ncrNumber,
      'Platform: XTRA-CASH (Pty) Ltd | CIPC 2025/946610/07',
      'Lender representative: '+s.lenderRepresentative+' | Authority reference: '+s.lenderAuthorityRef,
      'Platform representative: '+s.platformRepresentative+' | Authority reference: '+s.platformAuthorityRef,
      'Legal approval reference: '+s.legalApprovalRef, '',
      ...s.terms.split('\n'), '', 'Electronic signing record',
      ...marks.map(m=>m.side+': '+m.mark+' | '+new Date(m.signed_at).toISOString()+' UTC | explicit consent on the snapshot above'),
      'Consent: each named signatory authenticated recently, consented to this exact agreement snapshot and selected the explicit checkbox to sign electronically for their company.',
      'This generated shareable copy includes the platform-recorded electronic signatures and download audit record. It is not a certificate-based PDF signature.',
      ...(format === 'docx' ? ['Editable reference copy; edits do not change the executed record.'] : []),
    ];
    const logo = s.logoVersionId ? (await this.db.execute<{png:Buffer}>(sql`SELECT png FROM lender_logo_versions
      WHERE id=${s.logoVersionId} AND lender_id=${org.id}`)).rows[0]?.png : undefined;
    if (s.logoVersionId && !logo) throw new ConflictException('The issued logo version is unavailable.');
    const brand = Object.hasOwn(s,'logoVersionId') ? {name:s.lenderName,logo:logo ? Buffer.from(logo) : undefined} : undefined;
    const imageRows=(await this.db.execute<{side:Side;mark:string;image_encrypted:string|null;signer_initials:string|null}>(sql`SELECT side,mark,image_encrypted,signer_initials FROM lender_agency_signatures WHERE contract_id=${c.id} ORDER BY signed_at,side`)).rows;
    const images=imageRows.filter(m=>m.image_encrypted).map(m=>({label:m.side+': '+m.mark,initials:m.signer_initials,png:Buffer.from(decryptIdentity(m.image_encrypted!).split(',')[1],'base64')}));
    if (s.sourcePdfBase64 && format !== 'pdf')
      throw new BadRequestException('Download the original-preserving PDF for this agreement.');
    let bytes: Uint8Array;
    if (s.sourcePdfBase64 && format === 'pdf') {
      const original = Buffer.from(s.sourcePdfBase64,'base64');
      if (createHash('sha256').update(original).digest('hex') !== s.sourceSha256)
        throw new ConflictException('The original agreement fingerprint could not be verified.');
      const pdf = await PDFDocument.load(original);
      const certificate = await PDFDocument.load(await makeAgencyPdf([
        'Electronic signing record', status, 'Agreement ID: '+c.id,
        'Original PDF SHA-256: '+s.sourceSha256, 'Signing snapshot SHA-256: '+c.digest,
        'Version: '+s.version, 'Lender representative: '+s.lenderRepresentative,
        'Lender authority: '+s.lenderAuthorityRef, 'Platform representative: '+s.platformRepresentative,
        'Platform authority: '+s.platformAuthorityRef, 'Legal approval: '+s.legalApprovalRef,
        ...marks.map(m=>m.side+': '+m.mark+' | '+new Date(m.signed_at).toISOString()+' UTC'),
        'Signatures are recorded against the original PDF fingerprint and the named account consent.',
      ],brand,images));
      for (const page of await pdf.copyPages(certificate,certificate.getPageIndices())) pdf.addPage(page);
      bytes = await pdf.save();
    } else bytes = format === 'pdf' ? await makeAgencyPdf(lines,brand,images) : makeAgencyDocx(lines,brand,images);
    if(recordDownload) {
      await this.db.execute(sql`INSERT INTO lender_agency_downloads(contract_id,lender_id,actor_id,format) VALUES(${c.id},${org.id},${actor.id},${format})`);
      await this.audit.log(actor,'lender.agency_contract_downloaded','lender_agency_contract',c.id,{format,digest:c.digest});
    }
    return bytes;
  }

  async forward(actor:AuthUser, contractId:string, recipient:string) {
    realSession(actor);
    const org=await this.organisation(this.db,actor);
    if(!org) throw new NotFoundException();
    const c=(await this.db.execute<Contract & {superseded_at:Date|null}>(sql`SELECT * FROM lender_agency_contracts
      WHERE id=${contractId} AND lender_id=${org.id} AND lender_user_id=${actor.id}`)).rows[0];
    if(!c || c.superseded_at || (await this.signatures(this.db,c.id)).length!==2)
      throw new ConflictException('Only the current agreement signed by both parties can be forwarded.');
    if(!process.env.RESEND_API_KEY || !process.env.NOTIFICATION_FROM_EMAIL)
      throw new ServiceUnavailableException('Email delivery is not configured.');
    const bytes=await this.download(actor,undefined,c.id,'pdf',false);
    const event=(await this.db.execute<{id:string}>(sql`INSERT INTO lender_agency_forwards(contract_id,actor_id,recipient,status)
      VALUES(${c.id},${actor.id},${recipient},'QUEUED') RETURNING id`)).rows[0];
    let messageId:string|undefined;
    try {
      const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',
        headers:{authorization:'Bearer '+process.env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'agency-forward/'+event.id},
        body:JSON.stringify({from:companySender('partners'),to:[recipient],reply_to:companyAddress('partners'),
          subject:'Signed XTRA-CASH lender agreement',
          text:'A signed agreement has been shared with you through XTRA-CASH. Please find the PDF attached.',
          attachments:[{filename:'XTRA-CASH-signed-agreement.pdf',content:Buffer.from(bytes).toString('base64')}]}),
        signal:AbortSignal.timeout(12000)});
      if(response.ok) messageId=(await response.json() as {id?:string}).id;
    } catch { /* Record the delivery outcome below. */ }
    await this.db.execute(sql`UPDATE lender_agency_forwards SET status=${messageId?'SENT':'FAILED'},provider_message_id=${messageId||null},updated_at=now() WHERE id=${event.id}`);
    await this.audit.log(actor,'lender.agency_contract_forwarded','lender_agency_contract',c.id,{eventId:event.id,recipient,status:messageId?'SENT':'FAILED',digest:c.digest});
    if(!messageId) throw new ServiceUnavailableException('Email could not be confirmed. Check activity before retrying.');
    return {sent:true};
  }
}

function sendDocument(res: Response, bytes: Uint8Array, format: string) {
  res.type(format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Disposition',`attachment; filename="xtra-cash-agency-agreement.${format}"`);
  res.send(Buffer.from(bytes));
}

@Controller('lender/agency-contract')
@Roles('LENDER')
export class LenderAgencyContractController {
  constructor(private agency:LenderAgencyContracts) {}
  @Get() @Header('Cache-Control','private, no-store') read(@CurrentUser() actor:AuthUser) { return this.agency.read(actor); }
  @Post('preauthorize') @Throttle({default:{limit:5,ttl:60000}})
  authorize(@CurrentUser() actor:AuthUser,@Body() input:unknown){return this.agency.authorize(actor,undefined,parse(consent,input));}
  @Get(':contractId/preview') @Header('Cache-Control','private, no-store')
  async preview(@CurrentUser() actor:AuthUser,@Param('contractId') contractId:string,@Res() res:Response) {
    const bytes=await this.agency.download(actor,undefined,id(contractId),'pdf',false);
    res.type('application/pdf');res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Disposition','inline; filename="agreement.pdf"');res.send(Buffer.from(bytes));
  }
  @Post('apply-authorized') @Throttle({default:{limit:5,ttl:60000}})
  applyAuthorized(@CurrentUser() actor:AuthUser,@Body() input:unknown) {
    const data=parse(z.object({contractId:z.string().uuid(),digest:z.string().regex(/^[0-9a-f]{64}$/),accept:z.literal(true),initials:z.string().trim().regex(/^[A-Za-z]{1,8}$/).optional()}).strict(),input);
    return this.agency.applyAuthorized(actor,undefined,data);
  }
  @Post('sign') @Throttle({default:{limit:5,ttl:60000}})
  sign(@CurrentUser() actor:AuthUser,@Body() input:unknown) { return this.agency.sign(actor,undefined,parse(consent,input)); }
  @Post(':contractId/forward') @Throttle({default:{limit:5,ttl:60000}})
  forward(@CurrentUser() actor:AuthUser,@Param('contractId') contractId:string,@Body() input:unknown) {
    const data=parse(z.object({email:z.string().trim().email().max(254),confirmed:z.literal(true)}).strict(),input);
    return this.agency.forward(actor,id(contractId),data.email);
  }
  @Get(':contractId/export/:format')
  async download(@CurrentUser() actor:AuthUser,@Param('contractId') contractId:string,@Param('format') format:string,@Res() res:Response) {
    sendDocument(res,await this.agency.download(actor,undefined,id(contractId),format),format);
  }
}

@Controller('admin/lenders/:lenderId/agency-contract')
@Roles('ADMIN','SUPER_ADMIN')
export class OfficeAgencyContractController {
  constructor(private agency:LenderAgencyContracts) {}
  @Roles('SUPER_ADMIN') @Get('signatories') @Header('Cache-Control','private, no-store')
  signatories(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string){return this.agency.signatories(actor,id(lenderId));}
  @Get() @Header('Cache-Control','private, no-store') read(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string) { return this.agency.read(actor,id(lenderId)); }
  @Roles('SUPER_ADMIN') @Post('issue') @Throttle({default:{limit:5,ttl:60000}})
  issue(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Body() input:unknown) { return this.agency.issue(actor,id(lenderId),parse(issueInput,input)); }
  @Roles('SUPER_ADMIN') @Post('preauthorize') @Throttle({default:{limit:5,ttl:60000}})
  authorize(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Body() input:unknown){return this.agency.authorize(actor,id(lenderId),parse(consent,input));}
  @Get(':contractId/preview') @Header('Cache-Control','private, no-store')
  async preview(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Param('contractId') contractId:string,@Res() res:Response) {
    const bytes=await this.agency.download(actor,id(lenderId),id(contractId),'pdf',false);
    res.type('application/pdf');res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Disposition','inline; filename="agreement.pdf"');res.send(Buffer.from(bytes));
  }
  @Roles('SUPER_ADMIN') @Post('apply-authorized') @Throttle({default:{limit:5,ttl:60000}})
  applyAuthorized(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Body() input:unknown) {
    const data=parse(z.object({contractId:z.string().uuid(),digest:z.string().regex(/^[0-9a-f]{64}$/),accept:z.literal(true),initials:z.string().trim().regex(/^[A-Za-z]{1,8}$/).optional()}).strict(),input);
    return this.agency.applyAuthorized(actor,id(lenderId),data);
  }
  @Roles('SUPER_ADMIN') @Post('sign') @Throttle({default:{limit:5,ttl:60000}})
  sign(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Body() input:unknown) { return this.agency.sign(actor,id(lenderId),parse(consent,input)); }
  @Get(':contractId/export/:format')
  async download(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Param('contractId') contractId:string,@Param('format') format:string,@Res() res:Response) {
    sendDocument(res,await this.agency.download(actor,id(lenderId),id(contractId),format),format);
  }
}

@Controller('admin/agency-contracts')
@Roles('ADMIN','SUPER_ADMIN')
export class OfficeAgencyContractListController {
  constructor(private agency:LenderAgencyContracts) {}
  @Get() list(@CurrentUser() actor:AuthUser) { return this.agency.listAll(actor); }
  @Get('lenders/:lenderId') @Header('Cache-Control','private, no-store')
  lenderRecords(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string) { return this.agency.listForLender(actor,id(lenderId)); }
  @Get(':id/activity') activity(@CurrentUser() actor:AuthUser,@Param('id') contractId:string){return this.agency.activity(actor,id(contractId));}
  @Post(':id/request-signature') @Throttle({default:{limit:5,ttl:60000}})
  request(@CurrentUser() actor:AuthUser,@Param('id') contractId:string) { return this.agency.requestSignature(actor,id(contractId)); }
  @Post(':id/withdraw')
  withdraw(@CurrentUser() actor:AuthUser,@Param('id') contractId:string,@Body() body:unknown) {
    const input=parse(z.object({reason:z.string().trim().min(10).max(1000),confirmed:z.literal(true)}).strict(),body);
    return this.agency.withdraw(actor,id(contractId),input.reason);
  }
}
