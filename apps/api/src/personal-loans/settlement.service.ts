import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { and, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { createHash, randomUUID } from "crypto";
import { compare } from "bcryptjs";
import { addDays, addMonths, quoteLoan, formatZAR } from "@xtra/shared";
import { z } from "zod";
import { InjectDb } from "../common/db.module";
import { companyAddress, companySender } from "../common/company-email-directory";
import { Db, DbOrTx } from "../db/client";
import {
  users,
  personalLoanApplications as applications,
  applicationVaultDocuments,
  vaultDocuments,
  vaultDocumentReviews,
  personalVerifications,
  kycProfiles,
  lenderOrgs,
  loanOffers,
  loans,
  installments,
} from "../db/schema";
import {
  agreements,
  beneficiaries,
  movements,
  moneyEvents,
  applicationEvents,
  externalLoanPayments,
} from "./settlement.schema";
import { Accounts, LedgerService } from "../common/ledger.service";
import { AuditService } from "../common/audit.service";
import { SettingsService } from "../common/settings.service";
import { CreditService } from '../consumer/credit.service';
import { LoansService } from '../consumer/loans.service';
import { offerCapacity } from '../consumer/credit-engine';
import { PDFDocument } from 'pdf-lib';
import { makeAgencyPdf, validateContractText } from '../lender/agency-exports';
import { validateSignature } from '../auth/signature-image';
import { saveAgreementSignature } from './account-wallet';
import { createApplicationOffer } from './application-offer';
import { AuthUser } from "../common/auth";
import { encryptIdentity, decryptIdentity } from "../auth/identity-crypto";
import { MoneyConnector, MoneyEvent, providerEvent } from "./money-connector";
import { lenderAgentRuns, applicationLenderAccess } from "./lender-ai.schema";
import {
  approveInput,
  acceptInput,
  beneficiaryInput,
  withdrawInput,
  manualWithdrawalDecision,
} from "./settlement.dto";
const digest = (v: unknown) =>
  createHash("sha256")
    .update(typeof v === "string" ? v : JSON.stringify(v))
    .digest("hex");
export const loanDepositReference = (applicationId: string) => `XC${digest(applicationId).slice(0, 16).toUpperCase()}`;
const isAdmin = (a: AuthUser) =>
  a.roles.some((r) => r === "ADMIN" || r === "SUPER_ADMIN");
import { lockBankReference } from './bank-reference';
import type { ExternalPaymentInput } from './settlement.dto';
const calendar = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Johannesburg',dateStyle:'short'});
const reserve = (id: string) => `liability:funding_reserved:${id}`;
const hold = (id: string) => `liability:withdrawal_pending:${id}`;
export const southAfricanBanks = [
  { code: 'ABSA', name: 'Absa Bank Limited' },
  { code: 'AFRICAN_BANK', name: 'African Bank Limited' },
  { code: 'BIDVEST', name: 'Bidvest Bank Limited' },
  { code: 'CAPITEC', name: 'Capitec Bank Limited' },
  { code: 'DISCOVERY', name: 'Discovery Bank Limited' },
  { code: 'FNB', name: 'FirstRand Bank Limited (FNB)' },
  { code: 'INVESTEC', name: 'Investec Bank Limited' },
  { code: 'OM_BANK', name: 'OM Bank Limited' },
  { code: 'NEDBANK', name: 'Nedbank Limited' },
  { code: 'STANDARD_BANK', name: 'The Standard Bank of South Africa Limited' },
  { code: 'GOTYME', name: 'GoTyme Bank Limited' },
  { code: 'BANK_ZERO', name: 'Bank Zero Mutual Bank' },
  { code: 'FINBOND', name: 'Finbond Mutual Bank' },
  { code: 'GBS', name: 'GBS Mutual Bank' },
  { code: 'ENL', name: 'eNL Mutual Bank' },
  { code: 'ACCESS', name: 'Access Bank (South Africa) Limited' },
  { code: 'ALBARAKA', name: 'Albaraka Bank Limited' },
  { code: 'HBZ', name: 'HBZ Bank Limited' },
  { code: 'BANK_OF_CHINA', name: 'Bank of China Limited — Johannesburg Branch' },
  { code: 'BANK_OF_COMMUNICATIONS', name: 'Bank of Communications — Johannesburg Branch' },
  { code: 'BANK_OF_TAIWAN', name: 'Bank of Taiwan — South Africa Branch' },
  { code: 'CHINA_CONSTRUCTION', name: 'China Construction Bank — Johannesburg Branch' },
  { code: 'CITIBANK', name: 'Citibank N.A.' },
  { code: 'DEUTSCHE_BANK', name: 'Deutsche Bank AG' },
  { code: 'GOLDMAN_SACHS', name: 'Goldman Sachs International Bank — Johannesburg Branch' },
  { code: 'JPMORGAN', name: 'JPMorgan Chase Bank — Johannesburg Branch' },
  { code: 'STANDARD_CHARTERED', name: 'Standard Chartered Bank — Johannesburg Branch' },
  { code: 'STATE_BANK_OF_INDIA', name: 'State Bank of India' },
  { code: 'DITSOBOTLA_COOP', name: 'Ditsobotla Primary & Credit Co-operative Bank' },
  { code: 'GIG_COOP', name: 'GIG Co-operative Bank Ltd' },
  { code: 'KSK_COOP', name: 'KSK Koöperatiewe Bank Beperk' },
  { code: 'OSK_COOP', name: 'OSK Koöperatiewe Bank Beperk' },
  { code: 'ZIPHAKAMISE_COOP', name: 'Ziphakamise Savings & Credit Co-operative Bank' },
] as const;
const safeMovement = (m: typeof movements.$inferSelect) => {
  const { requestHash, clientKey, leaseUntil, ...safe } = m;
  return safe;
};
@Injectable()
export class SettlementService {
  constructor(
    @InjectDb() private db: Db,
    private ledger: LedgerService,
    private audit: AuditService,
    private settings: SettingsService,
    private connector: MoneyConnector,
    private credit: CreditService,
    private loans: LoansService,
  ) {}
  configuration() {
    return this.connector.readiness();
  }
  async banks() {
    return southAfricanBanks;
  }
  private async event(
    tx: DbOrTx,
    id: string,
    actorId: string | null,
    status: string,
    message: string,
  ) {
    await tx
      .insert(applicationEvents)
      .values({ applicationId: id, actorId, status, message });
  }
  private async app(
    a: AuthUser,
    id: string,
    tx: DbOrTx = this.db,
    lock = false,
  ) {
    const query = tx.select().from(applications).where(eq(applications.id, id));
    const [app] = await (lock ? query.for("update") : query);
    if (!app) throw new NotFoundException();
    if (app.userId !== a.id && !isAdmin(a)) {
      const [l] = await tx
        .select()
        .from(lenderOrgs)
        .where(eq(lenderOrgs.ownerUserId, a.id));
      const openForOffer = !app.lenderId && ["SUBMITTED", "REFERRED", "UNDER_REVIEW", "ACTION_REQUIRED", "OFFERS_AVAILABLE"].includes(app.status);
      if (!l || l.accreditationStatus !== "ACCREDITED" || (!openForOffer && l.id !== app.lenderId))
        throw new NotFoundException();
    }
    return app;
  }
  private async password(a: AuthUser, password: string) {
    const [u] = await this.db.select().from(users).where(eq(users.id, a.id));
    if (!u?.passwordHash || !(await compare(password, u.passwordHash)))
      throw new UnauthorizedException("Confirm your current account password.");
  }
  private async eligibleUser(id: string, tx: DbOrTx) {
    const [u] = await tx.select().from(users).where(eq(users.id, id));
    const [v] = await tx
      .select()
      .from(personalVerifications)
      .where(eq(personalVerifications.userId, id));
    const [k] = await tx
      .select()
      .from(kycProfiles)
      .where(eq(kycProfiles.userId, id));
    if (
      !u ||
      u.status !== "ACTIVE" ||
      !u.profileComplete ||
      v?.status !== "VERIFIED" ||
      k?.status !== "VERIFIED"
    )
      throw new BadRequestException(
        "Verified identity and an active complete profile are required.",
      );
    return u;
  }
  async detail(a: AuthUser, id: string) {
    // Sharing grants read access to the request only. Mutation helpers retain
    // their original selected-lender checks; agreements and evidence stay private.
    if(a.roles.includes('LENDER')&&!isAdmin(a)){
      const [shared]=await this.db.select({app:applications, viewerLenderId:lenderOrgs.id}).from(applicationLenderAccess)
        .innerJoin(applications,eq(applications.id,applicationLenderAccess.applicationId))
        .innerJoin(lenderOrgs,eq(lenderOrgs.id,applicationLenderAccess.lenderId))
        .where(and(eq(applications.id,id),eq(lenderOrgs.ownerUserId,a.id),eq(lenderOrgs.accreditationStatus,'ACCREDITED'),eq(applicationLenderAccess.active,1)));
      if(shared&&shared.app.lenderId!==shared.viewerLenderId){
        return {sharedReadOnly:true,application:{...shared.app,reviewNotes:null},agreement:null,timeline:[],funding:[],configuration:this.configuration()};
      }
    }
    const app = await this.app(a, id);
    const [agreement] = await this.db
      .select()
      .from(agreements)
      .where(eq(agreements.applicationId, id));
    const signing=agreement ? (await this.db.execute<{signature_protocol:number; signed_at:Date|null}>(sql`SELECT a.signature_protocol,s.signed_at
      FROM personal_agreements a LEFT JOIN personal_lender_signatures s ON s.agreement_id=a.id AND s.digest=a.digest WHERE a.id=${agreement.id}`)).rows[0] : undefined;
    const timeline = await this.db
      .select()
      .from(applicationEvents)
      .where(eq(applicationEvents.applicationId, id))
      .orderBy(applicationEvents.createdAt);
    const funding = agreement
      ? await this.db
          .select()
          .from(movements)
          .where(eq(movements.agreementId, agreement.id))
      : [];
    // Underwriting references are internal evidence, not applicant messages.
    const visible = agreement
      ? (() => {
          const {
            assessmentReference,
            mandateReference,
            legalReference,
            ...r
          } = agreement;
          return r;
        })()
      : null;
    const [humanReview]=await this.db.select().from(lenderAgentRuns).where(and(eq(lenderAgentRuns.applicationId,id),eq(lenderAgentRuns.step,"HUMAN_REVIEW"),eq(lenderAgentRuns.result,"OPEN")));
    const [externalPayment] = await this.db.select().from(externalLoanPayments).where(eq(externalLoanPayments.applicationId, id));
    const linkedDocuments = await this.db.select({ document: vaultDocuments }).from(applicationVaultDocuments)
      .innerJoin(vaultDocuments, eq(vaultDocuments.id, applicationVaultDocuments.documentId))
      .where(eq(applicationVaultDocuments.applicationId, id)).orderBy(applicationVaultDocuments.createdAt);
    const docReviews = linkedDocuments.length ? await this.db.select().from(vaultDocumentReviews)
      .where(and(eq(vaultDocumentReviews.applicationId, id), inArray(vaultDocumentReviews.documentId, linkedDocuments.map(x => x.document.id)))) : [];
    return {
      depositReference: agreement?.terms.depositReference ?? (agreement ? loanDepositReference(id) : undefined),
      externalPayment: externalPayment ? { depositReference: externalPayment.depositReference, amountCents: externalPayment.amountCents, note: isAdmin(a) ? externalPayment.note : null, confirmedAt: externalPayment.confirmedAt,
        route:externalPayment.route, bankReference:externalPayment.bankReference, paidAt:externalPayment.paidAt } : null,
      humanReviewPending:!!humanReview,
      application: app,
      documents: linkedDocuments.map(({ document }) => ({ id: document.id, type: document.type, originalName: document.originalName, status: document.status, processingNote: document.processingNote, createdAt: document.createdAt, reviews: docReviews.filter(review => review.documentId === document.id).map(review => ({ status: review.status, comment: review.comment, createdAt: review.createdAt })) })),
      agreement: visible ? {...visible,lenderSignatureRequired:signing?.signature_protocol===2,lenderSignedAt:signing?.signed_at??null} : null,
      timeline,
      funding: funding.map(safeMovement),
      configuration: this.configuration(),
    };
  }
  async requestInformation(a: AuthUser, id: string, message: string) {
    return this.db.transaction(async (tx) => {
      const app = await this.app(a, id, tx, true);
      if (app.userId === a.id) throw new ForbiddenException();
      if (
        !["SUBMITTED", "REFERRED", "UNDER_REVIEW", "ACTION_REQUIRED", "OFFERS_AVAILABLE"].includes(
          app.status,
        )
      )
        throw new ConflictException("This application is no longer in review.");
      await tx
        .update(applications)
        .set({
          status: "ACTION_REQUIRED",
          reviewNotes: message,
          reviewedAt: new Date(),
        })
        .where(eq(applications.id, id));
      await this.event(tx, id, a.id, "ACTION_REQUIRED", message);
      await this.audit.log(
        a,
        "personal_loan.information_requested",
        "personal_loan_application",
        id,
        {},
        tx,
      );
      return { ok: true };
    });
  }
  async respond(a: AuthUser, id: string, message: string) {
    return this.db.transaction(async (tx) => {
      const app = await this.app(a, id, tx, true);
      if (app.userId !== a.id || app.status !== "ACTION_REQUIRED")
        throw new ConflictException(
          "No information request is awaiting your reply.",
        );
      await tx
        .update(applications)
        .set({ status: "UNDER_REVIEW" })
        .where(eq(applications.id, id));
      await this.event(tx, id, a.id, "UNDER_REVIEW", message);
      return { ok: true };
    });
  }
  async approve(a: AuthUser, id: string, input: z.infer<typeof approveInput>, conn?: DbOrTx) {
    const now = Date.now(),
      assessed = input.assessedAt ? new Date(input.assessedAt) : new Date(now),
      expires = input.expiresAt ? new Date(input.expiresAt) : new Date(now + 7 * 86400000);
    if ((input.assessedAt || input.expiresAt) && (
      assessed.getTime() > now ||
      now - assessed.getTime() > 7 * 86400000 ||
      expires.getTime() <= now ||
      expires.getTime() >
        Math.min(now + 7 * 86400000, assessed.getTime() + 7 * 86400000)
    ))
      throw new BadRequestException(
        "Use a current assessment and an expiry within seven days of that assessment.",
      );
    const perform = async (tx: DbOrTx) => {
      const app = await this.app(a, id, tx, true);
      if (app.userId === a.id)
        throw new ForbiddenException(
          "You cannot approve your own application.",
        );
      if (
        !["SUBMITTED", "REFERRED", "UNDER_REVIEW", "ACTION_REQUIRED", "OFFERS_AVAILABLE"].includes(
          app.status,
        )
      )
        throw new ConflictException("Application already has a decision.");
      const [humanReview]=await tx.select().from(lenderAgentRuns).where(and(eq(lenderAgentRuns.applicationId,id),eq(lenderAgentRuns.step,"HUMAN_REVIEW"),eq(lenderAgentRuns.result,"OPEN")));if(humanReview)throw new BadRequestException("Resolve the requested human review before offering credit.");
      const u = await this.eligibleUser(app.userId, tx);
      const [template] = await tx
        .select()
        .from(loanOffers)
        .where(eq(loanOffers.id, input.offerId));
      if (
        !template || !template.active || template.productType !== 'PERSONAL' ||
        (template.applicationId && template.applicationId !== id) ||
        (!input.applicationOnly && !!app.offerId && template.id !== app.offerId)
      )
        throw new BadRequestException(
          "Select a current personal-loan product matching this application.",
        );
      const [profile] = await tx.select({ income: kycProfiles.monthlyIncomeCents })
        .from(kycProfiles).where(eq(kycProfiles.userId, app.userId));
      const incomeBasis = input.applicationOnly ? app.amountCents : template.maxAmountPerUserCents;
      if (template.incomeMultiple > 0 && (!profile || profile.income < incomeBasis * template.incomeMultiple))
        throw new BadRequestException('Verified income does not meet the lender offer requirement.');
      const [lender] = await tx
        .select()
        .from(lenderOrgs)
        .where(eq(lenderOrgs.id, template.lenderId));
      if (
        !lender ||
        lender.accreditationStatus !== "ACCREDITED" ||
        !lender.ncrNumber ||
        lender.ownerUserId === app.userId
      )
        throw new BadRequestException(
          "An accredited lender with an NCR reference is required.",
        );
      if (!isAdmin(a) && lender.ownerUserId !== a.id)
        throw new ForbiddenException();
      if (app.lenderId && app.lenderId !== lender.id)
        throw new BadRequestException(
          "The selected product belongs to another lender.",
        );
      const guarantee = await tx.execute<{ id: string; lender_id: string; principal_cents: number; term_months: number }>(sql`
        SELECT id,lender_id,principal_cents,term_months FROM personal_guarantees
        WHERE application_id=${app.id} AND status='SIGNED'
      `);
      const signedGuarantee = guarantee.rows[0];
      if (signedGuarantee && (signedGuarantee.lender_id !== lender.id
        || signedGuarantee.principal_cents !== app.amountCents || signedGuarantee.term_months !== app.termMonths))
        throw new ConflictException('The signed guarantee belongs to a different lender or loan terms.');
      const offer = input.applicationOnly ? await createApplicationOffer(tx, template, app) : template;
      if (offer.termMonths !== app.termMonths || app.amountCents < offer.minAmountCents || app.amountCents > offer.maxAmountPerUserCents)
        throw new BadRequestException('The loan amount or term does not match the selected product.');
      if (input.applicationOnly) {
        const credit = await this.credit.context(app.userId, tx, 'PERSONAL', app);
        const match = credit.eligible.find(candidate => candidate.offerId === offer.id);
        if (!match || app.amountCents > offerCapacity(match, credit.affordableCents))
          throw new BadRequestException('The application does not meet the product criteria, affordability or available funding.');
      }
      if (!app.lenderId || app.offerId !== offer.id)
        await tx.update(applications).set({ lenderId: lender.id, offerId: offer.id, status: "REFERRED" }).where(eq(applications.id, id));
      const settings = await this.settings.get(tx);
      if (
        offer.monthlyInterestRateBps > settings.maxRateBps ||
        offer.monthlyServiceFeeCents > settings.maxMonthlyServiceFeeCents
      )
        throw new BadRequestException(
          "Product exceeds configured pricing limits.",
        );
      if ((offer.repaymentDays ?? null) !== (app.repaymentDays ?? null)) throw new BadRequestException('This offer does not support the applicant’s selected repayment date.');
      const quote = quoteLoan(app.amountCents, offer, app.repaymentDays);
      if (
        quote.monthlyInstallmentCents >
        app.monthlyIncomeCents - app.monthlyExpensesCents
      )
        throw new BadRequestException(
          "Instalment exceeds declared disposable income; the lender must reassess.",
        );
      const terms = {
        depositReference: loanDepositReference(id),
        offerId: offer.id,
        principalCents: app.amountCents,
        termMonths: offer.termMonths,
        repaymentDays: app.repaymentDays,
        monthlyInterestRateBps: offer.monthlyInterestRateBps,
        initiationFeeCents: offer.initiationFeeCents,
        monthlyServiceFeeCents: offer.monthlyServiceFeeCents,
        totalRepayableCents: quote.totalRepayableCents,
        monthlyInstallmentCents: quote.monthlyInstallmentCents,
      };
      const scheduleTerms = app.repaymentDays
        ? `Single repayment: ${formatZAR(quote.totalRepayableCents)}, due ${app.repaymentDays} day${app.repaymentDays === 1 ? '' : 's'} after funds are received.`
        : `Term: ${offer.termMonths} months\nMonthly instalment: ${formatZAR(quote.monthlyInstallmentCents)}\nInstalment dates: monthly from one month after payment confirmation. Exact dates are issued on your funding receipt.`;
      const serviceFeeLabel = app.repaymentDays ? 'Service fee' : 'Monthly service fee';
      const content = `XTRA-CASH PERSONAL LOAN — PRE-AGREEMENT QUOTATION AND CREDIT AGREEMENT\nApplication: ${app.id}\nBorrower: ${u.firstName} ${u.lastName}\nLender: ${lender.name}\nNCR reference: ${lender.ncrNumber}\nLoan payment amount: ${formatZAR(app.amountCents)}\nInterest rate: ${(offer.monthlyInterestRateBps / 100).toFixed(2)}% per month\nInitiation fee financed: ${formatZAR(offer.initiationFeeCents)}\n${serviceFeeLabel}: ${formatZAR(offer.monthlyServiceFeeCents)}\n${scheduleTerms}\nTotal repayable: ${formatZAR(quote.totalRepayableCents)}\nTotal credit cost: ${formatZAR(quote.costOfCreditCents)}\nCredit cost multiple: ${(quote.totalRepayableCents / app.amountCents).toFixed(4)}\nInstalment amounts: ${quote.schedule.map((i) => `${i.seq}: ${formatZAR(i.amountCents)}`).join("; ")}\nOffer expires: ${expires.toISOString()}\nAcceptance alone does not confirm payment has been sent. A bank withdrawal is a separate transfer of your available cash and does not create another loan.\n\nLENDER-APPROVED TERMS\n${input.agreementTerms?.trim() || "Approved lender terms are recorded in the selected personal-loan product and will be shown to the applicant before acceptance."}`;
      const guaranteeNotice = signedGuarantee ? `\n\nSigned guarantee reference: ${signedGuarantee.id}` : '';
      const fullContent = content + guaranteeNotice +
        `\n\nBANK DEPOSIT REFERENCE: ${terms.depositReference}\nThe lender pays the loan principal to the XTRA-CASH settlement account using this reference. After receipt is confirmed, the funds are credited to the applicant's XTRA-CASH wallet.`;
      const [agreement] = await tx
        .insert(agreements)
        .values({
          applicationId: id,
          userId: app.userId,
          lenderId: lender.id,
          content: fullContent,
          digest: digest(fullContent),
          terms,
          assessmentReference: input.assessmentReference?.trim() || `assessment-${id.slice(0, 8)}`,
          mandateReference: input.mandateReference?.trim() || `mandate-pending-${id.slice(0, 8)}`,
          legalReference: input.legalReference?.trim() || `product-terms-${offer.id.slice(0, 8)}`,
          assessedAt: assessed,
          approvedBy: a.id,
          expiresAt: expires,
        })
        .returning();
      await tx
        .update(applications)
        .set({
          status: "OFFERED",
          offerId: offer.id,
          lenderId: lender.id,
          reviewNotes:
            "Your lender has prepared an offer. Read the agreement before accepting.",
          reviewedAt: new Date(),
        })
        .where(eq(applications.id, id));
      await this.event(
        tx,
        id,
        a.id,
        "OFFERED",
        "Your personalised quotation and agreement are ready to read.",
      );
      await this.audit.log(
        a,
        "personal_loan.offer_approved",
        "personal_agreement",
        agreement.id,
        { digest: agreement.digest },
        tx,
      );
      return { id: agreement.id, digest: agreement.digest };
    };
    return conn ? perform(conn) : this.db.transaction(perform);
  }
  async requestLoanSignature(a:AuthUser,id:string) {
    const now=Math.floor(Date.now()/1000);
    if(a.supportSessionId||!a.roles.includes('SUPER_ADMIN')||!a.sessionId||!a.authenticatedAt||now-a.authenticatedAt>300||a.authenticatedAt>now+10)
      throw new ForbiddenException('Sign in again as super admin to request a signature.');
    if(!process.env.RESEND_API_KEY||!process.env.NOTIFICATION_FROM_EMAIL)throw new ServiceUnavailableException('Email delivery is not configured.');
    const request=await this.db.transaction(async tx=>{
      const [ag]=await tx.select().from(agreements).where(eq(agreements.applicationId,id)).for('update');
      if(!ag||ag.status!=='OFFERED'||ag.expiresAt.getTime()<=Date.now())throw new ConflictException('This offer is no longer open.');
      const protocol=(await tx.execute<{signature_protocol:number; signed:boolean}>(sql`SELECT g.signature_protocol,
        EXISTS(SELECT 1 FROM personal_lender_signatures s WHERE s.agreement_id=g.id AND s.digest=g.digest) AS signed
        FROM personal_agreements g WHERE g.id=${ag.id}`)).rows[0];
      const lenderPending=protocol?.signature_protocol===2&&!protocol.signed;
      const [org]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id,ag.lenderId));
      const userId=lenderPending?org?.ownerUserId:ag.userId;
      if(!userId)throw new ConflictException('The signatory is unavailable.');
      const [user]=await tx.select().from(users).where(eq(users.id,userId));
      if(!user?.email||user.status!=='ACTIVE')throw new ConflictException('The signatory needs an active email account.');
      const recent=await tx.execute(sql`SELECT id FROM agreement_register_actions WHERE personal_agreement_id=${ag.id}
        AND signatory_id=${userId} AND status IN ('QUEUED','SENT') AND created_at>now()-interval '15 minutes'`);
      if(recent.rows.length)throw new ConflictException('A request was sent recently. Wait 15 minutes before resending.');
      const event=(await tx.execute<{id:string}>(sql`INSERT INTO agreement_register_actions(personal_agreement_id,actor_id,action,signatory_id,status)
        VALUES(${ag.id},${a.id},'REQUEST_SIGNATURE',${userId},'QUEUED') RETURNING id`)).rows[0]!;
      const path=lenderPending?'/lender/applications/'+id:'/app/applications/'+id;
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${userId},${'loan-sign-request:'+event.id},'Loan signature requested','Review the agreement before signing.',
        ${path},'Review agreement',${lenderPending?'Lender':'Customer'}) ON CONFLICT DO NOTHING`);
      return {eventId:event.id,email:user.email,path};
    });
    let messageId:string|undefined;
    try {
      const url=new URL(request.path,process.env.CUSTOMER_APP_URL||'https://xtra-cash.com');
      if(url.protocol!=='https:')throw new Error();
      const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+process.env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':'loan-sign/'+request.eventId},
        body:JSON.stringify({from:companySender('support'),to:[request.email],reply_to:companyAddress('support'),subject:'XTRA-CASH loan agreement ready to sign',text:'Sign in to review your agreement: '+url.toString()}),signal:AbortSignal.timeout(12000)});
      if(response.ok)messageId=(await response.json() as {id?:string}).id;
    } catch { /* Record failure without exposing provider details. */ }
    await this.db.execute(sql`UPDATE agreement_register_actions SET status=${messageId?'SENT':'FAILED'},provider_message_id=${messageId||null} WHERE id=${request.eventId}`);
    await this.audit.log(a,'legal.loan_signature_requested','personal_loan_application',id,{eventId:request.eventId,emailAccepted:!!messageId});
    if(!messageId)throw new ServiceUnavailableException('The in-app request was recorded, but the email could not be sent.');
    return {sent:true};
  }

  async agreementPdf(a:AuthUser,id:string) {
    if(a.supportSessionId)throw new ForbiddenException();
    await this.app(a,id);
    const [ag]=await this.db.select().from(agreements).where(eq(agreements.applicationId,id));
    if(!ag)throw new NotFoundException('Agreement not found.');
    const signatures=(await this.db.execute<{label:string;image_encrypted:string}>(sql`
      SELECT 'Borrower' AS label,image_encrypted FROM agreement_signatures WHERE agreement_id=${ag.id} AND digest=${ag.digest}
      UNION ALL SELECT 'Lender',image_encrypted FROM personal_lender_signatures WHERE agreement_id=${ag.id} AND digest=${ag.digest}`)).rows;
    const lines=[...ag.content.split('\n'),'','Agreement fingerprint: '+ag.digest,'Status: '+ag.status];
    await validateContractText(lines);
    const images=signatures.map(s=>({label:s.label,png:Buffer.from(decryptIdentity(s.image_encrypted).split(',')[1],'base64')}));
    const bytes=await makeAgencyPdf(lines,undefined,images);
    await this.audit.log(a,'personal_loan.agreement_downloaded','personal_agreement',ag.id,{digest:ag.digest});
    return bytes;
  }

  async signForLender(a:AuthUser,id:string,input:{digest:string;signature:string;accepted:true;saveProfile:boolean}) {
    const now=Math.floor(Date.now()/1000);
    if(a.supportSessionId || !a.roles.includes('LENDER') || !a.sessionId || !a.authenticatedAt || now-a.authenticatedAt>300 || a.authenticatedAt>now+10)
      throw new ForbiddenException('The authorised lender must sign in again before signing.');
    const image=validateSignature(input.signature);
    try {const pdf=await PDFDocument.create();await pdf.embedPng(Buffer.from(image.split(',')[1],'base64'));}
    catch {throw new BadRequestException('The signature image could not be read.');}
    return this.db.transaction(async tx=>{
      const [org]=await tx.select().from(lenderOrgs).where(eq(lenderOrgs.ownerUserId,a.id));
      const app=await this.app(a,id,tx,true);
      const [ag]=await tx.select().from(agreements).where(eq(agreements.applicationId,id)).for('update');
      if(!org || org.accreditationStatus!=='ACCREDITED' || org.id!==ag?.lenderId)
        throw new ForbiddenException('Only the selected accredited lender can sign.');
      if(!ag || ag.digest!==input.digest || ag.status!=='OFFERED' || app.status!=='OFFERED' || ag.expiresAt.getTime()<=Date.now())
        throw new ConflictException('This offer changed or expired. Review the current agreement.');
      const protocol=(await tx.execute<{signature_protocol:number}>(sql`SELECT signature_protocol FROM personal_agreements WHERE id=${ag.id}`)).rows[0];
      if(protocol?.signature_protocol!==2)throw new ConflictException('This offer uses the earlier signing process.');
      const existing=await tx.execute(sql`SELECT agreement_id FROM personal_lender_signatures WHERE agreement_id=${ag.id}`);
      if(existing.rows.length)return {signed:true};
      const encrypted=encryptIdentity(image);
      await tx.execute(sql`INSERT INTO personal_lender_signatures(agreement_id,user_id,digest,image_encrypted,authenticated_at)
        VALUES(${ag.id},${a.id},${ag.digest},${encrypted},${new Date(a.authenticatedAt!*1000)})`);
      if(input.saveProfile)await tx.execute(sql`INSERT INTO user_signatures(user_id,image_encrypted) VALUES(${a.id},${encrypted})
        ON CONFLICT(user_id) DO UPDATE SET image_encrypted=excluded.image_encrypted,updated_at=now()`);
      await this.audit.log(a,'personal_loan.lender_signed','personal_agreement',ag.id,{digest:ag.digest},tx);
      await this.event(tx,id,a.id,'LENDER_SIGNED','The lender signed your agreement. You may now review and sign.');
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${app.userId},${'loan-lender-signed:'+ag.id},'Loan agreement ready to sign','Your lender signed the agreement.',
        ${'/app/loans/'+id},'Review agreement','Customer') ON CONFLICT DO NOTHING`);
      return {signed:true};
    });
  }

  async accept(a: AuthUser, id: string, input: z.infer<typeof acceptInput>) {
    if (!this.configuration().agreementsEnabled)
      throw new ServiceUnavailableException(
        "Agreement acceptance awaits legal and lender activation. You can read the prepared document.",
      );
    await this.password(a, input.password);
    return this.db.transaction(async (tx) => {
      const app = await this.app(a, id, tx, true);
      const [humanReview]=await tx.select().from(lenderAgentRuns).where(and(eq(lenderAgentRuns.applicationId,id),eq(lenderAgentRuns.step,"HUMAN_REVIEW"),eq(lenderAgentRuns.result,"OPEN")));if(humanReview)throw new BadRequestException("Your requested human review is still pending.");
      if (app.userId !== a.id) throw new ForbiddenException();
      const [ag] = await tx
        .select()
        .from(agreements)
        .where(eq(agreements.applicationId, id))
        .for("update");
      if (!ag || ag.digest !== input.digest)
        throw new ConflictException(
          "The agreement does not match. Reload and read it again.",
        );
      if (app.status === "ACCEPTED" && ag.acceptedBy === a.id)
        return { ok: true };
      if (
        app.status !== "OFFERED" ||
        ag.status !== "OFFERED" ||
        ag.expiresAt.getTime() <= Date.now()
      )
        throw new ConflictException("Offer expired or no longer available.");
      const lenderSignature=(await tx.execute<{signature_protocol:number;signed:boolean}>(sql`SELECT a.signature_protocol,
        EXISTS(SELECT 1 FROM personal_lender_signatures s WHERE s.agreement_id=a.id AND s.digest=a.digest) AS signed
        FROM personal_agreements a WHERE a.id=${ag.id}`)).rows[0];
      if(lenderSignature?.signature_protocol===2&&!lenderSignature.signed)
        throw new ConflictException('The lender must sign this agreement before you can accept it.');
      await this.eligibleUser(a.id, tx);
      await saveAgreementSignature(tx,ag.id,a.id,ag.digest,input.signature,input.saveProfile);
      await tx
        .update(agreements)
        .set({ status: "ACCEPTED", acceptedBy: a.id, acceptedAt: new Date() })
        .where(eq(agreements.id, ag.id))
        .catch((error: { code?: string; cause?: { code?: string; message?: string }; message?: string }) => {
          const cause = error.cause ?? error;
          if (cause.code === 'PXC01') throw new ConflictException(cause.message);
          throw error;
        });
      await tx
        .update(applications)
        .set({ status: "ACCEPTED" })
        .where(eq(applications.id, id));
      await this.event(
        tx,
        id,
        a.id,
        "ACCEPTED",
        "You accepted the agreement. Funding is subject to final checks and available lender funds.",
      );
      await this.audit.log(
        a,
        "personal_loan.agreement_accepted",
        "personal_agreement",
        ag.id,
        { digest: ag.digest },
        tx,
      );
      return { ok: true };
    });
  }
  async cancel(a: AuthUser, id: string) {
    return this.db.transaction(async (tx) => {
      const app = await this.app(a, id, tx, true);
      if (app.userId !== a.id) throw new ForbiddenException();
      if (app.status === "CANCELLED") return { ok: true };
      if (
        ![
          "SUBMITTED",
          "REFERRED",
          "UNDER_REVIEW",
          "ACTION_REQUIRED", "OFFERS_AVAILABLE",
          "OFFERED",
          "ACCEPTED",
        ].includes(app.status)
      )
        throw new ConflictException(
          "Funding has started; contact support for cancellation.",
        );
      await tx
        .update(applications)
        .set({ status: "CANCELLED" })
        .where(eq(applications.id, id));
      await tx
        .update(agreements)
        .set({ status: "CANCELLED" })
        .where(eq(agreements.applicationId, id));
      await this.event(
        tx,
        id,
        a.id,
        "CANCELLED",
        "You cancelled this application before funding.",
      );
      await this.audit.log(
        a,
        "personal_loan.cancelled",
        "personal_loan_application",
        id,
        {},
        tx,
      );
      return { ok: true };
    });
  }
  async confirmExternalPayment(a: AuthUser, id: string, input: ExternalPaymentInput) {
    if (!isAdmin(a) && (!a.roles.includes("LENDER") || !("route" in input) || input.route !== "DIRECT_BANK")) throw new ForbiddenException();
    const result = await this.db.transaction(async tx => {
      const app = await this.app(a, id, tx, true);
      if (!isAdmin(a) && (a.supportSessionId || !app.lenderId)) throw new ForbiddenException();
      if (app.userId === a.id) throw new ForbiddenException('You cannot confirm payment to yourself.');
      const [prior] = await tx.select().from(externalLoanPayments).where(eq(externalLoanPayments.applicationId, id));
      if (prior) {
        if ('route' in input && (prior.route !== input.route || prior.bankReference !== input.bankReference ||
            prior.amountCents !== input.amountCents || !prior.paidAt || calendar.format(prior.paidAt)!==input.paidOn))
          throw new ConflictException('A different disbursement is already recorded for this application.');
        return {ok: true, depositReference: prior.depositReference};
      }
      const [ag] = await tx.select().from(agreements).where(eq(agreements.applicationId, id)).for('update');
      if (!ag || app.status !== 'ACCEPTED' || ag.status !== 'ACCEPTED' || !ag.acceptedAt || ag.loanId)
        throw new ConflictException('An accepted agreement is required before confirming payment.');
      const [pending] = await tx.select().from(movements).where(and(eq(movements.agreementId, ag.id), inArray(movements.status, ['QUEUED','PROCESSING','PENDING','SUCCEEDED'])));
      if (pending) throw new ConflictException('A platform funding transfer already exists. Reconcile it before recording an external payment.');
      const [review] = await tx.select().from(lenderAgentRuns).where(and(eq(lenderAgentRuns.applicationId,id),eq(lenderAgentRuns.step,'HUMAN_REVIEW'),eq(lenderAgentRuns.result,'OPEN')));
      if (review) throw new ConflictException('Resolve the requested human review first.');
      if ('route' in input) {
        const evidence = await tx.execute(sql`SELECT 1 FROM disbursement_proofs WHERE application_id=${id} LIMIT 1`);
        if (!evidence.rows.length) throw new BadRequestException('Upload proof of payment before recording this disbursement.');
      }
      const t = ag.terms, q = quoteLoan(t.principalCents,t,t.repaymentDays);
      const details = 'route' in input ? input : null;
      const route = details?.route ?? 'WALLET_DEPOSIT';
      const paidAt = details ? new Date(details.paidOn + 'T00:00:00+02:00') : new Date();
      if (details && (details.amountCents!==t.principalCents || details.paidOn>calendar.format(new Date()) ||
          details.paidOn<calendar.format(ag.acceptedAt))) throw new BadRequestException('Match the signed principal and use a payment date between acceptance and today.');
      if (details) {
        await lockBankReference(tx,details.bankReference);
        const walletDeposit=await tx.execute(sql`SELECT 1 FROM wallet_deposits WHERE upper(bank_reference)=${details.bankReference} LIMIT 1`);
        if (walletDeposit.rows.length) throw new ConflictException('This reference has already been used to credit a wallet.');
        const [used] = await tx.select({id:externalLoanPayments.id}).from(externalLoanPayments).where(eq(externalLoanPayments.bankReference,details.bankReference));
        if (used) throw new ConflictException('This bank payment reference is already recorded.');
      }
      const [loan] = await tx.insert(loans).values({userId:app.userId, offerId:t.offerId, lenderId:ag.lenderId, principalCents:t.principalCents, termMonths:t.termMonths, monthlyInterestRateBps:t.monthlyInterestRateBps, initiationFeeCents:t.initiationFeeCents, monthlyServiceFeeCents:t.monthlyServiceFeeCents, repaymentDays:t.repaymentDays ?? null, totalRepayableCents:q.totalRepayableCents, outstandingCents:q.totalRepayableCents}).returning();
      await tx.insert(installments).values(q.schedule.map(i=>({loanId:loan.id,seq:i.seq,dueDate:t.repaymentDays ? addDays(paidAt,t.repaymentDays) : addMonths(paidAt,i.seq),amountCents:i.amountCents})));
      const reference = t.depositReference ?? loanDepositReference(id);
      const [payment] = await tx.insert(externalLoanPayments).values({applicationId:id,agreementId:ag.id,depositReference:reference,amountCents:t.principalCents,note:input.note,confirmedBy:a.id,route,bankReference:details?.bankReference,paidAt}).returning();
      if (route==='WALLET_DEPOSIT') {
        await tx.update(users).set({ walletBalanceCents: sql`${users.walletBalanceCents}+${t.principalCents}` }).where(eq(users.id, app.userId));
      await this.ledger.post(tx, { type: 'personal_wallet_funded_external', refType: 'external_loan_payment', refId: payment.id, memo: `Deposit ${reference} received and credited to applicant wallet` }, [
        { account: Accounts.bank, amountCents: t.principalCents },
        { account: Accounts.consumerWallet(app.userId), amountCents: -t.principalCents },
      ]);
      } else if(route==='PLATFORM_BANK') {
        const funded=await tx.update(lenderOrgs).set({availableCents:sql`${lenderOrgs.availableCents}-${t.principalCents}`})
          .where(and(eq(lenderOrgs.id,ag.lenderId),sql`${lenderOrgs.availableCents}>=${t.principalCents}`)).returning({id:lenderOrgs.id});
        if (!funded.length) throw new ConflictException('Reconcile the lender’s prefunded balance before recording this platform payout.');
        await this.ledger.post(tx,{type:'personal_manual_bank_payout',refType:'external_loan_payment',refId:payment.id},[
          {account:Accounts.lenderFunds(ag.lenderId),amountCents:t.principalCents},
          {account:Accounts.bank,amountCents:-t.principalCents},
        ]);
      }
      const summary = route==='WALLET_DEPOSIT' ? 'Lender deposit received and credited to your XTRA-CASH wallet.' : 'Your loan payment to your bank account was recorded.';
      await tx.update(agreements).set({status:'FUNDED',loanId:loan.id}).where(eq(agreements.id,ag.id));
      await tx.update(applications).set({status:'DISBURSED',reviewNotes:summary}).where(eq(applications.id,id));
      await this.event(tx,id,a.id,'DISBURSED',`${summary} Your loan repayment schedule is ready.`);
      await this.audit.log(a,'personal_loan.external_payment_confirmed','personal_loan_application',id,{depositReference:reference,amountCents:t.principalCents,note:input.note,loanId:loan.id,route,bankReference:details?.bankReference,paidAt,walletCredited:route==='WALLET_DEPOSIT'},tx);
      return {ok:true,depositReference:reference};
    });
    if (!('route' in input) || input.route === 'WALLET_DEPOSIT') {
      const record = await this.db.execute<{user_id:string}>(sql`SELECT user_id FROM personal_loan_applications WHERE id=${id}`);
      if (record.rows[0]) await this.loans.collectWalletArrearsOnCredit(record.rows[0].user_id);
    }
    return result;
  }
  async fund(a: AuthUser, id: string, customerCheckout = false) {
    this.connector.requireReady();
    return this.db.transaction(async (tx) => {
      const app = await this.app(a, id, tx, true);
      if (customerCheckout) {
        if (app.userId !== a.id) throw new ForbiddenException();
        if (process.env.PERSONAL_CHECKOUT_ENABLED !== 'true') throw new ForbiddenException('Personal loan checkout is awaiting activation.');
        const proof = await tx.execute(sql`SELECT c.application_id FROM personal_checkout c
          JOIN personal_agreements g ON g.application_id=c.application_id AND g.digest=c.agreement_digest AND g.mandate_reference=c.mandate_reference
          WHERE c.application_id=${id} AND c.user_id=${a.id} AND g.user_id=${a.id} AND g.accepted_by=${a.id}
          AND g.status='ACCEPTED' AND c.signed_at IS NOT NULL
          AND (c.signature_png IS NOT NULL OR EXISTS (SELECT 1 FROM agreement_signatures s
            WHERE s.agreement_id=g.id AND s.user_id=c.user_id AND s.digest=g.digest))`);
        if (!proof.rows.length) throw new ForbiddenException('Complete your agreement and repayment setup first.');
      } else if (app.userId === a.id || !isAdmin(a)) throw new ForbiddenException();
      const [ag] = await tx
        .select()
        .from(agreements)
        .where(eq(agreements.applicationId, id))
        .for("update");
      if (!ag) throw new NotFoundException();
      const [prior] = await tx
        .select()
        .from(movements)
        .where(eq(movements.agreementId, ag.id));
      if (prior) return safeMovement(prior);
      if (
        app.status !== "ACCEPTED" ||
        ag.status !== "ACCEPTED" ||
        !ag.acceptedAt ||
        ag.expiresAt.getTime() <= Date.now() ||
        Date.now() - ag.assessedAt.getTime() > 7 * 86400000
      )
        throw new ConflictException(
          "A current accepted agreement and assessment are required.",
        );
      if (ag.approvedBy === a.id)
        throw new ForbiddenException(
          "A different administrator must release the funding.",
        );
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, app.userId))
        .for("update");
      await this.eligibleUser(app.userId, tx);
      const existingLoans = await tx
        .select()
        .from(loans)
        .where(
          and(
            eq(loans.userId, app.userId),
            inArray(loans.status, ["ACTIVE", "IN_ARREARS", "DEFAULTED"]),
          ),
        );
      if (existingLoans.some((l) => l.status !== "ACTIVE"))
        throw new BadRequestException(
          "Overdue borrowing requires lender reassessment.",
        );
      const pending = await tx
        .select({ terms: agreements.terms })
        .from(movements)
        .innerJoin(agreements, eq(movements.agreementId, agreements.id))
        .where(
          and(
            eq(movements.userId, app.userId),
            eq(movements.kind, "FUNDING"),
            inArray(movements.status, ["QUEUED", "PROCESSING", "PENDING"]),
          ),
        );
      const [product] = await tx
        .select()
        .from(loanOffers)
        .where(eq(loanOffers.id, ag.terms.offerId));
      const committedPrincipal =
        existingLoans
          .filter((l) => l.offerId === ag.terms.offerId)
          .reduce((n, l) => n + l.principalCents, 0) +
        pending
          .filter((p) => p.terms.offerId === ag.terms.offerId)
          .reduce((n, p) => n + p.terms.principalCents, 0);
      if (
        !product ||
        committedPrincipal + ag.terms.principalCents >
          product.maxAmountPerUserCents
      )
        throw new BadRequestException(
          "Product capacity changed; request a fresh assessment.",
        );
      const committedInstalments =
        existingLoans.reduce(
          (n, l) => n + quoteLoan(l.principalCents, l).monthlyInstallmentCents,
          0,
        ) + pending.reduce((n, p) => n + p.terms.monthlyInstallmentCents, 0);
      if (
        committedInstalments + ag.terms.monthlyInstallmentCents >
        app.monthlyIncomeCents - app.monthlyExpensesCents
      )
        throw new BadRequestException(
          "Borrowing commitments changed; request a fresh affordability assessment.",
        );
      const [l] = await tx
        .update(lenderOrgs)
        .set({
          availableCents: sql`${lenderOrgs.availableCents}-${ag.terms.principalCents}`,
        })
        .where(
          and(
            eq(lenderOrgs.id, ag.lenderId),
            eq(lenderOrgs.accreditationStatus, "ACCREDITED"),
            gte(lenderOrgs.availableCents, ag.terms.principalCents),
          ),
        )
        .returning();
      if (!l) throw new BadRequestException("Lender cash is unavailable.");
      const [m] = await tx
        .insert(movements)
        .values({
          userId: app.userId,
          kind: "FUNDING",
          agreementId: ag.id,
          amountCents: ag.terms.principalCents,
          clientKey: `FUND-${ag.id}`,
          requestHash: digest(ag.digest),
        })
        .returning();
      await this.ledger.post(
        tx,
        {
          type: "personal_funding_reserved",
          refType: "money_movement",
          refId: m.id,
        },
        [
          { account: Accounts.lenderFunds(l.id), amountCents: m.amountCents },
          { account: reserve(m.id), amountCents: -m.amountCents },
        ],
      );
      await tx
        .update(applications)
        .set({ status: "FUNDING_PENDING" })
        .where(eq(applications.id, id));
      await this.event(
        tx,
        id,
        a.id,
        "FUNDING_PENDING",
        "Lender funds have been reserved. Your wallet will update after banking confirmation.",
      );
      await this.audit.log(
        a,
        "personal_loan.funding_queued",
        "money_movement",
        m.id,
        {},
        tx,
      );
      return safeMovement(m);
    });
  }
  async wallet(a: AuthUser) {
    const [u] = await this.db
      .select({ availableCents: users.walletBalanceCents })
      .from(users)
      .where(eq(users.id, a.id));
    const beneficiaryRows = await this.db.select().from(beneficiaries).where(eq(beneficiaries.userId, a.id));
    const bs = beneficiaryRows.map(b => {
      let channel = 'EFT';
      try { channel = JSON.parse(decryptIdentity(b.encryptedDetails)).channel ?? 'EFT'; } catch { /* Legacy data defaults to EFT. */ }
      return { id: b.id, bankCode: b.bankCode, last4: b.last4, status: b.status, verifiedAt: b.verifiedAt, channel };
    });
    const bankLinkRequests = await this.db.execute<{ id: string; bank_code: string; status: string; created_at: Date }>(sql`
      SELECT id,bank_code,status,created_at FROM wallet_bank_link_requests
      WHERE user_id=${a.id} AND status='PENDING' ORDER BY created_at DESC LIMIT 10`);
    const ms = await this.db
      .select()
      .from(movements)
      .where(eq(movements.userId, a.id))
      .orderBy(desc(movements.createdAt))
      .limit(100);
    const [held] = await this.db
      .select({ total: sql<string>`coalesce(sum(${movements.amountCents}),0)` })
      .from(movements)
      .where(
        and(
          eq(movements.userId, a.id),
          eq(movements.kind, "WITHDRAWAL"),
          inArray(movements.status, ["QUEUED", "PROCESSING", "PENDING", "MANUAL_REVIEW"]),
        ),
      );
    return {
      ...u,
      heldCents: Number(held.total),
      beneficiaries: bs,
      bankLinkRequests: bankLinkRequests.rows,
      movements: ms.map(safeMovement),
      configuration: this.configuration(),
    };
  }
  async requestBankLink(a: AuthUser, body: unknown) {
    const input = z.object({ bankCode: z.string().trim().min(2).max(40) }).strict().parse(body);
    const bank = southAfricanBanks.find(item => item.code === input.bankCode);
    if (!bank) throw new NotFoundException('Choose a bank from the South African bank list.');
    return this.db.transaction(async tx => {
      await tx.execute(sql`SELECT id FROM users WHERE id=${a.id} FOR UPDATE`);
      const existing = await tx.execute<{ id: string; bank_code: string; status: string; created_at: Date }>(sql`
        SELECT id,bank_code,status,created_at FROM wallet_bank_link_requests
        WHERE user_id=${a.id} AND bank_code=${bank.code} AND status='PENDING' FOR UPDATE`);
      if (existing.rows[0]) return existing.rows[0];
      const id = randomUUID();
      const created = await tx.execute<{ id: string; bank_code: string; status: string; created_at: Date }>(sql`
        INSERT INTO wallet_bank_link_requests(id,user_id,bank_code,status)
        VALUES(${id},${a.id},${bank.code},'PENDING')
        RETURNING id,bank_code,status,created_at`);
      await this.audit.log(a, 'wallet.bank_link_requested', 'wallet_bank_link_request', id, { bankCode: bank.code }, tx);
      await tx.execute(sql`
        INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${a.id},${'bank-link-request:' + id},'Finish linking your bank',
          ${`Your request to link ${bank.name} is saved. Continue from your wallet when secure bank connection is available.`},
          '/app/wallet?linkBankRequest='||${id},'Continue linking','Customer')
        ON CONFLICT DO NOTHING`);
      return created.rows[0];
    });
  }
  async addBank(a: AuthUser, input: z.infer<typeof beneficiaryInput>) {
    await this.password(a, input.password);
    const u = await this.eligibleUser(a.id, this.db);
    const channel = input.channel ?? 'EFT';
    const target = input.accountNumber ?? input.mobile ?? '';
    const [b] = await this.db
      .insert(beneficiaries)
      .values({
        userId: a.id,
        bankCode: input.bankCode ?? channel,
        last4: target.slice(-4),
        encryptedDetails: encryptIdentity(
          JSON.stringify({
            channel,
            accountNumber: input.accountNumber,
            mobile: input.mobile,
            accountType: input.accountType,
          }),
        ),
      })
      .returning();
    await this.audit.log(
      a,
      channel === 'EFT' && this.connector.readiness().enabled ? "wallet.bank_added" : "wallet.manual_destination_added",
      "wallet_beneficiary",
      b.id,
      { channel, last4: b.last4 },
      this.db,
    );
    if (channel === 'EFT' && this.connector.readiness().enabled) return this.verifyBank(a, b.id, u);
    return { id: b.id, status: b.status, last4: b.last4, channel, manualReview: true };
  }
  async verifyBank(a: AuthUser, id: string, user?: typeof users.$inferSelect) {
    this.connector.requireReady();
    const [b] = await this.db
      .select()
      .from(beneficiaries)
      .where(and(eq(beneficiaries.id, id), eq(beneficiaries.userId, a.id)));
    if (!b) throw new NotFoundException();
    const details = JSON.parse(decryptIdentity(b.encryptedDetails)) as { channel?: string };
    if ((details.channel ?? 'EFT') !== 'EFT') throw new ServiceUnavailableException('This payout channel is processed manually by XTRA-CASH.');
    if (b.status === "VERIFIED")
      return { id: b.id, status: b.status, last4: b.last4 };
    const u = user ?? (await this.eligibleUser(a.id, this.db));
    const [v] = await this.db
      .select()
      .from(personalVerifications)
      .where(eq(personalVerifications.userId, a.id));
    const result = z
      .object({
        status: z.enum(["VERIFIED", "REJECTED", "PENDING"]),
        reference: z.string().min(1).max(150),
        ownershipMatch: z.boolean(),
      })
      .parse(
        await this.connector.call("/v1/beneficiaries/verify", {
          id: b.id,
          userId: a.id,
          firstName: u.firstName,
          lastName: u.lastName,
          identityType: v.identityType,
          identityNumber: v.identityNumber,
          bankCode: b.bankCode,
          ...JSON.parse(decryptIdentity(b.encryptedDetails)),
        }),
      );
    const status =
      result.status === "VERIFIED" && !result.ownershipMatch
        ? "REJECTED"
        : result.status;
    await this.db
      .update(beneficiaries)
      .set({
        status,
        providerReference: result.reference,
        verifiedAt: status === "VERIFIED" ? new Date() : null,
      })
      .where(eq(beneficiaries.id, id));
    return { id, status, last4: b.last4 };
  }
  async withdraw(a: AuthUser, input: z.infer<typeof withdrawInput>) {
    await this.password(a, input.password);
    const requestHash = digest({
      beneficiaryId: input.beneficiaryId,
      amountCents: input.amountCents,
    });
    return this.db.transaction(async (tx) => {
      const [u] = await tx
        .select()
        .from(users)
        .where(eq(users.id, a.id))
        .for("update");
      await this.eligibleUser(a.id, tx);
      const [old] = await tx
        .select()
        .from(movements)
        .where(
          and(
            eq(movements.userId, a.id),
            eq(movements.clientKey, input.clientKey),
          ),
        );
      if (old) {
        if (old.requestHash !== requestHash)
          throw new ConflictException(
            "Transfer key was reused with different details.",
          );
        return safeMovement(old);
      }
      const [b] = await tx
        .select()
        .from(beneficiaries)
        .where(
          and(
            eq(beneficiaries.id, input.beneficiaryId),
            eq(beneficiaries.userId, a.id),
          ),
        );
      if (
        !b ||
        !['PENDING', 'VERIFIED'].includes(b.status)
      )
        throw new BadRequestException(
          "This payout destination is not available. Add a new destination or contact support.",
        );
      let details: { channel?: string };
      try { details = JSON.parse(decryptIdentity(b.encryptedDetails)); }
      catch { throw new ServiceUnavailableException('Saved payout details are unavailable. Please add the destination again.'); }
      const channel = details.channel ?? 'EFT';
      const automatedEft = this.connector.readiness().enabled && channel === 'EFT';
      if (automatedEft && (b.status !== 'VERIFIED' || !b.providerReference || !b.verifiedAt || Date.now() - b.verifiedAt.getTime() > 30 * 86400000)) {
        throw new BadRequestException('Verify your own bank account before requesting an automated transfer.');
      }
      if (u.walletBalanceCents < input.amountCents)
        throw new BadRequestException("Insufficient available wallet cash.");
      const [today] = await tx
        .select({
          total: sql<string>`coalesce(sum(${movements.amountCents}),0)`,
        })
        .from(movements)
        .where(
          and(
            eq(movements.userId, a.id),
            eq(movements.kind, "WITHDRAWAL"),
            inArray(movements.status, [
              "QUEUED",
              "PROCESSING",
              "PENDING",
              "SUCCEEDED",
            ]),
            gte(movements.createdAt, new Date(Date.now() - 86400000)),
          ),
        );
      const limit = Number(process.env.MONEY_DAILY_LIMIT_CENTS ?? 1000000);
      if (
        !Number.isSafeInteger(limit) ||
        limit < 100 ||
        Number(today.total) + input.amountCents > limit
      )
        throw new BadRequestException(
          "Transfer exceeds the rolling 24-hour withdrawal limit.",
        );
      const [m] = await tx
        .insert(movements)
        .values({
          userId: a.id,
          kind: "WITHDRAWAL",
          beneficiaryId: b.id,
          amountCents: input.amountCents,
          clientKey: input.clientKey,
          requestHash,
          status: automatedEft ? 'QUEUED' : 'MANUAL_REVIEW',
          failureCode: automatedEft ? null : 'MANUAL_REVIEW',
        })
        .returning();
      await tx
        .update(users)
        .set({
          walletBalanceCents: sql`${users.walletBalanceCents}-${m.amountCents}`,
        })
        .where(eq(users.id, a.id));
      await this.ledger.post(
        tx,
        {
          type: "wallet_withdrawal_hold",
          refType: "money_movement",
          refId: m.id,
        },
        [
          {
            account: Accounts.consumerWallet(a.id),
            amountCents: m.amountCents,
          },
          { account: hold(m.id), amountCents: -m.amountCents },
        ],
      );
      await this.audit.log(
        a,
        "wallet.withdrawal_requested",
        "money_movement",
        m.id,
        { amountCents: m.amountCents, channel, processing: automatedEft ? 'AUTOMATED' : 'MANUAL' },
        tx,
      );
      if (!automatedEft) await tx.execute(sql`
        INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${a.id},${'manual-withdrawal:' + m.id},'Withdrawal request received',
          'Your payout request is reserved for secure manual processing. We will notify you when it is completed.',
          '/app/wallet?transfer='||${m.id},'View request','Customer') ON CONFLICT DO NOTHING`);
      return safeMovement(m);
    });
  }
  /** A durable DB outbox. Every repeat uses the SAME movement ID at the bridge.
   * Unknown/timeout outcomes retain holds; only verified terminal events release money. */
  async process() {
    this.connector.requireReady();
    const batch = await this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(movements)
        .where(
          and(
            inArray(movements.status, ["QUEUED", "PROCESSING", "PENDING"]),
            lte(movements.nextAttemptAt, new Date()),
            or(
              sql`${movements.leaseUntil} is null`,
              lte(movements.leaseUntil, new Date()),
            ),
          ),
        )
        .limit(10)
        .for("update", { skipLocked: true });
      for (const m of rows)
        await tx
          .update(movements)
          .set({
            leaseUntil: new Date(Date.now() + 120000),
            nextAttemptAt: new Date(Date.now() + 300000),
            attempts: m.attempts + 1,
            status: m.status === "QUEUED" ? "PROCESSING" : m.status,
          })
          .where(eq(movements.id, m.id));
      return rows;
    });
    const results = [];
    for (const m of batch) {
      try {
        const body: Record<string, unknown> = {
          id: m.id,
          kind: m.kind,
          userId: m.userId,
          amountCents: m.amountCents,
          currency: "ZAR",
          programmeReference: process.env.MONEY_PROGRAMME_REFERENCE,
        };
        if (m.kind === "WITHDRAWAL") {
          const [b] = await this.db
            .select()
            .from(beneficiaries)
            .where(eq(beneficiaries.id, m.beneficiaryId!));
          body.beneficiaryReference = b.providerReference;
        } else {
          const [ag] = await this.db
            .select()
            .from(agreements)
            .where(eq(agreements.id, m.agreementId!));
          body.lenderId = ag.lenderId;
          body.agreementId = ag.id;
          body.agreementDigest = ag.digest;
          body.mandateReference = ag.mandateReference;
        }
        const result = providerEvent.parse(
          await this.connector.call("/v1/movements/submit-or-status", body),
        );
        if (result.movementId !== m.id)
          throw new Error("Mismatched banking instruction");
        await this.settle(result);
        results.push({ id: m.id, checked: true });
      } catch {
        results.push({ id: m.id, checked: false });
      } finally {
        await this.db
          .update(movements)
          .set({ leaseUntil: null })
          .where(eq(movements.id, m.id));
      }
    }
    return { checked: results.length, results };
  }
  async settle(event: MoneyEvent) {
    const result = await this.db.transaction(async (tx) => {
      const [m] = await tx
        .select()
        .from(movements)
        .where(eq(movements.id, event.movementId))
        .for("update");
      if (!m) throw new NotFoundException();
      if (
        m.amountCents !== event.amountCents ||
        m.currency !== event.currency ||
        (m.providerReference && m.providerReference !== event.providerReference)
      )
        throw new ConflictException(
          "Provider instruction details do not match.",
        );
      const [seen] = await tx
        .select()
        .from(moneyEvents)
        .where(eq(moneyEvents.id, event.eventId));
      if (seen) {
        if (seen.movementId !== m.id || seen.payloadHash !== digest(event))
          throw new ConflictException("Provider event ID collision.");
        return { ok: true };
      }
      await tx
        .insert(moneyEvents)
        .values({
          id: event.eventId,
          movementId: m.id,
          payloadHash: digest(event),
        });
      if (
        m.status === event.status ||
        (event.status === "PENDING" &&
          ["FAILED", "RETURNED", "SUCCEEDED"].includes(m.status))
      )
        return { ok: true };
      if (
        ["FAILED", "RETURNED"].includes(m.status) ||
        (m.status === "SUCCEEDED" && event.status !== "RETURNED")
      )
        throw new ConflictException(
          "Conflicting terminal payment outcome; reconcile with the provider.",
        );
      if (
        event.status === "RETURNED" &&
        (m.kind !== "WITHDRAWAL" || m.status !== "SUCCEEDED")
      )
        throw new ConflictException("This return requires operations review.");
      const terminal = event.status !== "PENDING";
      if (terminal && m.kind === "FUNDING") {
        const [ag] = await tx
          .select()
          .from(agreements)
          .where(eq(agreements.id, m.agreementId!))
          .for("update");
        if (event.status === "SUCCEEDED") {
          if (ag.loanId)
            throw new ConflictException("Agreement already funded.");
          const t = ag.terms,
            q = quoteLoan(t.principalCents, t, t.repaymentDays),
            now = new Date();
          const [loan] = await tx
            .insert(loans)
            .values({
              userId: m.userId,
              offerId: t.offerId,
              lenderId: ag.lenderId,
              principalCents: t.principalCents,
              termMonths: t.termMonths,
              monthlyInterestRateBps: t.monthlyInterestRateBps,
              initiationFeeCents: t.initiationFeeCents,
              monthlyServiceFeeCents: t.monthlyServiceFeeCents,
              repaymentDays: t.repaymentDays ?? null,
              totalRepayableCents: q.totalRepayableCents,
              outstandingCents: q.totalRepayableCents,
            })
            .returning();
          await tx
            .insert(installments)
            .values(
              q.schedule.map((i) => ({
                loanId: loan.id,
                seq: i.seq,
                dueDate: t.repaymentDays ? addDays(now, t.repaymentDays) : addMonths(now, i.seq),
                amountCents: i.amountCents,
              })),
            );
          await tx
            .update(users)
            .set({
              walletBalanceCents: sql`${users.walletBalanceCents}+${m.amountCents}`,
            })
            .where(eq(users.id, m.userId));
          await tx
            .update(agreements)
            .set({ status: "FUNDED", loanId: loan.id })
            .where(eq(agreements.id, ag.id));
          await tx
            .update(applications)
            .set({ status: "DISBURSED" })
            .where(eq(applications.id, ag.applicationId));
          await this.ledger.post(
            tx,
            {
              type: "personal_wallet_funded",
              refType: "money_movement",
              refId: m.id,
            },
            [
              { account: reserve(m.id), amountCents: m.amountCents },
              {
                account: Accounts.consumerWallet(m.userId),
                amountCents: -m.amountCents,
              },
            ],
          );
          await this.event(
            tx,
            ag.applicationId,
            null,
            "DISBURSED",
            "Funds are available in your wallet. Your loan schedule is ready.",
          );
        } else {
          await tx
            .update(lenderOrgs)
            .set({
              availableCents: sql`${lenderOrgs.availableCents}+${m.amountCents}`,
            })
            .where(eq(lenderOrgs.id, ag.lenderId));
          await this.ledger.post(
            tx,
            {
              type: "personal_funding_failed",
              refType: "money_movement",
              refId: m.id,
            },
            [
              { account: reserve(m.id), amountCents: m.amountCents },
              {
                account: Accounts.lenderFunds(ag.lenderId),
                amountCents: -m.amountCents,
              },
            ],
          );
          await tx
            .update(applications)
            .set({ status: "FUNDING_FAILED" })
            .where(eq(applications.id, ag.applicationId));
          await this.event(
            tx,
            ag.applicationId,
            null,
            "FUNDING_FAILED",
            "Funding did not complete. No loan was created. Contact support for a fresh assessment.",
          );
        }
      } else if (terminal) {
        if (event.status === "SUCCEEDED")
          await this.ledger.post(
            tx,
            {
              type: "wallet_withdrawal_paid",
              refType: "money_movement",
              refId: m.id,
            },
            [
              { account: hold(m.id), amountCents: m.amountCents },
              { account: Accounts.bank, amountCents: -m.amountCents },
            ],
          );
        else {
          await tx
            .update(users)
            .set({
              walletBalanceCents: sql`${users.walletBalanceCents}+${m.amountCents}`,
            })
            .where(eq(users.id, m.userId));
          await this.ledger.post(
            tx,
            {
              type:
                event.status === "RETURNED"
                  ? "wallet_withdrawal_returned"
                  : "wallet_withdrawal_failed",
              refType: "money_movement",
              refId: m.id,
            },
            [
              {
                account:
                  event.status === "RETURNED" ? Accounts.bank : hold(m.id),
                amountCents: m.amountCents,
              },
              {
                account: Accounts.consumerWallet(m.userId),
                amountCents: -m.amountCents,
              },
            ],
          );
        }
      }
      await tx
        .update(movements)
        .set({
          status: event.status,
          providerReference: event.providerReference,
          failureCode: event.failureCode ?? null,
          updatedAt: new Date(),
        })
        .where(eq(movements.id, m.id));
      await this.audit.log(
        null,
        "money.provider_event",
        "money_movement",
        m.id,
        { eventId: event.eventId, status: event.status },
        tx,
      );
      return { ok: true };
    });
    if (event.status === 'SUCCEEDED') {
      const movement = await this.db.execute<{user_id:string;kind:string}>(sql`SELECT user_id,kind FROM money_movements WHERE id=${event.movementId}`);
      if (movement.rows[0]?.kind === 'FUNDING') await this.loans.collectWalletArrearsOnCredit(movement.rows[0].user_id);
    }
    return result;
  }
  async operations() {
    const rows = await this.db
      .select()
      .from(movements)
      .orderBy(desc(movements.createdAt))
      .limit(200);
    const manual = await this.db.execute<{
      id: string; user_id: string; first_name: string; last_name: string; email: string | null;
      amount_cents: number; created_at: Date; beneficiary_id: string | null; bank_code: string | null; last4: string | null;
    }>(sql`SELECT m.id,m.user_id,u.first_name,u.last_name,u.email,m.amount_cents,m.created_at,m.beneficiary_id,b.bank_code,b.last4
      FROM money_movements m JOIN users u ON u.id=m.user_id
      LEFT JOIN wallet_beneficiaries b ON b.id=m.beneficiary_id
      WHERE m.kind='WITHDRAWAL' AND m.status='MANUAL_REVIEW' ORDER BY m.created_at ASC LIMIT 200`);
    return {
      configuration: this.configuration(),
      movements: rows.map(safeMovement),
      manualWithdrawals: manual.rows.map(row => ({ id: row.id, userId: row.user_id, customerName: `${row.first_name} ${row.last_name}`.trim(), email: row.email, amountCents: Number(row.amount_cents), createdAt: row.created_at, beneficiaryId: row.beneficiary_id, bankCode: row.bank_code, last4: row.last4 })),
      unresolved: rows.filter((m) =>
        ["QUEUED", "PROCESSING", "PENDING"].includes(m.status),
      ).length,
    };
  }
  async manualWithdrawalDestination(actor: AuthUser, id: string) {
    if (!isAdmin(actor)) throw new ForbiddenException();
    const { rows: [row] } = await this.db.execute<{ user_id: string; beneficiary_id: string | null; bank_code: string; encrypted_details: string; status: string }>(sql`
      SELECT m.user_id,m.beneficiary_id,b.bank_code,b.encrypted_details,m.status FROM money_movements m
      JOIN wallet_beneficiaries b ON b.id=m.beneficiary_id WHERE m.id=${id} AND m.kind='WITHDRAWAL'`);
    if (!row || row.status !== 'MANUAL_REVIEW') throw new NotFoundException('Manual withdrawal request is no longer available.');
    const details = JSON.parse(decryptIdentity(row.encrypted_details)) as { channel?: string; accountNumber?: string; mobile?: string; accountType?: string };
    await this.audit.log(actor, 'wallet.manual_destination_revealed', 'money_movement', id, { channel: details.channel ?? 'EFT', beneficiaryId: row.beneficiary_id });
    return { channel: details.channel ?? 'EFT', bankCode: row.bank_code, accountNumber: details.accountNumber ?? null, mobile: details.mobile ?? null, accountType: details.accountType ?? null };
  }
  async decideManualWithdrawal(actor: AuthUser, id: string, raw: unknown) {
    if (!isAdmin(actor)) throw new ForbiddenException();
    const input = manualWithdrawalDecision.parse(raw);
    return this.db.transaction(async tx => {
      const { rows: [row] } = await tx.execute<{ id: string; user_id: string; amount_cents: number; status: string }>(sql`
        SELECT id,user_id,amount_cents,status FROM money_movements WHERE id=${id} AND kind='WITHDRAWAL' FOR UPDATE`);
      if (!row) throw new NotFoundException('Withdrawal request not found.');
      if (row.status !== 'MANUAL_REVIEW') throw new ConflictException('This withdrawal has already been actioned. Refresh the queue.');
      if (input.outcome === 'PAID') {
        const reference = `MANUAL-${input.bankReference!.trim()}`;
        const duplicate = await tx.select({ id: movements.id }).from(movements).where(eq(movements.providerReference, reference));
        if (duplicate.length) throw new ConflictException('That payment reference is already recorded.');
        await this.ledger.post(tx, { type: 'wallet_withdrawal_paid', refType: 'money_movement', refId: id, memo: `Manual payout ${input.bankReference}` }, [
          { account: hold(id), amountCents: Number(row.amount_cents) }, { account: Accounts.bank, amountCents: -Number(row.amount_cents) },
        ]);
        await tx.execute(sql`UPDATE money_movements SET status='SUCCEEDED',provider_reference=${reference},failure_code=NULL,updated_at=now() WHERE id=${id}`);
      } else {
        await tx.update(users).set({ walletBalanceCents: sql`${users.walletBalanceCents}+${Number(row.amount_cents)}` }).where(eq(users.id, row.user_id));
        await this.ledger.post(tx, { type: 'wallet_withdrawal_failed', refType: 'money_movement', refId: id, memo: input.note }, [
          { account: hold(id), amountCents: Number(row.amount_cents) }, { account: Accounts.consumerWallet(row.user_id), amountCents: -Number(row.amount_cents) },
        ]);
        await tx.execute(sql`UPDATE money_movements SET status='FAILED',failure_code='MANUAL_FAILED',updated_at=now() WHERE id=${id}`);
      }
      await this.audit.log(actor, input.outcome === 'PAID' ? 'wallet.manual_withdrawal_paid' : 'wallet.manual_withdrawal_failed', 'money_movement', id, { amountCents: Number(row.amount_cents), bankReference: input.outcome === 'PAID' ? input.bankReference : undefined, note: input.note }, tx);
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(${row.user_id},${'manual-withdrawal-result:' + id},${input.outcome === 'PAID' ? 'Withdrawal completed' : 'Withdrawal returned to your wallet'},
          ${input.outcome === 'PAID' ? `Your wallet withdrawal was recorded as paid. Reference: ${input.bankReference}` : `Your withdrawal was not completed. ${input.note} The funds are back in your wallet.`},
          '/app/wallet?transfer='||${id},'View wallet','Customer') ON CONFLICT DO NOTHING`);
      return { ok: true, status: input.outcome === 'PAID' ? 'SUCCEEDED' : 'FAILED' };
    });
  }
  async reconciliation() {
    const wallet = await this.db.execute<{
      user_id: string;
      available_cents: number;
      ledger_cents: string;
    }>(
      sql`select u.id as user_id,u.wallet_balance_cents as available_cents,coalesce(sum(e.amount_cents),0)::text as ledger_cents from users u left join ledger_entries e on e.account='liability:consumer_wallet:'||u.id group by u.id,u.wallet_balance_cents having u.wallet_balance_cents+coalesce(sum(e.amount_cents),0)<>0`,
    );
    const reservations = await this.db.execute<{
      movement_id: string;
      expected_cents: number;
      ledger_cents: string;
    }>(
      sql`select m.id as movement_id,case when m.status in ('QUEUED','PROCESSING','PENDING','MANUAL_REVIEW') then -m.amount_cents else 0 end as expected_cents,coalesce(sum(e.amount_cents),0)::text as ledger_cents from money_movements m left join ledger_entries e on e.account=(case when m.kind='FUNDING' then 'liability:funding_reserved:' else 'liability:withdrawal_pending:' end)||m.id group by m.id,m.status,m.amount_cents having coalesce(sum(e.amount_cents),0)<>case when m.status in ('QUEUED','PROCESSING','PENDING','MANUAL_REVIEW') then -m.amount_cents else 0 end`,
    );
    return {
      checkedAt: new Date(),
      trialBalanceCents: await this.ledger.trialBalance(),
      bankBookCents: await this.ledger.balance(Accounts.bank),
      walletMismatches: wallet.rows,
      reservationMismatches: reservations.rows,
      externalBankReconciliation: "NOT_CONNECTED",
      note: "Internal accounting checks only. Match actual bank and provider settlement reports before financial sign-off.",
    };
  }
}
