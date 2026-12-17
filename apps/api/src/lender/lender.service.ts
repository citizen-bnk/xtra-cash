import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { prerequisite } from '../common/actionable-errors';
import { and, count, desc, eq, gte, inArray, isNull, lte, lt, or, sql, SQL } from 'drizzle-orm';
import { DocumentType, DOCUMENT_LABELS, REQUIRED_DOCUMENTS, type PlatformSettings } from '@xtra/shared';
import { InjectDb } from '../common/db.module';
import { Db, DbOrTx } from '../db/client';
import { accreditationDocuments, affiliateProfiles, kycProfiles, lenderFunding, lenderOrgs, loanOffers, loans, personalLoanApplications, personalVerifications, storedFiles, users } from '../db/schema';
import { calculatePerformance } from './performance';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { Accounts, LedgerService } from '../common/ledger.service';
import { FILE_STORAGE, PAYMENT_GATEWAY } from '../integrations/integrations.module';
import type { FileStorage } from '../integrations/storage';
import type { PaymentGateway } from '../integrations/payments';
import type { AuthUser } from '../common/auth';
import { CriteriaDto, FundingDto, LenderOrgDto, OfferDto } from './lender.dto';
import type { FeeCommitmentDto, FeeCommitmentPaymentDto, LenderCapacityDto } from './lender.dto';
import { decryptIdentity, encryptIdentity } from '../auth/identity-crypto';
import { analyzeVaultDocument, documentAnalysisFailureNote } from '../personal-loans/vault-document-analysis';
import { cloudVisionCredential } from '../personal-loans/google-cloud-auth';

const EDITABLE = ['DRAFT', 'REJECTED', 'SUBMITTED'];

@Injectable()
export class LenderService {
  constructor(
    @InjectDb() private db: Db,
    private settings: SettingsService,
    private audit: AuditService,
    private ledger: LedgerService,
    @Inject(FILE_STORAGE) private storage: FileStorage,
    @Inject(PAYMENT_GATEWAY) private gateway: PaymentGateway,
  ) {}

  async orgFor(userId: string) {
    const org = await this.db.query.lenderOrgs.findFirst({
      where: eq(lenderOrgs.ownerUserId, userId),
      with: { documents: { orderBy: [desc(accreditationDocuments.createdAt), desc(accreditationDocuments.id)] } },
    });
    if (!org) throw new NotFoundException('No lender organisation for this account');
    const [account, kyc, verification, affiliate] = await Promise.all([
      this.db.query.users.findFirst({ where: eq(users.id, userId) }),
      this.db.query.kycProfiles.findFirst({ where: eq(kycProfiles.userId, userId) }),
      this.db.query.personalVerifications.findFirst({ where: eq(personalVerifications.userId, userId) }),
      this.db.query.affiliateProfiles.findFirst({ where: eq(affiliateProfiles.userId, userId) }),
    ]);
    const latestDocs = org.documents.map(d=>presentDoc(d,org.name));
    const personalChecks = [!!account?.firstName && !!account?.lastName, !!account?.email, !!account?.phone, !!account?.identityHash, !!kyc?.dateOfBirth || account?.identityType === 'ID', !!(account?.address || verification?.address)];
    const requiredDocTypes = REQUIRED_DOCUMENTS;
    const businessChecks = [!!org.name, !!org.registrationNumber, !!org.ncrNumber, ...requiredDocTypes.map(type => latestDocs.some(doc => doc.type === type && doc.status !== 'REJECTED'))];
    const affiliateChecks = account?.roles.includes('AFFILIATE') ? [!!affiliate?.bankName, !!affiliate?.bankAccountNumber] : [];
    const percent = (checks: boolean[]) => Math.round(checks.filter(Boolean).length / Math.max(1, checks.length) * 100);
    const profileCompletion = {
      personal: { completed: personalChecks.filter(Boolean).length, total: personalChecks.length, percent: percent(personalChecks) },
      lender: { completed: businessChecks.filter(Boolean).length, total: businessChecks.length, percent: percent(businessChecks) },
      affiliate: affiliateChecks.length ? { completed: affiliateChecks.filter(Boolean).length, total: affiliateChecks.length, percent: percent(affiliateChecks) } : null,
      overallPercent: percent([...personalChecks, ...businessChecks, ...affiliateChecks]),
    };
    return { ...org, contactEmail: account?.email ?? '', contactPhone: account?.phone ?? '',
      documents: latestDocs, profileCompletion };
  }

  async saveOrg(user: AuthUser, dto: LenderOrgDto) {
    const account = await this.db.query.users.findFirst({ where: eq(users.id, user.id) });
    if (!account) throw new NotFoundException('Account not found');
    const sharedContact = { contactEmail: account.email ?? '', contactPhone: account.phone ?? '' };
    const existing = await this.db.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.ownerUserId, user.id) });
    if (!existing) {
      await this.db.insert(lenderOrgs).values({ ownerUserId: user.id, ...dto, ...sharedContact });
    } else {
      // Account contact details are canonical; lender profile stores company identity only.
      const locked = !EDITABLE.includes(existing.accreditationStatus);
      const patch = locked ? { tradingName: dto.tradingName, ...sharedContact } : { ...dto, ...sharedContact };
      await this.db.update(lenderOrgs).set(patch).where(eq(lenderOrgs.id, existing.id));
    }
    return this.orgFor(user.id);
  }

  async uploadDocument(user: AuthUser, type: string, file: Express.Multer.File) {
    const org = await this.orgFor(user.id);
    return this.storeDocument(user, org.id, type, file);
  }

  async storeDocument(user: AuthUser, lenderId: string, type: string, file: Express.Multer.File) {
    if (!file?.buffer?.length || file.buffer.length > 4 * 1024 * 1024) throw new BadRequestException('Select a file up to 4 MB.');
    if (!Object.values(DocumentType).includes(type as DocumentType)) throw new BadRequestException('Select a document type.');
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    const signatures: Record<string, string> = { 'application/pdf':'255044462d','image/jpeg':'ffd8ff','image/png':'89504e470d0a1a0a' };
    if (!allowed.includes(file.mimetype) || !file.buffer.subarray(0,8).toString('hex').startsWith(signatures[file.mimetype]!))
      throw new BadRequestException('Select a valid PDF, JPG or PNG document.');
    const lender = await this.db.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.id,lenderId) });
    if (!lender) throw new NotFoundException('Lender unavailable.');
    if (lender.ownerUserId !== user.id && !user.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN')) throw new ForbiddenException();
    const key = await this.storage.put(file.buffer, file.originalname);
    const doc = await this.db.transaction(async tx=>{
      await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,lenderId)).for('update');
      const [last]=await tx.select({version:accreditationDocuments.version}).from(accreditationDocuments)
        .where(and(eq(accreditationDocuments.lenderId,lenderId),eq(accreditationDocuments.type,type as DocumentType)))
        .orderBy(desc(accreditationDocuments.version)).limit(1);
      const version=(last?.version??0)+1;
      const extension=file.mimetype==='application/pdf'?'pdf':file.mimetype==='image/png'?'png':'jpg';
      const fileName=documentName(lender.name,type,version,extension);
      const [created]=await tx.insert(accreditationDocuments).values({lenderId,type:type as DocumentType,fileName,version,storageKey:key}).returning();
      return created!;
    });
    await this.audit.log(user, 'lender.document_uploaded', 'lender', lenderId, { documentId:doc.id, type });
    return presentDoc(doc,lender.name);
  }

  async processPendingDocumentAnalyses(limit = 3, documentId?:string) {
    const credential = await cloudVisionCredential();
    if (!credential) return { processed: 0, configured: false, waiting: true };
    let processed = 0;
    for (let index = 0; index < Math.max(1, Math.min(10, limit)); index++) {
      const claimed = await this.db.transaction(async tx => {
        const [doc] = await tx.select().from(accreditationDocuments).where(and(documentId?eq(accreditationDocuments.id,documentId):undefined,or(
          and(inArray(accreditationDocuments.analysisStatus, ['AWAITING_PROVIDER','FAILED']), lt(accreditationDocuments.analysisAttempts, 3)),
          and(eq(accreditationDocuments.analysisStatus, 'PROCESSING'), lt(accreditationDocuments.analysisStartedAt, new Date(Date.now() - 5 * 60_000)), lt(accreditationDocuments.analysisAttempts, 3)),
        ))).orderBy(accreditationDocuments.createdAt).limit(1).for('update', { skipLocked: true });
        if (!doc) return null;
        await tx.update(accreditationDocuments).set({ analysisStatus: 'PROCESSING', analysisAttempts: doc.analysisAttempts + 1, analysisStartedAt: new Date(), analysisNote: 'Reading this document securely.' }).where(eq(accreditationDocuments.id, doc.id));
        return doc;
      });
      if (!claimed) break;
      try {
        const file = await this.storage.get(claimed.storageKey);
        const mime = file.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : file.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : 'image/jpeg';
        const result = await analyzeVaultDocument(credential, claimed.type as import('../personal-loans/vault.schema').VaultDocumentType, mime, file);
        await this.db.update(accreditationDocuments).set({
          analysisStatus: 'COMPLETE', analysisProcessedAt: new Date(), analysisNote: 'Summary ready. Confirm the details against the original before using them.',
          extracted: { encrypted: true, ciphertext: encryptIdentity(JSON.stringify(result.extraction)) },
        }).where(eq(accreditationDocuments.id, claimed.id));
      } catch (error) {
        await this.db.update(accreditationDocuments).set({ analysisStatus: 'FAILED', analysisProcessedAt: new Date(), analysisNote: documentAnalysisFailureNote(error) }).where(eq(accreditationDocuments.id, claimed.id));
      }
      processed++;
    }
    return { processed, configured: true, waiting: false };
  }

  async documentFile(lenderId: string, docId: string) {
    const doc = await this.db.query.accreditationDocuments.findFirst({
      where: and(eq(accreditationDocuments.id, docId), eq(accreditationDocuments.lenderId, lenderId)),
    });
    if (!doc) throw new NotFoundException();
    return { doc, buffer: await this.storage.get(doc.storageKey) };
  }

  private async authorisedDocument(actor:AuthUser,lenderId:string,docId:string) {
    const lender=await this.db.query.lenderOrgs.findFirst({where:eq(lenderOrgs.id,lenderId)});
    if(!lender || (lender.ownerUserId!==actor.id && !actor.roles.some(r=>r==='ADMIN'||r==='SUPER_ADMIN'))) throw new ForbiddenException();
    const doc=await this.db.query.accreditationDocuments.findFirst({where:and(eq(accreditationDocuments.id,docId),eq(accreditationDocuments.lenderId,lenderId))});
    if(!doc)throw new NotFoundException();
    return {lender,doc};
  }

  async analyseDocument(actor:AuthUser,lenderId:string,docId:string) {
    const {lender}=await this.authorisedDocument(actor,lenderId,docId);
    if(!await cloudVisionCredential())throw new BadRequestException('Document processing is not configured. Contact your administrator.');
    await this.db.update(accreditationDocuments).set({analysisStatus:'AWAITING_PROVIDER',analysisAttempts:0})
      .where(and(eq(accreditationDocuments.id,docId),inArray(accreditationDocuments.analysisStatus,['FAILED','AWAITING_PROVIDER'])));
    await this.processPendingDocumentAnalyses(1,docId);
    const {doc}=await this.authorisedDocument(actor,lenderId,docId);
    await this.audit.log(actor,'lender.document_analysis_requested','document',docId,{lenderId});
    return presentDoc(doc,lender.name);
  }

  async deleteDocument(actor:AuthUser,lenderId:string,docId:string) {
    await this.authorisedDocument(actor,lenderId,docId);
    await this.db.transaction(async tx=>{
      const [doc]=await tx.select().from(accreditationDocuments).where(and(eq(accreditationDocuments.id,docId),eq(accreditationDocuments.lenderId,lenderId))).for('update');
      if(!doc)throw new NotFoundException();
      const linked=await tx.execute(sql`SELECT id FROM lender_provider_case_documents WHERE accreditation_document_id=${docId} LIMIT 1`);
      if(linked.rows.length)throw new BadRequestException('This file is linked to a provider case. Remove the case link before deleting it.');
      await tx.delete(accreditationDocuments).where(eq(accreditationDocuments.id,docId));
      await tx.delete(storedFiles).where(eq(storedFiles.key,doc.storageKey));
      await this.audit.log(actor,'lender.document_deleted','document',docId,{lenderId,type:doc.type,version:doc.version},tx);
    });
    return {deleted:true};
  }

  async applyDocumentExtraction(user: AuthUser, documentId: string) {
    const org = await this.db.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.ownerUserId, user.id) });
    if (!org) throw new NotFoundException('Lender profile not found.');
    if (!EDITABLE.includes(org.accreditationStatus)) throw new BadRequestException('Business profile fields can only be filled while accreditation details are editable.');
    const doc = await this.db.query.accreditationDocuments.findFirst({ where: and(eq(accreditationDocuments.id, documentId), eq(accreditationDocuments.lenderId, org.id)) });
    if (!doc || doc.analysisStatus !== 'COMPLETE' || !doc.extracted) throw new BadRequestException('Wait for the document summary before using its details.');
    const wrapped = doc.extracted as { encrypted?: boolean; ciphertext?: string };
    let fields: Record<string, unknown>;
    try { const parsed = JSON.parse(wrapped.encrypted && wrapped.ciphertext ? decryptIdentity(wrapped.ciphertext) : JSON.stringify(doc.extracted)); fields = (parsed as { fields?: Record<string, unknown> }).fields ?? {}; }
    catch { throw new BadRequestException('The extracted details need to be reviewed again.'); }
    const patch: Partial<typeof lenderOrgs.$inferInsert> = {};
    if (doc.type === DocumentType.CIPC_REGISTRATION) {
      if (!org.registrationNumber?.trim() && typeof fields.registrationNumber === 'string') patch.registrationNumber = fields.registrationNumber.trim();
      if (!org.name.trim() && typeof fields.legalName === 'string') patch.name = fields.legalName.trim();
    }
    if (doc.type === DocumentType.NCR_CERTIFICATE) {
      if (!org.ncrNumber?.trim() && typeof fields.ncrNumber === 'string') patch.ncrNumber = fields.ncrNumber.trim();
      if (!org.name.trim() && typeof fields.registeredName === 'string') patch.name = fields.registeredName.trim();
    }
    if (!Object.keys(patch).length) throw new BadRequestException('There are no missing lender business fields to fill from this document.');
    await this.db.transaction(async tx => {
      await tx.update(lenderOrgs).set({ ...patch, updatedAt: new Date() }).where(eq(lenderOrgs.id, org.id));
      await this.audit.log(user, 'lender.profile_filled_from_document', 'lender', org.id, { documentId: doc.id, type: doc.type, fields: Object.keys(patch) }, tx);
    });
    return this.orgFor(user.id);
  }

  async submitAccreditation(user: AuthUser, assisted: boolean, lenderId?: string) {
    let ownerId=user.id;
    if (lenderId) {
      if (user.supportSessionId || !user.roles.some(role => role==='ADMIN' || role==='SUPER_ADMIN')) throw new ForbiddenException();
      const row=await this.db.query.lenderOrgs.findFirst({where:eq(lenderOrgs.id,lenderId),with:{owner:true}});
      if (!row) throw new NotFoundException('Lender unavailable.');
      if (row.owner.status!=='ACTIVE') throw new BadRequestException('The lender must activate their account before submission.');
      ownerId=row.ownerUserId;
    }
    const org = await this.orgFor(ownerId);
    if (org.agencyOnboarding && assisted) throw new BadRequestException('Assisted accreditation fees are not available on this route.');
    if (!['DRAFT','REJECTED','UNDER_REVIEW'].includes(org.accreditationStatus)) throw new BadRequestException(`Accreditation is already ${org.accreditationStatus}`);
    if (org.accreditationStatus === 'UNDER_REVIEW') {
      const requiresCorrection=org.documents.some(d=>d.status==='REJECTED');
      if (!requiresCorrection) throw new BadRequestException('The application is already under review.');
      assisted=org.assistedAccreditation;
    }
    const s = await this.settings.get();
    if (!assisted) {
      const missing = REQUIRED_DOCUMENTS.filter((type) => {
        const latest = org.documents.find((document) => document.type === type);
        return !latest || latest.status === 'REJECTED';
      });
      if (missing.length) throw new BadRequestException(`Upload the required documents first: ${missing.join(', ')}`);
      if (!org.ncrNumber) {
        throw new BadRequestException('An NCR registration number is required. Choose assisted accreditation if you need help registering.');
      }
    }
    const updated = await this.db
      .update(lenderOrgs)
      .set({
        accreditationStatus: 'SUBMITTED',
        assistedAccreditation: assisted,
        accreditationFeeCents: assisted ? s.assistedAccreditationFeeCents : 0,
      })
      .where(and(eq(lenderOrgs.id,org.id),eq(lenderOrgs.accreditationStatus,org.accreditationStatus)))
      .returning({ id:lenderOrgs.id });
    if (!updated.length) throw new BadRequestException('The application changed. Refresh before submitting.');
    await this.audit.log(user, 'lender.accreditation_submitted', 'lender', org.id, { assisted });
    return this.orgFor(ownerId);
  }

  async payAccreditationFee(user: AuthUser) {
    const org = await this.orgFor(user.id);
    if (org.agencyOnboarding || !org.assistedAccreditation || org.accreditationFeePaid) throw new BadRequestException('No accreditation fee is due');
    const pay = await this.gateway.collect({ amountCents: org.accreditationFeeCents, reference: `ACCR-${org.id}`, payerUserId: user.id });
    if (!pay.success) throw new BadRequestException('Payment failed');
    await this.db.transaction(async (tx) => {
      await tx.update(lenderOrgs).set({ accreditationFeePaid: true }).where(eq(lenderOrgs.id, org.id));
      await this.ledger.post(tx, { type: 'accreditation_fee', refType: 'lender', refId: org.id }, [
        { account: Accounts.bank, amountCents: org.accreditationFeeCents },
        { account: Accounts.platformRevenue, amountCents: -org.accreditationFeeCents },
      ]);
      await this.audit.log(user, 'lender.fee_paid', 'lender', org.id, { amountCents: org.accreditationFeeCents, providerRef: pay.providerRef }, tx);
    });
    return this.orgFor(user.id);
  }

  async stats(lenderId: string, conn: DbOrTx = this.db) {
    const org = await conn.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.id, lenderId) });
    if (!org) throw new NotFoundException();
    const [agg] = await conn
      .select({
        outstanding: sql<string>`coalesce(sum(${loans.outstandingCents}) filter (where ${loans.status} in ('ACTIVE','IN_ARREARS','DEFAULTED')), 0)`,
        active: sql<string>`count(*) filter (where ${loans.status} in ('ACTIVE','IN_ARREARS'))`,
        arrears: sql<string>`count(*) filter (where ${loans.status} = 'IN_ARREARS')`,
        advanced: sql<string>`coalesce(sum(${loans.principalCents}), 0)`,
      })
      .from(loans)
      .where(eq(loans.lenderId, lenderId));
    const [repaid] = await conn.execute<{ total: string }>(
      sql`select coalesce(sum(r.lender_share_cents),0) as total from repayments r join loans l on l.id = r.loan_id where l.lender_id = ${lenderId}`,
    ).then((r) => r.rows);
    const [{ offers }] = await conn
      .select({ offers: count() })
      .from(loanOffers)
      .where(and(eq(loanOffers.lenderId, lenderId), eq(loanOffers.active, true)));
    return {
      availableCents: org.availableCents,
      totalLoadedCents: org.totalLoadedCents,
      outstandingCents: Number(agg.outstanding),
      activeLoans: Number(agg.active),
      loansInArrears: Number(agg.arrears),
      totalAdvancedCents: Number(agg.advanced),
      totalRepaidCents: Number(repaid.total),
      activeOffers: offers,
    };
  }

  // ---------------- funding ----------------
  async performance(lenderId: string) {
    const settings = await this.settings.get();
    return this.db.transaction(async tx => {
      const asOf = new Date();
      const [stats, rows, [{ pending }]] = await Promise.all([
        this.stats(lenderId, tx),
        tx.query.loans.findMany({ where: eq(loans.lenderId, lenderId), with: {
          offer: { columns: { productType: true } },
          installments: { columns: { dueDate: true, amountCents: true, paidCents: true } },
          repayments: { columns: { lenderShareCents: true } },
        } }),
        tx.select({ pending: count() }).from(personalLoanApplications).where(and(eq(personalLoanApplications.lenderId, lenderId), inArray(personalLoanApplications.status, ['SUBMITTED', 'REFERRED', 'UNDER_REVIEW']))),
      ]);
      return { ...stats, asOf: asOf.toISOString(), pendingApplications: pending, ...calculatePerformance(rows, settings.platformShareBps, asOf) };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }

  async listFunding(lenderId: string) {
    return this.db.query.lenderFunding.findMany({ where: eq(lenderFunding.lenderId, lenderId), orderBy: desc(lenderFunding.createdAt) });
  }

  requireAccredited(org: {accreditationStatus:string}) {
    if (org.accreditationStatus==='ACCREDITED') return;
    if (org.accreditationStatus==='SUSPENDED')
      prerequisite('Your lender account is suspended. Contact support to review it.','LENDER_SUSPENDED','/lender/accreditation','Review accreditation');
    if (['SUBMITTED','UNDER_REVIEW'].includes(org.accreditationStatus))
      prerequisite('Your accreditation is being reviewed.','LENDER_IN_REVIEW','/lender/accreditation','View accreditation');
    prerequisite('Complete lender accreditation before using this feature.','LENDER_NOT_ACCREDITED','/lender/accreditation','Complete accreditation');
  }

  async requestFunding(user: AuthUser, dto: FundingDto) {
    const org = await this.orgFor(user.id);
    this.requireAccredited(org);
    const reference = `XCF-${randomBytes(4).toString('hex').toUpperCase()}`;
    if (dto.type === 'WITHDRAWAL') {
      // Reserve the funds immediately so they can't be lent out while the payout is pending.
      return this.db.transaction(async (tx) => {
        const [locked]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,org.id)).for('update');
        if (!locked) throw new NotFoundException('Lender not found');
        this.requireAccredited(locked);
        const [pending]=await tx.select().from(lenderFunding).where(and(eq(lenderFunding.lenderId,org.id),eq(lenderFunding.type,'WITHDRAWAL'),eq(lenderFunding.status,'PENDING'))).limit(1);
        if (pending) prerequisite('A withdrawal is already awaiting confirmation.','WITHDRAWAL_PENDING','/lender/funds#funding-history','View funding history');
        const r = await tx
          .update(lenderOrgs)
          .set({ availableCents: sql`${lenderOrgs.availableCents} - ${dto.amountCents}` })
          .where(and(eq(lenderOrgs.id, org.id), sql`
            ${lenderOrgs.availableCents} - ${dto.amountCents} >= COALESCE((
              SELECT c.bnpl_limit - c.bnpl_committed + c.personal_limit + c.guarantee_limit
                - COALESCE((
                  SELECT SUM(r.principal)
                  FROM lender_agreement_reservations r
                  JOIN personal_agreements a ON a.id = r.agreement_id
                  JOIN personal_loan_applications app ON app.id = a.application_id
                  WHERE r.lender_id = c.lender_id AND app.status IN ('FUNDING_PENDING','DISBURSED')
                ), 0)
              FROM lender_capacity c WHERE c.lender_id = ${org.id}
            ), 0)
          `))
          .returning({ id: lenderOrgs.id });
        if (!r.length) throw new BadRequestException('The withdrawal exceeds funds available outside your active allocations.');
        const [f] = await tx.insert(lenderFunding).values({ lenderId: org.id, type: 'WITHDRAWAL', amountCents: dto.amountCents, reference }).returning();
        await this.audit.log(user, 'lender.withdrawal_requested', 'funding', f.id, { amountCents: dto.amountCents }, tx);
        return f;
      });
    }
    return this.db.transaction(async tx => {
      const [locked]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,org.id)).for('update');
      if (!locked) throw new NotFoundException('Lender not found');
      this.requireAccredited(locked);
      const [pending]=await tx.select().from(lenderFunding).where(and(eq(lenderFunding.lenderId,org.id),eq(lenderFunding.type,'LOAD'),eq(lenderFunding.status,'PENDING'))).limit(1);
      if (pending) prerequisite('A funding request is already awaiting confirmation.','FUNDING_PENDING','/lender/funds#funding-history','View funding history');
      const [f]=await tx.insert(lenderFunding).values({lenderId:org.id,type:'LOAD',amountCents:dto.amountCents,reference}).returning();
      await this.audit.log(user,'lender.load_requested','funding',f.id,{amountCents:dto.amountCents},tx);
      return f;
    });
  }

  /** Admin: confirm an EFT load was received / a withdrawal was paid out, or reject it. */
  async decideFunding(actor: AuthUser, fundingId: string, approve: boolean, reason?: string) {
    return this.db.transaction(async (tx) => {
      const [f] = await tx.select().from(lenderFunding).where(eq(lenderFunding.id, fundingId)).for('update');
      if (!f) throw new NotFoundException();
      if (f.status !== 'PENDING') throw new BadRequestException('Already decided');
      const status = approve ? 'CONFIRMED' : 'REJECTED';
      const [updated] = await tx
        .update(lenderFunding)
        .set({ status, decidedById: actor.id, decidedAt: new Date() })
        .where(eq(lenderFunding.id, f.id))
        .returning();
      if (f.type === 'LOAD' && approve) {
        await tx
          .update(lenderOrgs)
          .set({
            availableCents: sql`${lenderOrgs.availableCents} + ${f.amountCents}`,
            totalLoadedCents: sql`${lenderOrgs.totalLoadedCents} + ${f.amountCents}`,
          })
          .where(eq(lenderOrgs.id, f.lenderId));
        await this.ledger.post(tx, { type: 'lender_load', refType: 'funding', refId: f.id }, [
          { account: Accounts.bank, amountCents: f.amountCents },
          { account: Accounts.lenderFunds(f.lenderId), amountCents: -f.amountCents },
        ]);
      }
      if (f.type === 'WITHDRAWAL') {
        if (approve) {
          await this.ledger.post(tx, { type: 'lender_withdrawal', refType: 'funding', refId: f.id }, [
            { account: Accounts.lenderFunds(f.lenderId), amountCents: f.amountCents },
            { account: Accounts.bank, amountCents: -f.amountCents },
          ]);
        } else {
          await tx.update(lenderOrgs).set({ availableCents: sql`${lenderOrgs.availableCents} + ${f.amountCents}` }).where(eq(lenderOrgs.id, f.lenderId));
        }
      }
      await this.audit.log(actor, `funding.${status.toLowerCase()}`, 'funding', f.id, { type: f.type, amountCents: f.amountCents, reason: reason?.trim() || null }, tx);
      return updated;
    });
  }

  // ---------------- offers ----------------
  async capacity(lenderId: string, conn: DbOrTx = this.db) {
    const { rows } = await conn.execute<LenderCapacityDto & {
      bnplCommitted: number; personalCommitted: number; availableCents: number; configured: boolean;
    } & Record<string, unknown>>(sql`
      SELECT c.bnpl_limit AS "bnplLimit", c.personal_limit AS "personalLimit",
        c.guarantee_limit AS "guaranteeLimit", c.bnpl_customer_limit AS "bnplCustomerLimit",
        COALESCE(c.bnpl_committed, 0) AS "bnplCommitted",
        COALESCE(c.personal_committed, 0) AS "personalCommitted",
        l.available_cents AS "availableCents", c.lender_id IS NOT NULL AS configured
      FROM lender_orgs l LEFT JOIN lender_capacity c ON c.lender_id = l.id WHERE l.id = ${lenderId}
    `);
    if (!rows[0]) throw new NotFoundException('Lender not found');
    return rows[0];
  }

  async saveCapacity(actor: AuthUser, lenderId: string, input: LenderCapacityDto) {
    const target=await this.db.query.lenderOrgs.findFirst({where:eq(lenderOrgs.id,lenderId)});
    if (!target) throw new NotFoundException('Lender not found');
    this.requireAccredited(target);
    const { bnplLimit, personalLimit, guaranteeLimit, bnplCustomerLimit } = input;
    if (bnplCustomerLimit > bnplLimit)
      throw new BadRequestException('The BNPL customer cap must fit within the BNPL allocation.');
    return this.db.transaction(async tx => {
      await tx.select({ id: lenderOrgs.id }).from(lenderOrgs).where(eq(lenderOrgs.id, lenderId)).for('update');
      const current = await this.capacity(lenderId, tx);
      if (bnplLimit < current.bnplCommitted || personalLimit < current.personalCommitted)
        throw new BadRequestException('Allocations cannot fall below existing commitments.');
      const funded = await tx.execute<{ amount: number }>(sql`
        SELECT COALESCE(SUM(r.principal), 0)::integer AS amount
        FROM lender_agreement_reservations r JOIN personal_agreements a ON a.id = r.agreement_id
        JOIN personal_loan_applications app ON app.id = a.application_id
        WHERE r.lender_id = ${lenderId} AND app.status IN ('FUNDING_PENDING','DISBURSED')
      `);
      const remainingCashNeeded = bnplLimit + personalLimit + guaranteeLimit - current.bnplCommitted - funded.rows[0].amount;
      if (remainingCashNeeded > current.availableCents)
        throw new BadRequestException('The remaining allocations exceed the lender’s available funds.');
      const { rows } = await tx.execute(sql`
        SELECT 1 FROM lender_bnpl_usage WHERE lender_id = ${lenderId} AND committed > ${bnplCustomerLimit} LIMIT 1
      `);
      if (rows.length) throw new BadRequestException('The customer cap cannot fall below existing BNPL commitments.');
      await tx.execute(sql`
        INSERT INTO lender_capacity (lender_id, bnpl_limit, personal_limit, guarantee_limit, bnpl_customer_limit)
        VALUES (${lenderId}, ${bnplLimit}, ${personalLimit}, ${guaranteeLimit}, ${bnplCustomerLimit})
        ON CONFLICT (lender_id) DO UPDATE SET bnpl_limit = excluded.bnpl_limit, personal_limit = excluded.personal_limit,
          guarantee_limit = excluded.guarantee_limit, bnpl_customer_limit = excluded.bnpl_customer_limit
      `);
      await this.audit.log(actor, 'lender.capacity_updated', 'lender', lenderId, { ...input }, tx);
      return this.capacity(lenderId, tx);
    });
  }
  async feeCommitment(lenderId: string, conn: DbOrTx = this.db) {
    const result = await conn.execute<{
      required: boolean;
      projectedFeesCents: number | null;
      commitmentCents: number | null;
      commitmentRateBps: number | null;
      agreementReference: string | null;
      forecastBasis: string | null;
      paidAt: string | null;
    }>(sql`
      SELECT l.fee_commitment_required AS required, c.projected_fees_cents AS "projectedFeesCents",
        c.commitment_cents AS "commitmentCents", c.agreement_reference AS "agreementReference",
        c.commitment_rate_bps AS "commitmentRateBps",
        c.forecast_basis AS "forecastBasis", c.paid_at AS "paidAt"
      FROM lender_orgs l LEFT JOIN lender_fee_commitments c ON c.lender_id = l.id
      WHERE l.id = ${lenderId}
    `);
    const commitment = result.rows[0];
    if (!commitment) throw new NotFoundException('Lender not found');
    return commitment;
  }

  async recordFeeCommitment(actor: AuthUser, id: string, dto: FeeCommitmentDto) {
    const agreementReference = dto.agreementReference.trim();
    const forecastBasis = dto.forecastBasis.trim();
    if (agreementReference.length < 3 || forecastBasis.length < 10)
      throw new BadRequestException('Enter the signed agreement reference and forecast basis.');
    return this.db.transaction(async tx => {
      const saved = await tx.execute(sql`
        INSERT INTO lender_fee_commitments (lender_id, projected_fees_cents, agreement_reference, forecast_basis)
        SELECT id, ${dto.projectedFeesCents}, ${agreementReference}, ${forecastBasis} FROM lender_orgs WHERE id = ${id}
        ON CONFLICT (lender_id) DO UPDATE SET projected_fees_cents = excluded.projected_fees_cents,
          agreement_reference = excluded.agreement_reference, forecast_basis = excluded.forecast_basis
        WHERE lender_fee_commitments.paid_at IS NULL
        RETURNING commitment_cents
      `);
      const commitment = await this.feeCommitment(id, tx);
      if (!saved.rows.length) throw new BadRequestException('A paid commitment cannot be edited.');
      await this.audit.log(actor, 'lender.fee_commitment_recorded', 'lender', id, {
        projectedFeesCents: dto.projectedFeesCents, commitmentCents: commitment.commitmentCents,
        agreementReference, forecastBasis,
      }, tx);
      return commitment;
    });
  }

  async planFeeCommitment(actor: AuthUser, monthlyOriginationTargetCents: number) {
    const org = await this.orgFor(actor.id);
    const settings = await this.settings.get();
    if (!Number.isSafeInteger(monthlyOriginationTargetCents) || monthlyOriginationTargetCents < 5_000 || monthlyOriginationTargetCents > 1_000_000_000)
      throw new BadRequestException('Choose a monthly lending target from R50 upwards.');
    if (settings.platformShareBps <= 0) throw new BadRequestException('The platform fee share is not configured. Contact XTRA-CASH support.');
    // Estimate XTRA-CASH's share on planned disbursements for three months.
    // The commitment is then 3% of this estimate (generated column in the database).
    const projectedFeesCents = Math.ceil(monthlyOriginationTargetCents * 3 * settings.platformShareBps / 10_000);
    if (projectedFeesCents < 100) throw new BadRequestException('This target is too small to produce a valid fee forecast.');
    const trackingRef = `PLAN-${randomBytes(6).toString('hex').toUpperCase()}`;
    const forecastBasis = `Three-month target forecast: R${(monthlyOriginationTargetCents / 100).toFixed(2)} monthly originations × ${settings.platformShareBps} bps platform share. Estimate only; no payment has been received.`;
    return this.db.transaction(async tx => {
      const saved = await tx.execute(sql`
        INSERT INTO lender_fee_commitments (lender_id, projected_fees_cents, agreement_reference, forecast_basis)
        VALUES (${org.id}, ${projectedFeesCents}, ${trackingRef}, ${forecastBasis})
        ON CONFLICT (lender_id) DO UPDATE SET projected_fees_cents=excluded.projected_fees_cents,
          agreement_reference=excluded.agreement_reference, forecast_basis=excluded.forecast_basis
        WHERE lender_fee_commitments.paid_at IS NULL
        RETURNING lender_id
      `);
      if (!saved.rows.length) throw new BadRequestException('The commitment is already paid and cannot be changed.');
      const commitment = await this.feeCommitment(org.id, tx);
      await this.audit.log(actor, 'lender.fee_commitment_forecast_created', 'lender', org.id, {
        monthlyOriginationTargetCents, projectedFeesCents, commitmentCents: commitment.commitmentCents, trackingRef,
      }, tx);
      return { ...commitment, trackingRef, monthlyOriginationTargetCents, estimatedOnly: true };
    });
  }

  async confirmFeePayment(actor: AuthUser, id: string, dto: FeeCommitmentPaymentDto) {
    const paymentReference = dto.paymentReference.trim().toUpperCase();
    if (paymentReference.length < 3) throw new BadRequestException('Enter the verified bank payment reference.');
    try {
      return await this.db.transaction(async tx => {
        const updated = await tx.execute(sql`
          UPDATE lender_fee_commitments SET payment_reference = ${paymentReference}, paid_at = now()
          WHERE lender_id = ${id} AND paid_at IS NULL AND commitment_cents = ${dto.amountCents}
          RETURNING lender_id
        `);
        if (!updated.rows.length) throw new BadRequestException('The payment must match the recorded, unpaid commitment.');
        await this.audit.log(actor, 'lender.fee_commitment_paid', 'lender', id, {
          paymentReference, amountCents: dto.amountCents,
        }, tx);
        return this.feeCommitment(id, tx);
      });
    } catch (error) {
      if ((error as { cause?: { code?: string } }).cause?.code === '23505')
        throw new BadRequestException('That bank payment reference was already recorded.');
      throw error;
    }
  }

  async checkOfferActivation(lenderId: string, productType?: string) {
    const commitment = await this.feeCommitment(lenderId);
    if (commitment.required && !commitment.paidAt)
      prerequisite('Your platform fee commitment is awaiting payment confirmation.','FEE_PENDING','/lender/offers#fee-commitment','View commitment');
    if (commitment.required && productType === 'PERSONAL') {
      const welcome = await this.db.execute(sql`
        SELECT 1 FROM loan_offers o JOIN lender_capacity c ON c.lender_id = o.lender_id
        WHERE o.lender_id = ${lenderId} AND o.active AND o.welcome_only
          AND c.bnpl_limit - c.bnpl_committed >= o.min_amount_cents
          AND c.bnpl_customer_limit >= o.min_amount_cents LIMIT 1
      `);
      if (!welcome.rows.length)
        throw new ForbiddenException('Activate a funded Welcome BNPL offer before activating personal loan offers.');
    }
  }

  private validateOffer(dto: Partial<Record<keyof OfferDto, unknown>> & Partial<Pick<OfferDto, "monthlyInterestRateBps" | "monthlyServiceFeeCents" | "minAmountCents" | "maxAmountPerUserCents" | "minAge" | "maxAge">>, s: PlatformSettings) {
    if (dto.welcomeOnly && dto.productType === 'PERSONAL')
      throw new BadRequestException('Welcome offers must use BNPL.');
    if (dto.suspended && dto.active)
      throw new BadRequestException('Resume the suspended offer before activating it.');
    const target = dto.locationTarget as OfferDto['locationTarget'];
    if (target && target.radiusMeters % 50 !== 0) throw new BadRequestException('Choose a radius in 50-metre increments');
    if (dto.monthlyInterestRateBps !== undefined && dto.monthlyInterestRateBps > s.maxRateBps) {
      throw new BadRequestException(`Monthly interest may not exceed ${s.maxRateBps / 100}% (platform cap)`);
    }
    if (dto.monthlyServiceFeeCents !== undefined && dto.monthlyServiceFeeCents > s.maxMonthlyServiceFeeCents) {
      throw new BadRequestException(`Monthly service fee may not exceed R${s.maxMonthlyServiceFeeCents / 100}`);
    }
    if (dto.minAmountCents !== undefined && dto.maxAmountPerUserCents !== undefined && dto.minAmountCents > dto.maxAmountPerUserCents) {
      throw new BadRequestException('Minimum amount must not exceed the maximum per consumer');
    }
    if (dto.minAge !== undefined && dto.maxAge !== undefined && dto.minAge > dto.maxAge) throw new BadRequestException('minAge must be ≤ maxAge');
    if (dto.repaymentDays && dto.productType === 'BNPL') throw new BadRequestException('Short-term repayment dates are available for personal-loan offers only.');
  }

  listOffers(lenderId: string) {
    return this.db.query.loanOffers.findMany({ where: and(eq(loanOffers.lenderId, lenderId), isNull(loanOffers.applicationId)), orderBy: desc(loanOffers.createdAt) });
  }

  async createOffer(user: AuthUser, dto: OfferDto) {
    const org = await this.orgFor(user.id);
    this.requireAccredited(org);
    this.validateOffer(dto, await this.settings.get());
    const commitment = await this.feeCommitment(org.id);
    const active = dto.suspended ? false : dto.active ?? !commitment.required;
    if (active) await this.checkOfferActivation(org.id, dto.productType);
    const [o] = await this.db.insert(loanOffers).values({ ...dto, active, lenderId: org.id }).returning();
    await this.audit.log(user, 'offer.created', 'offer', o.id, { name: o.name });
    return o;
  }

  async updateOffer(user: AuthUser, id: string, dto: Partial<OfferDto>) {
    const org = await this.orgFor(user.id);
    this.requireAccredited(org);
    const existing = await this.db.query.loanOffers.findFirst({ where: and(eq(loanOffers.id, id), eq(loanOffers.lenderId, org.id), isNull(loanOffers.applicationId)) });
    if (!existing) throw new NotFoundException('Offer not found');
    if (existing.welcomeFallback) throw new ForbiddenException('The platform manages this welcome fallback.');
    if (dto.active) await this.checkOfferActivation(org.id, dto.productType ?? existing.productType);
    this.validateOffer({ ...existing, ...dto }, await this.settings.get());
    const [o] = await this.db.update(loanOffers).set(dto).where(eq(loanOffers.id, id)).returning();
    await this.audit.log(user, 'offer.updated', 'offer', o.id, dto as any);
    return o;
  }

  /** How many verified consumers would match these criteria — helps lenders target their stall. */
  async previewReach(c: CriteriaDto) {
    const now = new Date();
    const youngestDob = new Date(Date.UTC(now.getUTCFullYear() - c.minAge, now.getUTCMonth(), now.getUTCDate()));
    const oldestDob = new Date(Date.UTC(now.getUTCFullYear() - c.maxAge - 1, now.getUTCMonth(), now.getUTCDate() + 1));
    const where: SQL[] = [
      eq(kycProfiles.status, 'VERIFIED'),
      gte(kycProfiles.monthlyIncomeCents, c.minMonthlyIncomeCents),
      gte(kycProfiles.creditScore, c.minCreditScore),
      lte(kycProfiles.dateOfBirth, youngestDob),
      gte(kycProfiles.dateOfBirth, oldestDob),
    ];
    if (c.employmentStatuses.length) where.push(inArray(kycProfiles.employmentStatus, c.employmentStatuses));
    if (c.provinces.length) where.push(inArray(kycProfiles.province, c.provinces));
    const [[{ eligible }], [{ total }]] = await Promise.all([
      this.db.select({ eligible: count() }).from(kycProfiles).where(and(...where)),
      this.db.select({ total: count() }).from(kycProfiles).where(eq(kycProfiles.status, 'VERIFIED')),
    ]);
    return { eligibleConsumers: eligible, totalConsumers: total };
  }
}

function documentName(lenderName:string,type:string,version:number,extension:string) {
  const slug=(value:string)=>value.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)||'Document';
  const label=DOCUMENT_LABELS[type as DocumentType]??type;
  return `${slug(lenderName)}-${slug(label)}-v${version}.${extension}`;
}

export function documentMime(buffer:Buffer) {
  return buffer.subarray(0,5).toString()==='%PDF-'?'application/pdf':
    buffer.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':'image/jpeg';
}

export function presentDoc(d: typeof accreditationDocuments.$inferSelect,lenderName?:string) {
  const { storageKey: _k, ...rest } = d;
  let extracted: unknown = null;
  if (d.extracted) try {
    const value = d.extracted;
    extracted = value.encrypted === true && typeof value.ciphertext === 'string' ? JSON.parse(decryptIdentity(value.ciphertext)) : value;
  } catch { extracted = null; }
  const ext=d.fileName.split('.').pop()?.toLowerCase();
  const fileName=lenderName?documentName(lenderName,d.type,d.version,['pdf','png','jpg','jpeg'].includes(ext??'')?ext!:'pdf'):d.fileName;
  return { ...rest, fileName, extracted, url: `/lender/documents/${d.id}/file` };
}
