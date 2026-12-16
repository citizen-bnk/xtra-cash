import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, Injectable, NotFoundException, Param, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../common/auth';
import { AuditService } from '../common/audit.service';
import { InjectDb } from '../common/db.module';
import type { Db, DbOrTx } from '../db/client';
import { lenderOrgs, users } from '../db/schema';
import { parse } from '../payday/payday.dto';
import { makeAgencyPdf, makeAgencyDocx, validateContractText } from './agency-exports';
import { PDFDocument } from 'pdf-lib';
import { encryptIdentity, decryptIdentity } from '../auth/identity-crypto';
import { validateSignature } from '../auth/signature-image';

const safeLine = (max: number) => z.string().trim().min(2).max(max).regex(/^[^\u0000-\u001f\u007f]+$/u);
const issueInput = z.object({
  terms: z.string().trim().min(150).max(22000).transform(v => v.replace(/\r\n/g, '\n')),
  version: safeLine(80), legalApprovalRef: safeLine(150),
  lenderAuthorityRef: safeLine(150), platformAuthorityRef: safeLine(150),
  replaceDigest: z.string().regex(/^[0-9a-f]{64}$/).optional(),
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
  accept: z.literal(true), signature: z.string().max(180000), saveProfile: z.boolean().default(false),
}).strict();
const id = (input: string) => parse(z.string().uuid(), input);
const enabled = () => process.env.LENDER_AGENCY_ESIGN_ENABLED === 'true';
type Side = 'LENDER' | 'PLATFORM';

export type AgencySnapshot = {
  version: string; terms: string; lenderName: string; lenderCompany: string; ncrNumber: string;
  logoVersionId?: string | null;
  lenderRepresentative: string; platformRepresentative: string;
  lenderAuthorityRef: string; platformAuthorityRef: string; legalApprovalRef: string;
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
    if (lenderId && !platformRole(actor)) throw new ForbiddenException();
    const query = tx.select().from(lenderOrgs).where(lenderId ? eq(lenderOrgs.id, lenderId) : eq(lenderOrgs.ownerUserId, actor.id));
    const [lender] = lock ? await query.for('update') : await query;
    return lender;
  }

  private async notify(tx: DbOrTx, userId: string, key: string, title: string, body: string, office = false, lenderId = '') {
    await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
      VALUES(${userId},${key},${title},${body},${office ? '/lenders/' + lenderId : '/lender/accreditation'},'Open onboarding',${office ? 'Admin' : 'Lender'})`);
  }

  async read(actor: AuthUser, lenderId?: string) {
    const org = await this.organisation(this.db, actor, lenderId);
    if (!org?.agencyOnboarding) return { planned: false, enabled: !!lenderId && enabled() };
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
    return { planned: true, enabled: enabled(), id: c.id, digest: c.digest, snapshot: c.snapshot,
      side, signatures: marks.map(m => ({ side:m.side, signedAt:m.signed_at })),
      canSign: enabled() && !!side && !marks.some(m => m.side === side) &&
        (side !== 'PLATFORM' || marks.some(m => m.side === 'LENDER')) };
  }

  async listAll(actor:AuthUser) {
    realSession(actor);
    if(!actor.roles.some(role=>role==='ADMIN'||role==='SUPER_ADMIN')) throw new ForbiddenException();
    const [agency,uploaded]=await Promise.all([
      this.db.execute(sql`SELECT c.id,c.lender_id,l.name AS lender_name,c.snapshot->>'version' AS version,c.digest,c.issued_at,c.superseded_at,
        (SELECT count(*)::int FROM lender_agency_signatures s WHERE s.contract_id=c.id) AS signatures,
        (SELECT count(*)::int FROM lender_agency_downloads d WHERE d.contract_id=c.id) AS downloads
        FROM lender_agency_contracts c JOIN lender_orgs l ON l.id=c.lender_id ORDER BY c.issued_at DESC`),
      this.db.execute(sql`SELECT a.id,a.lender_id,l.name AS lender_name,a.agreement_type,a.title,a.version,a.status,a.original_name,a.source_link,a.signed_by,a.signed_at,a.created_at,
        (a.storage_key IS NOT NULL) AS has_file FROM lender_agreements a JOIN lender_orgs l ON l.id=a.lender_id ORDER BY a.updated_at DESC`),
    ]);
    return {agencyContracts:agency.rows,uploadedAgreements:uploaded.rows};
  }

  issue(actor: AuthUser, lenderId: string, input: z.infer<typeof issueInput>) {
    if (!enabled() || !platformRole(actor)) throw new ForbiddenException('This signing workflow is not enabled.');
    freshSession(actor);
    return this.db.transaction(async tx => {
      const org = await this.organisation(tx,actor,lenderId,true);
      if (!org?.agencyOnboarding) throw new NotFoundException('No lender-led onboarding record.');
      if (!org.registrationNumber || !org.ncrNumber || org.ownerUserId === actor.id)
        throw new BadRequestException('Confirm the lender registration and select separate company representatives.');
      const claimed = await tx.execute(sql`SELECT id FROM lender_onboarding_invites WHERE lender_id=${org.id} AND claimed_at IS NOT NULL LIMIT 1`);
      const lu = await tx.query.users.findFirst({where:eq(users.id,org.ownerUserId)});
      const pu = await tx.query.users.findFirst({where:eq(users.id,actor.id)});
      if (!claimed.rows.length || !lu?.roles.includes('LENDER') || lu.status !== 'ACTIVE' || !pu)
        throw new BadRequestException('The invited representative must claim their lender account first.');
      const previous = await this.current(tx,org.id);
      if (previous) {
        if (input.replaceDigest !== previous.digest || (await this.signatures(tx,previous.id)).length === 2)
          throw new ConflictException('Refresh this record. A fully signed agreement cannot be replaced.');
        await tx.execute(sql`UPDATE lender_agency_contracts SET superseded_at=now() WHERE id=${previous.id}`);
        await this.audit.log(actor,'lender.agency_contract_superseded','lender',org.id,{contractId:previous.id,digest:previous.digest},tx);
      }
      const logo = (await tx.execute<{active_logo_version:string|null}>(sql`SELECT active_logo_version FROM lender_orgs WHERE id=${org.id}`)).rows[0];
      const snapshot: AgencySnapshot = {
        logoVersionId: logo?.active_logo_version ?? null,
        version:input.version, terms:input.terms, lenderName:org.name, lenderCompany:org.registrationNumber, ncrNumber:org.ncrNumber,
        lenderRepresentative:representative(lu), platformRepresentative:representative(pu),
        lenderAuthorityRef:input.lenderAuthorityRef, platformAuthorityRef:input.platformAuthorityRef, legalApprovalRef:input.legalApprovalRef,
      };
      await validateContractText(Object.values(snapshot).filter((v): v is string => typeof v === 'string'));
      const contractId = randomUUID();
      const digest = integrity(snapshot, contractId, lu.id, pu.id);
      await tx.execute(sql`INSERT INTO lender_agency_contracts(id,lender_id,lender_user_id,platform_user_id,snapshot,digest)
        VALUES(${contractId},${lenderId},${lu.id},${pu.id},${JSON.stringify(snapshot)}::jsonb,${digest})`);
      await this.notify(tx,lu.id,'agency-issued:'+contractId,'Agency agreement ready for review',
        'Sign in to review the exact version and sign for your company if authorised. No payment services are being activated.');
      await this.audit.log(actor,'lender.agency_contract_issued','lender',org.id,{contractId,digest,version:input.version},tx);
      return { id:contractId,digest };
    });
  }

  async sign(actor: AuthUser, lenderId: string | undefined, input: z.infer<typeof consent>) {
    if (!enabled()) throw new ForbiddenException('Electronic signing is not enabled.');
    const authenticatedAt = freshSession(actor);
    const signature=validateSignature(input.signature);
    try {
      const check=await PDFDocument.create();
      await check.embedPng(Buffer.from(signature.split(',')[1],'base64'));
    } catch { throw new BadRequestException('The signature image could not be read. Draw it again.'); }
    const image = encryptIdentity(signature);
    return this.db.transaction(async tx => {
      const org = await this.organisation(tx,actor,lenderId,true);
      if (!org?.agencyOnboarding) throw new NotFoundException();
      const contract = await this.current(tx,org.id);
      if (!contract || contract.id !== input.contractId || contract.digest !== input.digest)
        throw new ConflictException('The agreement changed. Open and review the current version.');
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
      if (!account || representative(account) !== name)
        throw new BadRequestException('The named authorised representative must match the active account profile. Ask compliance to correct the agreement if needed.');
      const marks = await this.signatures(tx,contract.id);
      if (marks.some(m=>m.side===side)) return { signed:true, fullySigned:marks.length===2 };
      if (side === 'PLATFORM' && !marks.some(m=>m.side==='LENDER')) throw new ConflictException('The lender must sign first.');
      await tx.execute(sql`INSERT INTO lender_agency_signatures(contract_id,side,user_id,mark,authentication_at,consent_version,image_encrypted)
        VALUES(${contract.id},${side},${actor.id},${name},${authenticatedAt},'agency-image-consent-v1',${image})`);
      if (input.saveProfile) await tx.execute(sql`INSERT INTO user_signatures(user_id,image_encrypted) VALUES(${actor.id},${image})
        ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`);
      await this.audit.log(actor,'lender.agency_contract_signed','lender',org.id,
        {contractId:contract.id,digest:contract.digest,side,consentVersion:'agency-image-consent-v1'},tx);
      if (side === 'PLATFORM') {
        await this.notify(tx,contract.lender_user_id,'agency-complete:'+contract.id,'Both parties signed the agency agreement',
          'The completed agreement is available in onboarding. Signing does not enable payment services.');
      }
      return { signed:true, fullySigned:side === 'PLATFORM' };
    });
  }

  async download(actor: AuthUser, lenderId: string | undefined, contractId: string, format: string) {
    if (format !== 'pdf' && format !== 'docx') throw new NotFoundException();
    const org = await this.organisation(this.db,actor,lenderId);
    if (!org?.agencyOnboarding) throw new NotFoundException();
    const c = (await this.db.execute<Contract & {superseded_at:Date | null}>(sql`SELECT * FROM lender_agency_contracts
      WHERE id=${contractId} AND lender_id=${org.id}`)).rows[0];
    if (!c || (lenderId === undefined && c.lender_user_id !== actor.id)) throw new NotFoundException();
    if (integrity(c.snapshot,c.id,c.lender_user_id,c.platform_user_id) !== c.digest) throw new ConflictException('Agreement check failed.');
    const marks = await this.signatures(this.db,c.id);
    const status = c.superseded_at ? 'SUPERSEDED (not operative)' : marks.length === 2 ? 'EXECUTED (payments not activated)' : marks.length ? 'PARTIALLY SIGNED' : 'ISSUED FOR SIGNATURE';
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
      'Consent: each named signatory authenticated recently, reviewed this exact agreement snapshot, and selected the explicit checkbox to sign electronically for their company.',
      'This generated shareable copy includes the platform-recorded electronic signatures and download audit record. It is not a certificate-based PDF signature.',
      ...(format === 'docx' ? ['Editable reference copy; edits do not change the executed record.'] : []),
    ];
    const logo = s.logoVersionId ? (await this.db.execute<{png:Buffer}>(sql`SELECT png FROM lender_logo_versions
      WHERE id=${s.logoVersionId} AND lender_id=${org.id}`)).rows[0]?.png : undefined;
    if (s.logoVersionId && !logo) throw new ConflictException('The issued logo version is unavailable.');
    const brand = Object.hasOwn(s,'logoVersionId') ? {name:s.lenderName,logo:logo ? Buffer.from(logo) : undefined} : undefined;
    const imageRows=(await this.db.execute<{side:Side;mark:string;image_encrypted:string|null}>(sql`SELECT side,mark,image_encrypted FROM lender_agency_signatures WHERE contract_id=${c.id} ORDER BY signed_at,side`)).rows;
    const images=imageRows.filter(m=>m.image_encrypted).map(m=>({label:m.side+': '+m.mark,png:Buffer.from(decryptIdentity(m.image_encrypted!).split(',')[1],'base64')}));
    const bytes=format === 'pdf' ? await makeAgencyPdf(lines,brand,images) : makeAgencyDocx(lines,brand,images);
    await this.db.execute(sql`INSERT INTO lender_agency_downloads(contract_id,lender_id,actor_id,format) VALUES(${c.id},${org.id},${actor.id},${format})`);
    await this.audit.log(actor,'lender.agency_contract_downloaded','lender_agency_contract',c.id,{format,digest:c.digest});
    return bytes;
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
  @Post('sign') @Throttle({default:{limit:5,ttl:60000}})
  sign(@CurrentUser() actor:AuthUser,@Body() input:unknown) { return this.agency.sign(actor,undefined,parse(consent,input)); }
  @Get(':contractId/export/:format')
  async download(@CurrentUser() actor:AuthUser,@Param('contractId') contractId:string,@Param('format') format:string,@Res() res:Response) {
    sendDocument(res,await this.agency.download(actor,undefined,id(contractId),format),format);
  }
}

@Controller('admin/lenders/:lenderId/agency-contract')
@Roles('SUPER_ADMIN')
export class OfficeAgencyContractController {
  constructor(private agency:LenderAgencyContracts) {}
  @Get() @Header('Cache-Control','private, no-store') read(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string) { return this.agency.read(actor,id(lenderId)); }
  @Post('issue') @Throttle({default:{limit:5,ttl:60000}})
  issue(@CurrentUser() actor:AuthUser,@Param('lenderId') lenderId:string,@Body() input:unknown) { return this.agency.issue(actor,id(lenderId),parse(issueInput,input)); }
  @Post('sign') @Throttle({default:{limit:5,ttl:60000}})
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
}
