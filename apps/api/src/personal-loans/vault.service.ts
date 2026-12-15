import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { and, asc, desc, eq, gte, inArray, lt, or } from 'drizzle-orm';
import { InjectDb } from '../common/db.module';
import { Db } from '../db/client';
import { activityNotifications, applicationVaultDocuments, customerProfilePhotos, kycProfiles, lenderOrgs, personalLoanApplications, personalVerifications, serviceDrafts, users, vaultDocumentReviews } from '../db/schema';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import type { AuthUser } from '../common/auth';
import { decryptIdentity, encryptIdentity } from '../auth/identity-crypto';
import { FILE_STORAGE } from '../integrations/integrations.module';
import type { FileStorage } from '../integrations/storage';
import { Inject } from '@nestjs/common';
import { applicantVaults, vaultApplicationValidations, vaultDocuments, vaultFacts, vaultLocationSamples, vaultProcessingJobs, vaultUploadParts, vaultUploadSessions, type VaultDocumentType, type VaultPillar } from './vault.schema';
import type { CompleteVaultValidationDto, StartVaultValidationDto, VaultLocationDto } from './vault.dto';
import { applicationLenderAccess } from './lender-ai.schema';
import { analyzeVaultDocument, documentAnalysisFailureNote } from './vault-document-analysis';
import { cloudVisionCredential } from './google-cloud-auth';

const DAY = 86_400_000;
const ACCEPTED_MIME = ['application/pdf', 'image/jpeg', 'image/png'];
function decodeExtraction(value: Record<string, unknown> | null | undefined) {
  if (!value) return null;
  if (value.encrypted !== true || typeof value.ciphertext !== 'string') return value;
  try { return JSON.parse(decryptIdentity(value.ciphertext)) as Record<string, unknown>; }
  catch { return null; }
}

@Injectable()
export class VaultService {
  constructor(
    @InjectDb() private db: Db,
    private settings: SettingsService,
    private audit: AuditService,
    @Inject(FILE_STORAGE) private storage: FileStorage,
  ) {}

  /** Store documents uploaded in the loan application in the applicant's reusable vault. */
  async ingestApplicationDocuments(actor: AuthUser, files: { type: 'ID_DOCUMENT' | 'PROOF_OF_ADDRESS'; file: Express.Multer.File }[]) {
    const results: { type: string; storageKey: string; id: string; status: string }[] = [];
    for (const { type, file } of files) {
      const contentHash = createHash('sha256').update(file.buffer).digest('hex');
      const duplicate = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.userId, actor.id), eq(vaultDocuments.contentHash, contentHash)) });
      if (duplicate) { results.push({ type, storageKey: duplicate.storageKey, id: duplicate.id, status: duplicate.status }); continue; }
      const storageKey = await this.storage.put(file.buffer, file.originalname);
      const [document] = await this.db.transaction(async tx => {
        const [created] = await tx.insert(vaultDocuments).values({ userId: actor.id, type, originalName: file.originalname.slice(0, 200), storageKey, contentHash, status: 'PROCESSING', processingNote: 'Securely received in your profile vault. Automated document extraction is waiting for the OCR provider to be activated.' }).onConflictDoNothing().returning();
        if (created) {
          await tx.insert(vaultProcessingJobs).values({ documentId: created.id, kind: 'OCR', status: 'AWAITING_PROVIDER' });
          await this.audit.log(actor, 'vault.application_document_received', 'vault_document', created.id, { type, sizeBytes: file.size }, tx);
          return [created];
        }
        const existing = await tx.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.userId, actor.id), eq(vaultDocuments.contentHash, contentHash)) });
        return existing ? [existing] : [];
      });
      if (!document) throw new BadRequestException('Could not link the uploaded document to your profile vault. Please retry.');
      results.push({ type, storageKey: document.storageKey, id: document.id, status: document.status });
    }
    return results;
  }

  private async lenderApplication(actor: AuthUser, applicationId: string) {
    const admin = actor.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN');
    if (!actor.roles.includes('LENDER') && !admin) throw new ForbiddenException('Lender or administrator access is required.');
    const [app] = await this.db.select().from(personalLoanApplications).where(eq(personalLoanApplications.id, applicationId));
    if (admin) {
      if (!app) throw new NotFoundException();
      return { app, org: null };
    }
    const [org] = await this.db.select().from(lenderOrgs).where(and(eq(lenderOrgs.ownerUserId, actor.id), eq(lenderOrgs.accreditationStatus, 'ACCREDITED')));
    if (!app || !org) throw new NotFoundException();
    const [grant] = await this.db.select().from(applicationLenderAccess).where(and(eq(applicationLenderAccess.applicationId, applicationId), eq(applicationLenderAccess.lenderId, org.id), eq(applicationLenderAccess.active, 1)));
    const open = ['SUBMITTED', 'REFERRED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'OFFERS_AVAILABLE'].includes(app.status);
    if (app.lenderId !== org.id && !grant && !open) throw new NotFoundException();
    return { app, org };
  }

  async lenderReviewPack(actor: AuthUser, applicationId: string) {
    const { app } = await this.lenderApplication(actor, applicationId);
    const [status, docs, reviews] = await Promise.all([
      this.status(app.userId),
      this.db.select({ document: vaultDocuments }).from(applicationVaultDocuments).innerJoin(vaultDocuments, eq(vaultDocuments.id, applicationVaultDocuments.documentId)).where(eq(applicationVaultDocuments.applicationId, applicationId)).orderBy(desc(vaultDocuments.createdAt)).then(rows => rows.map(r => r.document)),
      this.db.select().from(vaultDocumentReviews).where(eq(vaultDocumentReviews.applicationId, applicationId)).orderBy(desc(vaultDocumentReviews.createdAt)),
    ]);
    const evidence = docs.map(d => ({ id: d.id, type: d.type, name: d.originalName, status: d.status, processingNote: d.processingNote, extracted: decodeExtraction(d.extracted), createdAt: d.createdAt }));
    return { application: { id: app.id, status: app.status, amountCents: app.amountCents, termMonths: app.termMonths }, pillars: status.pillars,
      documents: evidence.map(d => ({ ...d, reviews: reviews.filter(r => r.documentId === d.id) })) };
  }

  async lenderDocument(actor: AuthUser, applicationId: string, documentId: string) {
    const { app } = await this.lenderApplication(actor, applicationId);
    const doc = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.id, documentId), eq(vaultDocuments.userId, app.userId)) });
    let fileName = doc?.originalName, storageKey: string | null | undefined = doc?.storageKey;
    if (!doc && documentId.startsWith('verification:')) {
      const verification = await this.db.query.personalVerifications.findFirst({ where: eq(personalVerifications.userId, app.userId) });
      const kind = documentId.slice('verification:'.length);
      storageKey = kind === 'identity' ? verification?.identityFileKey : kind === 'address' ? verification?.addressFileKey : null;
      fileName = kind === 'identity' ? 'identity-document' : 'proof-of-address';
    }
    if (!storageKey || !fileName) throw new NotFoundException();
    await this.audit.log(actor, 'vault.lender_document_viewed', 'vault_document', documentId, { applicationId });
    return { doc: { originalName: fileName }, buffer: await this.storage.get(storageKey) };
  }

  private async editableApplication(actor: AuthUser, applicationId: string) {
    const app = await this.db.query.personalLoanApplications.findFirst({ where: eq(personalLoanApplications.id, applicationId) });
    const admin = actor.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN');
    if (!app || (app.userId !== actor.id && !admin)) throw new NotFoundException();
    if (!['SUBMITTED', 'REFERRED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'OFFERS_AVAILABLE'].includes(app.status)) throw new BadRequestException('Documents can only be added while the application is under review.');
    return app;
  }

  async uploadForApplication(actor: AuthUser, applicationId: string, type: VaultDocumentType, consent: string, file: Express.Multer.File) {
    const app = await this.editableApplication(actor, applicationId);
    if (consent !== 'true') throw new BadRequestException('Confirm consent to attach this document to the application.');
    if (!file) throw new BadRequestException('Choose a document to upload');
    if (!ACCEPTED_MIME.includes(file.mimetype) || file.size > 10_000_000) throw new BadRequestException('Use a PDF, JPG or PNG under 10 MB');
    const prefix = file.buffer.subarray(0, 8).toString('hex');
    const valid = file.mimetype === 'application/pdf' ? file.buffer.subarray(0, 5).toString() === '%PDF-' : file.mimetype === 'image/png' ? prefix === '89504e470d0a1a0a' : prefix.startsWith('ffd8ff');
    if (!valid) throw new BadRequestException('The document content does not match its file type');
    const contentHash = createHash('sha256').update(file.buffer).digest('hex');
    let document = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.userId, app.userId), eq(vaultDocuments.contentHash, contentHash)) });
    if (!document) {
      const storageKey = await this.storage.put(file.buffer, file.originalname);
      document = await this.db.transaction(async tx => {
        const [created] = await tx.insert(vaultDocuments).values({ userId: app.userId, type, originalName: file.originalname.slice(0, 200), storageKey, contentHash, status: 'PROCESSING', processingNote: 'Securely received and attached to this application. Automated extraction is awaiting the OCR provider.' }).onConflictDoNothing().returning();
        if (!created) return tx.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.userId, app.userId), eq(vaultDocuments.contentHash, contentHash)) });
        await tx.insert(vaultProcessingJobs).values({ documentId: created.id, kind: type === 'BANK_STATEMENT' ? 'TRANSACTION_ANALYSIS' : 'OCR', status: 'AWAITING_PROVIDER' });
        await this.audit.log(actor, 'vault.application_document_received', 'vault_document', created.id, { type, sizeBytes: file.size, applicationId }, tx);
        return created;
      });
    }
    if (!document) throw new NotFoundException('Uploaded document was not found in the profile vault.');
    await this.db.insert(applicationVaultDocuments).values({ applicationId, documentId: document.id, linkedBy: actor.id }).onConflictDoNothing();
    await this.audit.log(actor, 'personal_loan.document_attached', 'personal_loan_application', applicationId, { documentId: document.id, type });
    return this.status(app.userId);
  }

  async applicationDocuments(actor: AuthUser, applicationId: string) {
    const app = await this.db.query.personalLoanApplications.findFirst({ where: eq(personalLoanApplications.id, applicationId) });
    const admin = actor.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN');
    if (!app || (app.userId !== actor.id && !admin)) throw new NotFoundException();
    const linked = await this.db.select({ document: vaultDocuments }).from(applicationVaultDocuments)
      .innerJoin(vaultDocuments, eq(vaultDocuments.id, applicationVaultDocuments.documentId))
      .where(eq(applicationVaultDocuments.applicationId, applicationId));
    return linked.map(({ document }) => ({ id: document.id, type: document.type, originalName: document.originalName, status: document.status, processingNote: document.processingNote, extracted: decodeExtraction(document.extracted), createdAt: document.createdAt }));
  }

  async applicationDocumentFile(actor: AuthUser, applicationId: string, documentId: string) {
    const [app] = await this.db.select().from(personalLoanApplications).where(eq(personalLoanApplications.id, applicationId));
    const [link] = await this.db.select().from(applicationVaultDocuments).where(and(eq(applicationVaultDocuments.applicationId, applicationId), eq(applicationVaultDocuments.documentId, documentId)));
    if (!app || !link) throw new NotFoundException();
    const admin = actor.roles.some(r => r === 'ADMIN' || r === 'SUPER_ADMIN');
    if (app.userId !== actor.id && !admin) {
      await this.lenderApplication(actor, applicationId);
    }
    const doc = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.id, documentId), eq(vaultDocuments.userId, app.userId)) });
    if (!doc) throw new NotFoundException();
    await this.audit.log(actor, 'personal_loan.document_viewed', 'personal_loan_application', applicationId, { documentId });
    return { doc, buffer: await this.storage.get(doc.storageKey) };
  }

  async lenderDocumentReview(actor: AuthUser, applicationId: string, documentId: string, status: 'ACCEPTED' | 'REJECTED' | 'REVOKED', comment: string) {
    const { app } = await this.lenderApplication(actor, applicationId);
    const [linked] = await this.db.select().from(applicationVaultDocuments).where(and(eq(applicationVaultDocuments.applicationId, applicationId), eq(applicationVaultDocuments.documentId, documentId)));
    if (!linked) throw new NotFoundException();
    let doc = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.id, documentId), eq(vaultDocuments.userId, app.userId)) });
    if (!doc) throw new NotFoundException();
    await this.db.transaction(async tx => {
      const reviewDocumentId = doc.id;
      await tx.insert(vaultDocumentReviews).values({ applicationId, userId: app.userId, documentId: reviewDocumentId, status, comment: comment.trim(), reviewerUserId: actor.id });
      await tx.update(vaultDocuments).set({ status, processingNote: comment.trim() }).where(eq(vaultDocuments.id, doc.id));
      await this.audit.log(actor, `vault.document_${status.toLowerCase()}`, 'vault_document', reviewDocumentId, { applicationId, comment: comment.trim() }, tx);
    });
    return this.lenderReviewPack(actor, applicationId);
  }

  async runLenderEvaluation(actor: AuthUser, applicationId: string) {
    const { app } = await this.lenderApplication(actor, applicationId);
    const status = await this.status(app.userId);
    const pillars = status.pillars;
    const steps: { pillar: VaultPillar; status: string; prompt: string; reason: string }[] = [
      { pillar: 'ID', status: pillars.id.status, prompt: 'Review the identity evidence and confirm the applicant matches the submitted documents.', reason: 'Identity evidence and applicant details.' },
      { pillar: 'RISK', status: pillars.risk.status, prompt: 'Review available transaction history and identify unexplained risk indicators.', reason: 'Cash flow and existing repayment obligations.' },
      { pillar: 'INCOME', status: pillars.income.status, prompt: 'Compare declared income with the evidence currently available.', reason: 'Income and affordability evidence.' },
      { pillar: 'FRAUD', status: pillars.fraud.status, prompt: 'Review the current fraud and address consistency indicators.', reason: 'Potential identity or location anomalies.' },
    ];
    const [validation] = await this.db.insert(vaultApplicationValidations).values({ userId: app.userId, amountCents: app.amountCents, termMonths: app.termMonths, status: 'COMPLETED', model: 'LENDER_REVIEW_V1', result: { steps, pending: steps.filter(s => !['VERIFIED', 'CALCULATED', 'MONITORING'].includes(s.status)).map(s => s.pillar) }, expiresAt: new Date(Date.now() + 30 * DAY), completedAt: new Date() }).returning();
    await this.audit.log(actor, 'vault.lender_evaluation_run', 'personal_loan_application', applicationId, { validationId: validation.id, model: validation.model });
    return { validation, pillars };
  }

  private async ensure(userId: string) {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user) throw new NotFoundException();
    await this.db.insert(applicantVaults).values({ userId, probationStartedAt: user.createdAt }).onConflictDoNothing();
    return user;
  }

  async processPendingDocuments(limit = 4) {
    const credential = await cloudVisionCredential();
    if (!credential) return { processed: 0, configured: false, waiting: true };
    let processed = 0;
    for (let index = 0; index < Math.max(1, Math.min(10, limit)); index++) {
      const claimed = await this.db.transaction(async tx => {
        const [job] = await tx.select().from(vaultProcessingJobs)
          .where(and(
            or(
              and(inArray(vaultProcessingJobs.status, ['AWAITING_PROVIDER', 'FAILED']), lt(vaultProcessingJobs.attempts, 3)),
              and(eq(vaultProcessingJobs.status, 'PROCESSING'), lt(vaultProcessingJobs.startedAt, new Date(Date.now() - 5 * 60_000)), lt(vaultProcessingJobs.attempts, 3)),
            ),
          ))
          .orderBy(asc(vaultProcessingJobs.createdAt)).limit(1).for('update', { skipLocked: true });
        if (!job) return null;
        const [document] = await tx.select().from(vaultDocuments).where(eq(vaultDocuments.id, job.documentId)).limit(1);
        if (!document) {
          await tx.update(vaultProcessingJobs).set({ status: 'FAILED', attempts: job.attempts + 1, errorCode: 'DOCUMENT_MISSING', completedAt: new Date() }).where(eq(vaultProcessingJobs.id, job.id));
          return null;
        }
        await tx.update(vaultProcessingJobs).set({ status: 'PROCESSING', attempts: job.attempts + 1, startedAt: new Date(), errorCode: null }).where(eq(vaultProcessingJobs.id, job.id));
        return { job, document };
      });
      if (!claimed) break;
      try {
        const file = await this.storage.get(claimed.document.storageKey);
        const mime = file.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : file.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : 'image/jpeg';
        const result = await analyzeVaultDocument(credential, claimed.document.type, mime, file);
        await this.db.transaction(async tx => {
          if (result.portraitJpeg) {
            const [saved] = await tx.insert(customerProfilePhotos).values({
              userId: claimed.document.userId, jpeg: result.portraitJpeg,
              source: 'ID_DOCUMENT', verificationStatus: 'UNVERIFIED', sourceDocumentId: claimed.document.id,
            }).onConflictDoNothing().returning({ userId: customerProfilePhotos.userId });
            result.extraction.portrait!.saved = !!saved;
          }
          await tx.update(vaultDocuments).set({
            status: 'EXTRACTED', extracted: { encrypted: true, ciphertext: encryptIdentity(JSON.stringify(result.extraction)) },
            processingNote: 'Extraction complete. Review the details in your secure vault; they are not verified.', processedAt: new Date(),
          }).where(eq(vaultDocuments.id, claimed.document.id));
          await tx.update(vaultProcessingJobs).set({ status: 'COMPLETED', completedAt: new Date(), errorCode: null }).where(eq(vaultProcessingJobs.id, claimed.job.id));
          for (const [key, value] of Object.entries(result.extraction.fields)) {
            if (value === null || value === '') continue;
            const pillar: VaultPillar = claimed.document.type === 'BANK_STATEMENT' ? 'RISK' : claimed.document.type === 'PROOF_OF_INCOME' ? 'INCOME' : 'ID';
            await tx.insert(vaultFacts).values({ userId: claimed.document.userId, pillar, key, value: { encrypted: true, ciphertext: encryptIdentity(JSON.stringify(value)) }, confidenceBps: result.extraction.confidenceBps, verified: 0, sourceDocumentId: claimed.document.id });
          }
          await tx.insert(activityNotifications).values({
            userId: claimed.document.userId, eventKey: 'vault-document-processed:' + claimed.document.id,
            title: 'Document summary ready', body: 'We finished reading your file. Sign in to review the extracted details and correct anything that does not match.', path: '/app/data-vault', cta: 'Review details', owner: 'Applicant',
          }).onConflictDoNothing();
          await this.audit.log(null, 'vault.document_extraction_completed', 'vault_document', claimed.document.id, {
            type: claimed.document.type, confidenceBps: result.extraction.confidenceBps,
            reviewRequired: true, portraitDetected: result.extraction.portrait?.detected ?? false,
          }, tx);
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'ANALYSIS_FAILED';
        const safeCode = /^(?:VISION_HTTP_\d{3}|VISION_EMPTY_RESULT|DOCUMENT_TEXT_NOT_FOUND|PDF_PAGE_LIMIT|PDF_INVALID|IMAGE_INVALID)$/.test(message) ? message : 'ANALYSIS_FAILED';
        const processingNote = documentAnalysisFailureNote(error);
        const notificationBody = processingNote;
        await this.db.transaction(async tx => {
          await tx.update(vaultProcessingJobs).set({ status: 'FAILED', completedAt: new Date(), errorCode: safeCode }).where(eq(vaultProcessingJobs.id, claimed.job.id));
          await tx.update(vaultDocuments).set({ status: 'REVIEW_REQUIRED', processingNote, processedAt: new Date() }).where(eq(vaultDocuments.id, claimed.document.id));
          await tx.insert(activityNotifications).values({
            userId: claimed.document.userId, eventKey: 'vault-document-attention:' + claimed.document.id,
            title: message === 'PDF_PAGE_LIMIT' ? 'Split this statement into shorter files' : 'Document needs a clearer copy', body: notificationBody,
            path: '/app/data-vault', cta: 'Review document', owner: 'Applicant',
          }).onConflictDoNothing();
          await this.audit.log(null, 'vault.document_extraction_needs_review', 'vault_document', claimed.document.id, { type: claimed.document.type, errorCode: safeCode }, tx);
        });
      }
      processed++;
    }
    return { processed, configured: true, waiting: false };
  }

  private async syncLegacyVerificationDocuments(userId: string) {
    const verification = await this.db.query.personalVerifications.findFirst({ where: eq(personalVerifications.userId, userId) });
    if (!verification) return;
    const legacy = [
      { type: 'ID_DOCUMENT' as const, key: verification.identityFileKey, name: 'Identity document' },
      { type: 'PROOF_OF_ADDRESS' as const, key: verification.addressFileKey, name: 'Proof of address' },
    ];
    for (const item of legacy) {
      const [existingType] = await this.db.select({ id: vaultDocuments.id }).from(vaultDocuments).where(and(eq(vaultDocuments.userId, userId), eq(vaultDocuments.type, item.type))).limit(1);
      if (existingType) continue;
      try {
        const buffer = await this.storage.get(item.key), contentHash = createHash('sha256').update(buffer).digest('hex');
        const [duplicate] = await this.db.select({ id: vaultDocuments.id }).from(vaultDocuments).where(and(eq(vaultDocuments.userId, userId), eq(vaultDocuments.contentHash, contentHash))).limit(1);
        if (duplicate) continue;
        const [doc] = await this.db.insert(vaultDocuments).values({ userId, type: item.type, originalName: item.name, storageKey: item.key, contentHash, status: 'PROCESSING', processingNote: 'Securely linked from your existing verification profile. Automated extraction is waiting for the OCR provider to be activated.' }).onConflictDoNothing().returning();
        if (doc) await this.db.insert(vaultProcessingJobs).values({ documentId: doc.id, kind: 'OCR', status: 'AWAITING_PROVIDER' });
      } catch { /* Keep the verification record intact if a legacy file is unavailable. */ }
    }
  }

  async status(userId: string) {
    const user = await this.ensure(userId);
    await this.syncLegacyVerificationDocuments(userId);
    const [vault, verification, documents, settings, kyc] = await Promise.all([
      this.db.query.applicantVaults.findFirst({ where: eq(applicantVaults.userId, userId) }),
      this.db.query.personalVerifications.findFirst({ where: eq(personalVerifications.userId, userId) }),
      this.db.select({ id: vaultDocuments.id, type: vaultDocuments.type, originalName: vaultDocuments.originalName, status: vaultDocuments.status, processingNote: vaultDocuments.processingNote, extracted: vaultDocuments.extracted, createdAt: vaultDocuments.createdAt, observedFrom: vaultDocuments.observedFrom, observedTo: vaultDocuments.observedTo }).from(vaultDocuments).where(eq(vaultDocuments.userId, userId)).orderBy(desc(vaultDocuments.createdAt)),
      this.settings.get(),
      this.db.query.kycProfiles.findFirst({ where: eq(kycProfiles.userId, userId) }),
    ]);
    const decodedDocuments = documents.map(doc => ({ ...doc, extracted: decodeExtraction(doc.extracted) }));
    const newest = (type: VaultDocumentType) => decodedDocuments.find((d) => d.type === type);
    const identity = verification ? { status: verification.status, updatedAt: verification.createdAt } : newest('ID_DOCUMENT');
    const address = verification ? { status: verification.status, updatedAt: verification.createdAt } : newest('PROOF_OF_ADDRESS');
    const bank = newest('BANK_STATEMENT');
    const income = newest('PROOF_OF_INCOME');
    // A supplied identity number and a statement start the application.
    // Document verification and lender approval remain separate steps.
    const hasIdentityNumber = !!(user.identityEncrypted || kyc?.idNumber || verification?.identityNumber);
    const required = [
      { key: 'identityNumber', label: 'ID or passport number', supplied: hasIdentityNumber, status: hasIdentityNumber ? 'ON_FILE' : 'MISSING' },
      { key: 'bank', label: 'Bank statements', supplied: !!bank, status: bank?.status ?? 'MISSING' },
    ];
    const optional = [
      { key: 'identity', label: 'Identity document', supplied: !!identity, status: identity?.status ?? 'MISSING' },
      { key: 'address', label: 'Proof of address', supplied: !!address, status: address?.status ?? 'MISSING' },
      { key: 'income', label: 'Proof of income', supplied: !!income, status: income?.status ?? 'MISSING' },
    ];
    const probationDays = settings.applicantProbationDays;
    const probationEndsAt = new Date(user.createdAt.getTime() + probationDays * DAY);
    const probationComplete = probationDays === 0 || probationEndsAt <= new Date();
    const fastTrackReady = required.every((item) => item.supplied);
    const eligible = probationComplete || fastTrackReady;
    const idVerified = verification?.status === 'VERIFIED';
    const statementProcessed = bank?.status === 'PROCESSED' || bank?.status === 'EXTRACTED';
    const incomeProcessed = income?.status === 'PROCESSED' || income?.status === 'EXTRACTED';
    return {
      eligible,
      eligibilityBasis: probationComplete ? 'PROBATION_COMPLETE' : fastTrackReady ? 'FAST_TRACK_EVIDENCE' : 'PROBATION',
      probation: { days: probationDays, startedAt: user.createdAt, endsAt: probationEndsAt, complete: probationComplete, daysRemaining: probationComplete ? 0 : Math.max(1, Math.ceil((probationEndsAt.getTime() - Date.now()) / DAY)) },
      fastTrack: { ready: fastTrackReady, required, optional },
      pillars: {
        id: { status: idVerified ? 'VERIFIED' : identity && address ? 'IN_REVIEW' : 'BUILDING', confidenceBps: idVerified ? 10000 : identity ? 3000 : 0 },
        risk: { status: statementProcessed ? 'CALCULATED' : bank ? 'PROCESSING' : 'BUILDING', score: vault?.riskScore ?? null, confidenceBps: vault?.riskConfidenceBps ?? 0 },
        income: { status: statementProcessed && incomeProcessed ? 'VERIFIED' : bank || income ? 'PROCESSING' : 'BUILDING', trueDisposableIncomeCents: vault?.trueDisposableIncomeCents ?? null, confidenceBps: vault?.incomeConfidenceBps ?? 0 },
        fraud: { status: vault?.fraudStatus ?? 'MONITORING', score: vault?.fraudScore ?? null, homeBase: vault?.homeBaseModel ?? { sampleCount: 0, confidenceBps: 0, addressConsistent: null } },
      },
      locationMonitoring: { enabled: !!vault?.locationConsentAt && !vault.locationConsentRevokedAt, consentAt: vault?.locationConsentAt ?? null },
      documents: decodedDocuments,
    };
  }

  async acceptMonthlyIncome(actor: AuthUser, documentId: string) {
    const document = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.id, documentId), eq(vaultDocuments.userId, actor.id)) });
    const extraction = decodeExtraction(document?.extracted) as { fields?: Record<string, unknown> } | null;
    const fields = extraction?.fields ?? {};
    if (!document || document.type !== 'PROOF_OF_INCOME' || document.status !== 'EXTRACTED' || !extraction) throw new NotFoundException('Processed income document not found.');
    if (typeof fields.netIncomeCents !== 'number' || fields.netIncomeCents <= 0) throw new BadRequestException('A readable net pay amount was not found.');
    if (typeof fields.payPeriod !== 'string' || !/month/i.test(fields.payPeriod)) throw new BadRequestException('This payslip does not clearly identify a monthly pay period. Enter the amount in your profile instead.');
    const monthlyIncomeCents = fields.netIncomeCents;

    await this.db.transaction(async tx => {
      const currentDraft = await tx.query.serviceDrafts.findFirst({ where: eq(serviceDrafts.userId, actor.id) });
      let answers: Record<string, unknown> = {};
      if (currentDraft && Date.now() - currentDraft.updatedAt.getTime() < 30 * DAY) {
        try { answers = JSON.parse(decryptIdentity(currentDraft.encrypted)) as Record<string, unknown>; } catch { /* replace an unreadable stale draft safely */ }
      }
      const updatedAnswers = { ...answers, income: monthlyIncomeCents };
      await tx.insert(serviceDrafts).values({ userId: actor.id, encrypted: encryptIdentity(JSON.stringify(updatedAnswers)), updatedAt: new Date() })
        .onConflictDoUpdate({ target: serviceDrafts.userId, set: { encrypted: encryptIdentity(JSON.stringify(updatedAnswers)), updatedAt: new Date() } });
      const kyc = await tx.query.kycProfiles.findFirst({ where: eq(kycProfiles.userId, actor.id) });
      if (kyc) await tx.update(kycProfiles).set({ monthlyIncomeCents, ...(typeof fields.employer === 'string' && fields.employer ? { employerName: fields.employer.slice(0, 160) } : {}), updatedAt: new Date() }).where(eq(kycProfiles.userId, actor.id));
      await this.audit.log(actor, 'vault.income_accepted_as_declared', 'vault_document', document.id, { field: 'monthlyIncomeCents', source: 'monthly_net_pay', updatedKyc: !!kyc }, tx);
    });
    return this.status(actor.id);
  }

  async startValidation(actor: AuthUser, dto: StartVaultValidationDto) {
    const status = await this.status(actor.id);
    const steps: { pillar: VaultPillar; status: string; prompt: string; reason: string }[] = [
      { pillar: 'ID', status: status.pillars.id.status, prompt: status.pillars.id.status === 'VERIFIED' ? 'Confirm that your verified identity details are still current.' : 'Your identity evidence is incomplete or still under review. Add any clarification that may help the lender.', reason: 'Identity and address evidence must describe the same person.' },
      { pillar: 'RISK', status: status.pillars.risk.status, prompt: status.pillars.risk.score == null ? 'Transaction analysis is incomplete. You may add context about returned payments, missed debits or unusual transactions.' : 'Confirm that the risk summary reflects your recent banking behaviour.', reason: 'Unexplained transaction patterns may require lender review.' },
      { pillar: 'INCOME', status: status.pillars.income.status, prompt: status.pillars.income.trueDisposableIncomeCents == null ? 'Verified disposable income is not available yet. Add current income or expense context if useful.' : `Confirm that your verified disposable income of R${(status.pillars.income.trueDisposableIncomeCents / 100).toFixed(2)} is still representative.`, reason: 'Income evidence and bank deposits should agree.' },
      { pillar: 'FRAUD', status: status.pillars.fraud.status, prompt: 'Confirm that your identity, address and device activity belong to you. Explain any recent move or unusual location if relevant.', reason: 'Contradictory identity or address signals must be investigated, not automatically declined.' },
    ];
    const [check] = await this.db.insert(vaultApplicationValidations).values({ userId: actor.id, amountCents: dto.amountCents, termMonths: dto.termMonths, result: { steps }, expiresAt: new Date(Date.now() + DAY) }).returning();
    await this.audit.log(actor, 'vault.application_validation_started', 'vault_validation', check.id, { amountCents: dto.amountCents, termMonths: dto.termMonths });
    return check;
  }

  async completeValidation(actor: AuthUser, id: string, dto: CompleteVaultValidationDto) {
    const check = await this.db.query.vaultApplicationValidations.findFirst({ where: and(eq(vaultApplicationValidations.id, id), eq(vaultApplicationValidations.userId, actor.id)) });
    if (!check || check.expiresAt <= new Date()) throw new BadRequestException('This validation has expired. Start again.');
    if (check.status === 'COMPLETED') return check;
    const expected: VaultPillar[] = ['ID', 'RISK', 'INCOME', 'FRAUD'];
    if (new Set(dto.responses.map((r) => r.pillar)).size !== expected.length || expected.some((p) => !dto.responses.some((r) => r.pillar === p))) throw new BadRequestException('Confirm, answer or skip each verification pillar');
    for (const response of dto.responses) if (response.disposition === 'ANSWERED' && (response.answer?.trim().length ?? 0) < 3) throw new BadRequestException(`Add a short clarification for ${response.pillar}`);
    const pending = dto.responses.filter((r) => r.disposition === 'SKIPPED').map((r) => r.pillar);
    const [updated] = await this.db.update(vaultApplicationValidations).set({ status: 'COMPLETED', completedAt: new Date(), result: { ...(check.result as any), responses: dto.responses.map((r) => ({ ...r, answer: r.answer?.trim() })), pending } }).where(and(eq(vaultApplicationValidations.id, id), eq(vaultApplicationValidations.status, 'OPEN'))).returning();
    await this.audit.log(actor, 'vault.application_validation_completed', 'vault_validation', id, { pending }, undefined);
    return updated ?? check;
  }

  async assertEligible(userId: string, validationId?: string) {
    const status = await this.status(userId);
    const validation = validationId ? await this.db.query.vaultApplicationValidations.findFirst({ where: and(eq(vaultApplicationValidations.id, validationId), eq(vaultApplicationValidations.userId, userId), eq(vaultApplicationValidations.status, 'COMPLETED')) }) : null;
    if (validation && validation.expiresAt <= new Date()) throw new ForbiddenException('Your four-pillar validation has expired. Run it again.');
    if (!status.eligible) throw new ForbiddenException({
      message: `Your ${status.probation.days}-day eligibility period is still active. Add the missing vault evidence to fast-track your loan request.`,
      code: 'VAULT_PROBATION',
      vault: status,
    });
    return { status, validation };
  }

  async loanSnapshot(userId: string, validationId?: string) {
    const { status, validation } = await this.assertEligible(userId, validationId);
    return {
      capturedAt: new Date().toISOString(),
      eligibilityBasis: validation ? 'FOUR_PILLAR_VALIDATION' : status.eligibilityBasis,
      pillars: status.pillars,
      evidence: status.fastTrack.required.map(({ key, supplied, status: evidenceStatus }) => ({ key, supplied, status: evidenceStatus })),
      validation: validation ? { id: validation.id, model: validation.model, pending: validation.result.pending ?? [] } : null,
    };
  }

  async upload(actor: AuthUser, type: VaultDocumentType, file: Express.Multer.File, observedFrom?: string, observedTo?: string) {
    await this.ensure(actor.id);
    if (!file) throw new BadRequestException('Choose a document to upload');
    if (!ACCEPTED_MIME.includes(file.mimetype) || file.size > 10_000_000) throw new BadRequestException('Use a PDF, JPG or PNG under 10 MB');
    const prefix = file.buffer.subarray(0, 8).toString('hex');
    const valid = file.mimetype === 'application/pdf' ? file.buffer.subarray(0, 5).toString() === '%PDF-' : file.mimetype === 'image/png' ? prefix === '89504e470d0a1a0a' : prefix.startsWith('ffd8ff');
    if (!valid) throw new BadRequestException('The document content does not match its file type');
    // Statement coverage is determined from the document by the lender/analysis provider.
    // Keep legacy date fields optional for older clients, but never require them.
    const from = observedFrom ? new Date(observedFrom) : null, to = observedTo ? new Date(observedTo) : null;
    const contentHash = createHash('sha256').update(file.buffer).digest('hex');
    const duplicate = await this.db.query.vaultDocuments.findFirst({ where: and(eq(vaultDocuments.userId, actor.id), eq(vaultDocuments.contentHash, contentHash)) });
    if (duplicate) return this.status(actor.id);
    const storageKey = await this.storage.put(file.buffer, file.originalname);
    await this.db.transaction(async (tx) => {
      const [document] = await tx.insert(vaultDocuments).values({ userId: actor.id, type, originalName: file.originalname.slice(0, 200), storageKey, contentHash, status: 'PROCESSING', processingNote: 'Securely received. Automated extraction provider is awaiting activation.', observedFrom: from, observedTo: to }).returning();
      await tx.insert(vaultProcessingJobs).values({ documentId: document.id, kind: type === 'BANK_STATEMENT' ? 'TRANSACTION_ANALYSIS' : 'OCR', status: 'AWAITING_PROVIDER' });
      await this.audit.log(actor, 'vault.document_received', 'vault_document', document.id, { type, sizeBytes: file.size }, tx);
    });
    return this.status(actor.id);
  }

  async startUpload(actor: AuthUser, input: { type: VaultDocumentType; originalName: string; mimeType: string; totalBytes: number; applicationId?: string; consent?: string; observedFrom?: string; observedTo?: string }) {
    if (!ACCEPTED_MIME.includes(input.mimeType) || !Number.isInteger(input.totalBytes) || input.totalBytes < 1 || input.totalBytes > 10_000_000) throw new BadRequestException('Use a PDF, JPG or PNG under 10 MB.');
    if (input.applicationId && input.consent !== 'true') throw new BadRequestException('Confirm consent to attach this document to the application.');
    if (input.applicationId) await this.editableApplication(actor, input.applicationId);
    const partCount = Math.ceil(input.totalBytes / 800_000);
    if (partCount > 13) throw new BadRequestException('This file is too large to upload securely.');
    const observedFrom = input.observedFrom ? new Date(input.observedFrom) : null;
    const observedTo = input.observedTo ? new Date(input.observedTo) : null;
    if ((observedFrom && Number.isNaN(observedFrom.getTime())) || (observedTo && Number.isNaN(observedTo.getTime()))) throw new BadRequestException('Check the optional statement dates.');
    const [session] = await this.db.insert(vaultUploadSessions).values({ userId: actor.id, applicationId: input.applicationId ?? null, type: input.type, originalName: input.originalName.trim().slice(0, 200) || 'evidence', mimeType: input.mimeType, totalBytes: input.totalBytes, partCount, consent: input.consent === 'true' ? 1 : 0, observedFrom, observedTo, expiresAt: new Date(Date.now() + 60 * 60_000) }).returning({ id: vaultUploadSessions.id, partCount: vaultUploadSessions.partCount, expiresAt: vaultUploadSessions.expiresAt });
    await this.audit.log(actor, 'vault.upload_started', 'vault_upload', session.id, { type: input.type, sizeBytes: input.totalBytes, partCount });
    return session;
  }

  async uploadPart(actor: AuthUser, id: string, partNumber: number, file: Express.Multer.File) {
    const session = await this.db.query.vaultUploadSessions.findFirst({ where: and(eq(vaultUploadSessions.id, id), eq(vaultUploadSessions.userId, actor.id)) });
    if (!session || session.expiresAt <= new Date()) throw new NotFoundException('This upload has expired. Start again.');
    if (!Number.isInteger(partNumber) || partNumber < 0 || partNumber >= session.partCount || !file?.buffer || file.size < 1 || file.size > 900_000) throw new BadRequestException('Upload part is missing or outside the allowed size.');
    const contentHash = createHash('sha256').update(file.buffer).digest('hex');
    await this.db.insert(vaultUploadParts).values({ sessionId: id, partNumber, content: file.buffer, sizeBytes: file.size, contentHash }).onConflictDoUpdate({ target: [vaultUploadParts.sessionId, vaultUploadParts.partNumber], set: { content: file.buffer, sizeBytes: file.size, contentHash, createdAt: new Date() } });
    return { uploaded: true, partNumber, partCount: session.partCount };
  }

  async completeUpload(actor: AuthUser, id: string) {
    const session = await this.db.query.vaultUploadSessions.findFirst({ where: and(eq(vaultUploadSessions.id, id), eq(vaultUploadSessions.userId, actor.id)) });
    if (!session || session.expiresAt <= new Date()) throw new NotFoundException('This upload has expired. Start again.');
    const parts = await this.db.select().from(vaultUploadParts).where(eq(vaultUploadParts.sessionId, id)).orderBy(asc(vaultUploadParts.partNumber));
    if (parts.length !== session.partCount || parts.some((part, index) => part.partNumber !== index) || parts.reduce((sum, part) => sum + part.sizeBytes, 0) !== session.totalBytes) throw new BadRequestException('Some file parts did not arrive. Retry the upload.');
    const buffer = Buffer.concat(parts.map(part => Buffer.from(part.content)));
    if (buffer.length !== session.totalBytes) throw new BadRequestException('The uploaded file could not be reconstructed. Retry.');
    const file = { originalname: session.originalName, mimetype: session.mimeType, size: buffer.length, buffer } as Express.Multer.File;
    const status = session.applicationId
      ? await this.uploadForApplication(actor, session.applicationId, session.type, session.consent === 1 ? 'true' : 'false', file)
      : await this.upload(actor, session.type, file, session.observedFrom?.toISOString(), session.observedTo?.toISOString());
    await this.db.delete(vaultUploadSessions).where(and(eq(vaultUploadSessions.id, id), eq(vaultUploadSessions.userId, actor.id)));
    return status;
  }

  async setLocationConsent(actor: AuthUser, enabled: boolean) {
    await this.ensure(actor.id);
    const now = new Date();
    await this.db.update(applicantVaults).set(enabled ? { locationConsentAt: now, locationConsentRevokedAt: null, updatedAt: now } : { locationConsentRevokedAt: now, updatedAt: now }).where(eq(applicantVaults.userId, actor.id));
    await this.audit.log(actor, enabled ? 'vault.location_consent_granted' : 'vault.location_consent_revoked', 'applicant_vault', actor.id, {});
    return this.status(actor.id);
  }

  async location(actor: AuthUser, dto: VaultLocationDto) {
    const vault = await this.db.query.applicantVaults.findFirst({ where: eq(applicantVaults.userId, actor.id) });
    if (!vault?.locationConsentAt || vault.locationConsentRevokedAt) throw new ForbiddenException('Enable optional location monitoring first');
    const observedAt = new Date(dto.observedAt);
    if (Math.abs(Date.now() - observedAt.getTime()) > 2 * DAY) throw new BadRequestException('Location sample is outside the accepted time window');
    const [latest] = await this.db.select({ observedAt: vaultLocationSamples.observedAt }).from(vaultLocationSamples).where(and(eq(vaultLocationSamples.userId, actor.id), gte(vaultLocationSamples.observedAt, new Date(Date.now() - 20 * 3_600_000)))).limit(1);
    if (latest) return this.status(actor.id);
    const encrypted = encryptIdentity(JSON.stringify({ latitude: dto.latitude, longitude: dto.longitude }));
    await this.db.transaction(async (tx) => {
      await tx.insert(vaultLocationSamples).values({ userId: actor.id, locationEncrypted: encrypted, accuracyMeters: dto.accuracyMeters, source: dto.source, observedAt });
      const samples = await tx.select({ id: vaultLocationSamples.id }).from(vaultLocationSamples).where(eq(vaultLocationSamples.userId, actor.id));
      await tx.update(applicantVaults).set({ homeBaseModel: { sampleCount: samples.length, confidenceBps: Math.min(9000, samples.length * 300), addressConsistent: null }, updatedAt: new Date() }).where(eq(applicantVaults.userId, actor.id));
      await this.audit.log(actor, 'vault.location_sample_received', 'applicant_vault', actor.id, { source: dto.source, accuracyMeters: dto.accuracyMeters }, tx);
    });
    return this.status(actor.id);
  }
}
