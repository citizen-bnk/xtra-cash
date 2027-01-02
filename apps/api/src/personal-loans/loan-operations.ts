import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull, max, or, sql } from "drizzle-orm";
import { createHash } from 'node:crypto';
import { z } from "zod";
import { CurrentUser, Roles, type AuthUser } from "../common/auth";
import { InjectDb } from "../common/db.module";
import { Db, DbOrTx } from "../db/client";
import { AuditService } from "../common/audit.service";
import { prerequisite } from "../common/actionable-errors";
import {
  users,
  lenderOrgs,
  loanOffers,
  personalLoanApplications as applications,
  personalVerifications,
  kycProfiles,
  vaultDocuments,
  vaultDocumentReviews,
} from "../db/schema";
import {
  loanCompetitions,
  loanNotificationReceipts,
  routingRequests,
  lenderAssessments,
  decisionSessions,
  lenderAgentPolicies,
  competitionConsents,
  applicationCandidateOffers,
} from "./lender-ai.schema";
import { applicationEvents, agreements, externalLoanPayments } from "./settlement.schema";
import { SettlementService } from "./settlement.service";
import { RoutingService, distanceKm } from "./routing";
import { CreditService } from "../consumer/credit.service";
import { offerCapacity } from "../consumer/credit-engine";
import { LenderService } from "../lender/lender.service";
import { parse } from "../payday/payday.dto";
import { approveInput, manualOfferInput } from "./settlement.dto";
import { SettingsService } from "../common/settings.service";
import { createApplicationOffer } from './application-offer';
import { decryptIdentity, encryptIdentity } from "../auth/identity-crypto";
import { ActivityNotifications } from './activity-notifications';
import { quoteLoan } from "@xtra/shared";
const openStates: (typeof applications.$inferSelect.status)[] = [
  "SUBMITTED",
  "REFERRED",
  "UNDER_REVIEW",
  "ACTION_REQUIRED", "OFFERS_AVAILABLE",
];
const office = (a: AuthUser) =>
  a.roles.some((r) => r === "ADMIN" || r === "SUPER_ADMIN");
const releaseInput = z
  .object({
    authorityReference: z.string().trim().min(5).max(500),
    confirmed: z.literal(true),
  })
  .strict();
@Injectable()
export class LoanOperationsService {
  constructor(
    @InjectDb() private db: Db,
    private audit: AuditService,
    private routing: RoutingService,
    private settlement: SettlementService,
    private credit: CreditService,
    private lender: LenderService,
    private settings: SettingsService,
    private activity: ActivityNotifications,
  ) {}
  private async org(a: AuthUser, conn: DbOrTx = this.db) {
    const [org] = await conn
      .select({ org: lenderOrgs, roles: users.roles })
      .from(lenderOrgs)
      .innerJoin(users, eq(users.id, lenderOrgs.ownerUserId))
      .where(
        and(
          eq(lenderOrgs.ownerUserId, a.id),
          eq(users.status, "ACTIVE"),
          eq(lenderOrgs.accreditationStatus, "ACCREDITED"),
        ),
      );
    if (!org || !org.roles.includes("LENDER")) throw new NotFoundException();
    return org.org;
  }
  private async visible(id: string, conn: DbOrTx = this.db) {
    const [row] = await conn
      .select({ competition: loanCompetitions, app: applications })
      .from(loanCompetitions)
      .innerJoin(
        applications,
        eq(applications.id, loanCompetitions.applicationId),
      )
      .where(
        and(
          eq(loanCompetitions.applicationId, id),
          eq(loanCompetitions.status, "OPEN"),
          isNull(applications.lenderId),
          inArray(applications.status, openStates),
        ),
      );
    if (!row)
      throw new NotFoundException("This opportunity is closed or unavailable.");
    return row;
  }
  async release(a: AuthUser, id: string, input: z.infer<typeof releaseInput>) {
    return this.db.transaction(async (tx) => {
      const [app] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, id))
        .for("update");
      if (!app) throw new NotFoundException();
      if (!openStates.includes(app.status))
        throw new ConflictException(
          "A decided application cannot enter a competition.",
        );
      const [agreement] = await tx
        .select()
        .from(agreements)
        .where(eq(agreements.applicationId, id));
      const [assessment] = await tx
        .select()
        .from(lenderAssessments)
        .where(eq(lenderAssessments.applicationId, id));
      if (agreement || assessment)
        throw new ConflictException(
          "An agreement or lender assessment already exists. Use a fresh request for a different lending process.",
        );
      const [routing] = await tx
        .select()
        .from(competitionConsents)
        .where(eq(competitionConsents.applicationId, id));
      if (!routing?.consentAt)
        throw new BadRequestException(
          "The applicant must explicitly consent to an all-lender offer competition first.",
        );
      const [v] = await tx
        .select()
        .from(personalVerifications)
        .where(eq(personalVerifications.userId, app.userId));
      if (v?.status !== "VERIFIED")
        throw new BadRequestException(
          "Complete identity/address review before releasing this request.",
        );
      const [existing] = await tx
        .select()
        .from(loanCompetitions)
        .where(eq(loanCompetitions.applicationId, id));
      if (existing?.status === "OPEN") return { ok: true };
      if (existing)
        throw new ConflictException("This competition has already closed.");
      await tx.insert(loanCompetitions).values({
        applicationId: id,
        releasedBy: a.id,
        authorityReference: input.authorityReference,
      });
      await tx
        .update(applications)
        .set({
          lenderId: null,
          offerId: null,
          status: "UNDER_REVIEW",
          reviewNotes:
            "Your request is open to accredited lenders for a suitable offer.",
        })
        .where(eq(applications.id, id));
      await tx
        .update(decisionSessions)
        .set({
          encrypted: encryptIdentity(
            JSON.stringify({
              messages: [],
              draft: {},
              provenance: {},
              requestKeys: [],
              nextAction: "PREPARE_OFFER",
              informationMessage: "",
            }),
          ),
          version: sql`${decisionSessions.version}+1`,
          status: "DRAFT",
          updatedBy: a.id,
          updatedAt: new Date(),
        })
        .where(eq(decisionSessions.applicationId, id));
      await this.audit.log(
        a,
        "personal_loan.competition_released",
        "personal_loan_application",
        id,
        {
          authorityReference: input.authorityReference,
          audience: "ALL_ACTIVE_ACCREDITED_LENDERS",
        },
        tx,
      );
      await tx.insert(applicationEvents).values({
        applicationId: id,
        actorId: a.id,
        status: "UNDER_REVIEW",
        message:
          "Administration released your consented request to accredited lenders. The first valid authorised offer will be presented for your acceptance.",
      });
      return { ok: true };
    });
  }
  async consent(a: AuthUser, id: string) {
    return this.db.transaction(async (tx) => {
      const [app] = await tx
        .select()
        .from(applications)
        .where(and(eq(applications.id, id), eq(applications.userId, a.id)))
        .for("update");
      if (!app) throw new NotFoundException();
      if (!openStates.includes(app.status))
        throw new ConflictException("This request already has a decision.");
      await tx
        .insert(competitionConsents)
        .values({ applicationId: id, userId: a.id })
        .onConflictDoNothing();
      await this.audit.log(
        a,
        "personal_loan.competition_consent",
        "personal_loan_application",
        id,
        { audience: "ALL_ACTIVE_ACCREDITED_LENDERS" },
        tx,
      );
      return { ok: true };
    });
  }
  async state(a: AuthUser, id: string) {
    const app = await this.db.query.personalLoanApplications.findFirst({
      where: eq(applications.id, id),
    });
    const [competition] = await this.db
      .select()
      .from(loanCompetitions)
      .where(eq(loanCompetitions.applicationId, id));
    const isApplicant = app?.userId === a.id;
    const canSeeAsLender = !office(a) && !isApplicant && a.roles.includes("LENDER") && competition?.status === "OPEN"
      ? !!(await this.org(a))
      : false;
    if (!app || (!office(a) && !isApplicant && !canSeeAsLender))
      throw new NotFoundException();
    const [r] = await this.db
      .select()
      .from(competitionConsents)
      .where(eq(competitionConsents.applicationId, id));
    return {
      competition: competition
        ? {
            status: competition.status,
            version: competition.version,
            winnerLenderId: competition.winnerLenderId,
          }
        : null,
      consented: !!r?.consentAt,
    };
  }
  async queue(a: AuthUser) {
    const org = await this.org(a);
    const rows = await this.db
      .select({
        competition: loanCompetitions,
        app: applications,
        province: kycProfiles.province,
      })
      .from(loanCompetitions)
      .innerJoin(
        applications,
        eq(applications.id, loanCompetitions.applicationId),
      )
      .innerJoin(kycProfiles, eq(kycProfiles.userId, applications.userId))
      .where(
        and(
          eq(loanCompetitions.status, "OPEN"),
          isNull(applications.lenderId),
          inArray(applications.status, openStates),
        ),
      )
      .orderBy(desc(loanCompetitions.createdAt))
      .limit(100);
    return rows
      .filter((r) => r.app.userId !== org.ownerUserId)
      .map((r) => ({
        id: r.app.id,
        amountCents: r.app.amountCents,
        termMonths: r.app.termMonths,
        purpose: r.app.purpose,
        province: r.province,
        version: r.competition.version,
      }));
  }
  async detail(a: AuthUser, id: string) {
    await this.org(a);
    const { app } = await this.visible(id);
    if (app.userId === a.id) throw new NotFoundException();
    await this.audit.log(
      a,
      "personal_loan.competition_viewed",
      "personal_loan_application",
      id,
      {},
    );
    const [profile] = await this.db
      .select({ province: kycProfiles.province })
      .from(kycProfiles)
      .where(eq(kycProfiles.userId, app.userId));
    return {
      application: {
        id: app.id,
        amountCents: app.amountCents,
        termMonths: app.termMonths,
        purpose: app.purpose,
        monthlyIncomeCents: app.monthlyIncomeCents,
        monthlyExpensesCents: app.monthlyExpensesCents,
        province: profile?.province,
      },
      message:
        "The applicant consented to lender review. Obtain genuine assessment and repayment evidence through the approved secure process. No credit decision is implied by these declared figures.",
    };
  }
  async makeOffer(actor: AuthUser, id: string, input: z.infer<typeof manualOfferInput>) {
    return this.db.transaction(async tx => {
      const [app] = await tx.select().from(applications).where(eq(applications.id, id)).for('update');
      if (!app || app.userId === actor.id) throw new NotFoundException();
      if (!openStates.includes(app.status)) throw new ConflictException('This application is no longer accepting offers.');
      const lender = input.lenderId && office(actor)
        ? (await tx.select({ lender: lenderOrgs }).from(lenderOrgs).innerJoin(users, eq(users.id, lenderOrgs.ownerUserId))
            .where(and(eq(lenderOrgs.id, input.lenderId), eq(lenderOrgs.accreditationStatus, 'ACCREDITED'), eq(users.status, 'ACTIVE'))))[0]?.lender
        : await this.org(actor, tx);
      if (!lender?.ncrNumber || lender.ownerUserId === app.userId)
        throw new BadRequestException('An accredited lender with an NCR reference is required.');
      if (app.lenderId && app.lenderId !== lender.id) throw new NotFoundException();
      if (!app.lenderId) await this.visible(id, tx);
      if (input.amountCents !== app.amountCents || input.termMonths !== app.termMonths)
        throw new ConflictException('The applicant updated the request. Close this offer and refresh the application.');
      const settings = await this.settings.get(tx);
      if (input.monthlyInterestRateBps > settings.maxRateBps)
        throw new BadRequestException(`Monthly interest cannot exceed ${(settings.maxRateBps / 100).toFixed(2)}%.`);
      if (input.monthlyServiceFeeCents > settings.maxMonthlyServiceFeeCents)
        throw new BadRequestException(`Monthly service fee cannot exceed R${(settings.maxMonthlyServiceFeeCents / 100).toFixed(2)}.`);
      const commitment = await this.lender.feeCommitment(lender.id, tx);
      if (commitment.required && !commitment.paidAt)
        throw new BadRequestException('Complete your lender platform fee commitment before sending offers.');

      const [product] = await tx.insert(loanOffers).values({
        applicationId: id,
        lenderId: lender.id,
        name: 'Personal loan',
        fundingMode: 'LENDER_DEPOSIT',
        productType: 'PERSONAL',
        termMonths: app.termMonths,
        repaymentDays: app.repaymentDays,
        minAmountCents: app.amountCents,
        maxAmountPerUserCents: app.amountCents,
        monthlyInterestRateBps: input.monthlyInterestRateBps,
        initiationFeeCents: input.initiationFeeCents,
        monthlyServiceFeeCents: input.monthlyServiceFeeCents,
      }).returning();
      const [savedPolicy] = await tx.select({ terms: lenderAgentPolicies.policy }).from(lenderAgentPolicies)
        .where(eq(lenderAgentPolicies.lenderId, lender.id));
      const { legalReference, agreementTerms } = savedPolicy?.terms ?? {};
      return this.recordOffer(tx, actor, app, product, {
        ...(legalReference && agreementTerms ? { legalReference, agreementTerms } : {}),
        offerId: product.id,
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        responsibleLendingConfirmed: true,
      });
    }).catch((error: unknown) => {
      // The activation trigger remains the source of truth, including concurrent
      // capacity changes. Only translate its known public-safe business rejection.
      const failure = error as { code?: unknown; message?: unknown; cause?: { code?: unknown; message?: unknown } } | null;
      const databaseError = failure?.cause ?? failure;
      if (databaseError?.code === 'PXC01' && databaseError.message === 'Activate a funded Welcome BNPL offer first.') {
        prerequisite(
          'This lender is configured to require an active, funded Welcome BNPL offer before sending personal-loan offers. Review the approved lender arrangement with XTRA-CASH before proceeding.',
          'WELCOME_BNPL_REQUIRED',
          office(actor) ? '/lenders' : '/lender/contact',
          office(actor) ? 'Review lender configuration' : 'Contact XTRA-CASH',
        );
      }
      throw error;
    });
  }

  async offer(a: AuthUser, id: string, input: z.infer<typeof approveInput>, existingTx?: DbOrTx) {
    const perform = async (tx: DbOrTx) => {
      const [app] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, id))
        .for("update");
      if (!app) throw new NotFoundException();
      const org = await this.org(a, tx);
      if (!app.lenderId) await this.visible(id, tx);
      else if (app.lenderId !== org.id) throw new NotFoundException();
      if (app.userId === a.id) throw new NotFoundException();
      const [template] = await tx
        .select()
        .from(loanOffers)
        .where(
          and(
            eq(loanOffers.id, input.offerId),
            eq(loanOffers.lenderId, org.id),
            eq(loanOffers.active, true),
            eq(loanOffers.productType, "PERSONAL"),
          ),
        );
      if (!template || (template.applicationId && template.applicationId !== id))
        throw new BadRequestException(
          "Choose your own active personal-loan product.",
        );
      const product = input.applicationOnly ? await createApplicationOffer(tx, template, app) : template;
      const ctx = await this.credit.context(app.userId, tx, "PERSONAL", app),
        match = ctx.eligible.find((x) => x.offerId === product.id);
      if (
        !match ||
        match.termMonths !== app.termMonths ||
        app.amountCents < match.minAmountCents ||
        app.amountCents > offerCapacity(match, ctx.affordableCents)
      )
        throw new BadRequestException(
          "The product, current capacity or application criteria do not match.",
        );
      const policy = await this.routing.policy(tx);
      if (policy.geography === "VICINITY") {
        const [routing] = await tx
          .select()
          .from(routingRequests)
          .where(eq(routingRequests.applicationId, id));
        if (!routing?.encryptedLocation || !product.locationTarget)
          throw new BadRequestException(
            "Location evidence and product service area are required.",
          );
        const distance = distanceKm(
          JSON.parse(decryptIdentity(routing.encryptedLocation)),
          product.locationTarget,
        );
        if (
          distance > policy.radiusKm ||
          distance * 1000 > product.locationTarget.radiusMeters
        )
          throw new BadRequestException(
            "Outside the configured lender vicinity.",
          );
      }
      return this.recordOffer(tx, a, app, product, { ...input, applicationOnly: undefined, offerId: product.id });
    };
    return existingTx ? perform(existingTx) : this.db.transaction(perform);
  }

  private async recordOffer(
    tx: DbOrTx,
    actor: AuthUser,
    app: typeof applications.$inferSelect,
    product: typeof loanOffers.$inferSelect,
    decisionPayload: z.infer<typeof approveInput>,
  ) {
    if (!openStates.includes(app.status)) throw new ConflictException("This application is no longer accepting offers.");
    if ((product.repaymentDays ?? null) !== (app.repaymentDays ?? null)) throw new BadRequestException('This offer does not support the applicant’s selected repayment date.');
    const quote = quoteLoan(app.amountCents, product, app.repaymentDays);
    const [previous] = await tx.select().from(applicationCandidateOffers).where(and(
      eq(applicationCandidateOffers.applicationId, app.id),
      eq(applicationCandidateOffers.lenderId, product.lenderId),
      eq(applicationCandidateOffers.offerId, product.id),
    ));
    // Replacing an offer issues a new ID so an open borrower screen cannot select old terms.
    if (previous) await tx.delete(applicationCandidateOffers).where(eq(applicationCandidateOffers.id, previous.id));
    const [result] = await tx.insert(applicationCandidateOffers).values({
      applicationId: app.id,
      lenderId: product.lenderId,
      offerId: product.id,
      decisionPayload,
      monthlyInstallmentCents: quote.monthlyInstallmentCents,
      totalRepayableCents: quote.totalRepayableCents,
      costOfCreditCents: quote.costOfCreditCents,
    }).returning();
    await tx.update(applications).set({ status: "OFFERS_AVAILABLE", reviewedAt: new Date() }).where(eq(applications.id, app.id));
    await tx.insert(applicationEvents).values({
      applicationId: app.id, actorId: actor.id, status: "OFFERS_AVAILABLE",
      message: previous ? 'A lender updated its offer.' : 'A lender sent an offer.',
    });
    await this.audit.log(actor, 'personal_loan.candidate_offer_submitted', 'personal_loan_application', app.id,
      { lenderId: product.lenderId, offerId: product.id, candidateOfferId: result.id, priorCandidateOfferId: previous?.id }, tx);
    return result;
  }

  private async currentCandidates(app: typeof applications.$inferSelect, conn: DbOrTx = this.db) {
    const rows = await conn.select({
      candidate: applicationCandidateOffers, product: loanOffers,
      lenderName: lenderOrgs.name, ownerUserId: lenderOrgs.ownerUserId,
      personalCapacity: sql<number | null>`(SELECT personal_limit - personal_committed
        FROM lender_capacity WHERE lender_id=${lenderOrgs.id})`,
    }).from(applicationCandidateOffers)
      .innerJoin(lenderOrgs, eq(lenderOrgs.id, applicationCandidateOffers.lenderId))
      .innerJoin(users, and(eq(users.id, lenderOrgs.ownerUserId), eq(users.status, 'ACTIVE')))
      .innerJoin(loanOffers, and(eq(loanOffers.id, applicationCandidateOffers.offerId), eq(loanOffers.lenderId, lenderOrgs.id)))
      .where(and(eq(applicationCandidateOffers.applicationId, app.id), eq(applicationCandidateOffers.status, 'SUBMITTED'),
        eq(lenderOrgs.accreditationStatus, 'ACCREDITED'), eq(loanOffers.active, true), eq(loanOffers.productType, 'PERSONAL')))
      .orderBy(asc(applicationCandidateOffers.totalRepayableCents), asc(applicationCandidateOffers.createdAt), asc(applicationCandidateOffers.id));
    return rows.filter(({ candidate, product }) => {
      if (product.suspended || (app.lenderId && app.lenderId !== product.lenderId)) return false;
      const decision = approveInput.safeParse(candidate.decisionPayload);
      if (!decision.success || (decision.data.expiresAt && Date.parse(decision.data.expiresAt) <= Date.now())) return false;
      if (app.termMonths !== product.termMonths || (product.repaymentDays ?? null) !== (app.repaymentDays ?? null) || app.amountCents < product.minAmountCents || app.amountCents > product.maxAmountPerUserCents) return false;
      const quote = quoteLoan(app.amountCents, product, app.repaymentDays);
      return quote.totalRepayableCents === candidate.totalRepayableCents
        && quote.monthlyInstallmentCents === candidate.monthlyInstallmentCents;
    });
  }

  private selectionIssue(
    app: typeof applications.$inferSelect,
    row: Awaited<ReturnType<LoanOperationsService['currentCandidates']>>[number],
    credit: Awaited<ReturnType<CreditService['context']>>,
  ): string | null {
    if (!credit.profile) return 'Complete identity verification to continue with this offer.';
    const match = credit.eligible.find(offer => offer.offerId === row.product.id);
    if (!match) return credit.reasonIfNone ?? 'This offer no longer matches your lending profile.';
    // A manually priced offer for this request is funded by a lender deposit. The
    // lender's prefunded platform balance is only required for platform-funded offers.
    const lenderDeposit = row.product.applicationId === app.id && row.product.fundingMode === 'LENDER_DEPOSIT';
    const capacity = lenderDeposit
      ? { ...match, lenderAvailableCents: row.personalCapacity ?? app.amountCents }
      : match;
    if (capacity.lenderAvailableCents < app.amountCents)
      return 'This lender currently has insufficient funding capacity for the offer.';
    if (app.amountCents > offerCapacity(capacity, credit.affordableCents))
      return 'The instalment exceeds your current affordability. Contact the lender to review the terms.';
    return null;
  }

  async candidateOffers(a: AuthUser, id: string) {
    const app = await this.db.query.personalLoanApplications.findFirst({ where: and(eq(applications.id, id), eq(applications.userId, a.id)) });
    if (!app) throw new NotFoundException();
    if (!openStates.includes(app.status)) return [];
    const candidates = await this.currentCandidates(app);
    if (!candidates.length) return [];
    const credit = await this.credit.context(app.userId, this.db, 'PERSONAL', app);
    return candidates.map((row, index) => {
      const { candidate, product, lenderName } = row;
      return {
      id: candidate.id, lenderId: candidate.lenderId, rank: index + 1, lenderName, offerName: product.name,
      monthlyInterestRateBps: product.monthlyInterestRateBps, initiationFeeCents: product.initiationFeeCents,
      monthlyServiceFeeCents: product.monthlyServiceFeeCents, monthlyInstallmentCents: candidate.monthlyInstallmentCents,
      amountCents: app.amountCents, termMonths: app.termMonths,
      repaymentDays: product.repaymentDays as 1 | 7 | 30 | null,
      selectionIssue: this.selectionIssue(app, row, credit),
      totalRepayableCents: candidate.totalRepayableCents, costOfCreditCents: candidate.costOfCreditCents, createdAt: candidate.createdAt,
      };
    });
  }

  async declineCandidate(a: AuthUser, id: string, candidateId: string) {
    return this.db.transaction(async tx => {
      const [app] = await tx.select().from(applications).where(and(eq(applications.id, id), eq(applications.userId, a.id))).for('update');
      if (!app) throw new NotFoundException();
      if (!openStates.includes(app.status)) throw new ConflictException('An offer has already been chosen or this request is closed.');
      const [candidate] = await tx.select().from(applicationCandidateOffers).where(and(eq(applicationCandidateOffers.applicationId, id), eq(applicationCandidateOffers.id, candidateId)));
      if (!candidate) throw new NotFoundException();
      if (candidate.status === 'DECLINED') return { ok: true };
      if (candidate.status !== 'SUBMITTED') throw new ConflictException('This offer is no longer available.');
      await tx.update(applicationCandidateOffers).set({ status: 'DECLINED', updatedAt: new Date() }).where(eq(applicationCandidateOffers.id, candidateId));
      const remaining = await this.currentCandidates(app, tx);
      const status = remaining.length ? 'OFFERS_AVAILABLE' : 'UNDER_REVIEW';
      await tx.update(applications).set({ status }).where(eq(applications.id, id));
      await tx.insert(applicationEvents).values({ applicationId: id, actorId: a.id, status,
        message: remaining.length ? 'You declined a lender offer. Your other offers remain available.' : 'You declined the available offer. Your request remains open for further lender offers.' });
      await this.audit.log(a, 'personal_loan.candidate_offer_declined', 'personal_loan_application', id, { candidateOfferId: candidateId }, tx);
      return { ok: true };
    });
  }

  async conversations(a: AuthUser, id: string) {
    const [app] = await this.db.select().from(applications).where(eq(applications.id, id));
    if (!app) throw new NotFoundException();
    const own = app.userId === a.id;
    const lender = !own && !office(a) ? await this.org(a) : null;
    const rows = await this.db.selectDistinct({ lenderId: lenderOrgs.id, lenderName: lenderOrgs.name })
      .from(applicationCandidateOffers).innerJoin(lenderOrgs, eq(lenderOrgs.id, applicationCandidateOffers.lenderId))
      .where(and(eq(applicationCandidateOffers.applicationId, id), lender ? eq(lenderOrgs.id, lender.id) : undefined));
    if (!own && !office(a) && !rows.length) throw new NotFoundException();
    return rows;
  }

  private async messageAccess(a: AuthUser, id: string, lenderId: string, conn: DbOrTx = this.db) {
    const [app] = await conn.select().from(applications).where(eq(applications.id, id));
    const [lender] = await conn.select().from(lenderOrgs).where(eq(lenderOrgs.id, lenderId));
    if (!app || !lender || (app.userId !== a.id && lender.ownerUserId !== a.id && !office(a))) throw new NotFoundException();
    if (app.userId !== a.id && !office(a) && (await this.org(a, conn)).id !== lenderId) throw new NotFoundException();
    const [candidate] = await conn.select({ id: applicationCandidateOffers.id }).from(applicationCandidateOffers)
      .where(and(eq(applicationCandidateOffers.applicationId, id), eq(applicationCandidateOffers.lenderId, lenderId))).limit(1);
    if (!candidate) throw new NotFoundException();
    return { app, lender };
  }

  async messages(a: AuthUser, id: string, lenderId: string) {
    await this.messageAccess(a, id, lenderId);
    const result = await this.db.execute<{ id: string; body: string; sender_id: string; created_at: string }>(sql`
      SELECT id,body,sender_id,created_at FROM (
        SELECT id,body,sender_id,created_at FROM application_lender_messages
        WHERE application_id=${id} AND lender_id=${lenderId} ORDER BY created_at DESC,id DESC LIMIT 100
      ) recent ORDER BY created_at,id`);
    if(result.rows.length && !a.supportSessionId){
      const keys=result.rows.map(row=>'loan-message:'+row.id);
      await this.db.execute(sql`UPDATE activity_notifications SET message_opened_at=now(),read_at=COALESCE(read_at,now())
        WHERE user_id=${a.id} AND message_opened_at IS NULL AND event_key IN (${sql.join(keys.map(k=>sql`${k}`),sql`,`)})`);
    }
    return result.rows.map(row => ({ id: row.id, body: row.body, mine: row.sender_id === a.id, createdAt: row.created_at }));
  }

  async sendMessage(a: AuthUser, id: string, lenderId: string, input: { body: string; clientKey: string }) {
    return this.db.transaction(async tx => {
      const { app, lender } = await this.messageAccess(a, id, lenderId, tx);
      const inserted = await tx.execute<{ id: string }>(sql`INSERT INTO application_lender_messages(application_id,lender_id,sender_id,body,client_key)
        VALUES(${id},${lenderId},${a.id},${input.body},${input.clientKey}) ON CONFLICT(sender_id,client_key) DO NOTHING RETURNING id`);
      if (!inserted.rows.length) {
        const existing = await tx.execute<{ application_id: string; lender_id: string; body: string }>(sql`SELECT application_id,lender_id,body FROM application_lender_messages WHERE sender_id=${a.id} AND client_key=${input.clientKey}`);
        const prior = existing.rows[0];
        if (!prior || prior.application_id !== id || prior.lender_id !== lenderId || prior.body !== input.body) throw new ConflictException('This message changed. Please send it again.');
        return { ok: true };
      }
      const fromApplicant = app.userId === a.id;
      const recipient = fromApplicant ? lender.ownerUserId : app.userId;
      const path = `/app/partner-inbox?application=${id}&lender=${lenderId}&message=${inserted.rows[0].id}`;
      await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,application_id,title,body,path,cta,owner)
        VALUES(${recipient},${'loan-message:' + inserted.rows[0].id},${id},${fromApplicant ? 'Applicant sent you a message' : 'Your lender sent you a message'},
        ${'Open your loan application to read and reply.'},${path},'Open messages',${fromApplicant ? 'Lender' : 'Applicant'}) ON CONFLICT DO NOTHING`);
      await tx.insert(applicationEvents).values({ applicationId: id, actorId: a.id, status: app.status,
        message: fromApplicant ? 'You sent a private message to a lender.' : 'A lender sent you a private message. Open lender messages to respond.' });
      return { ok: true };
    });
  }

  async selectCandidate(a: AuthUser, id: string, candidateId: string) {
    return this.db.transaction(async (tx) => {
      const [app] = await tx.select().from(applications).where(and(eq(applications.id, id), eq(applications.userId, a.id))).for('update');
      if (!app || !openStates.includes(app.status)) throw new ConflictException('This request can no longer select an offer.');
      const row = (await this.currentCandidates(app, tx)).find(offer => offer.candidate.id === candidateId);
      if (!row) throw new ConflictException('This offer is no longer available. Refresh to see current offers.');
      const [product] = await tx.select().from(loanOffers).where(eq(loanOffers.id, row.product.id)).for('share');
      if (!product?.active || product.updatedAt.getTime() !== row.product.updatedAt.getTime())
        throw new ConflictException('This offer changed. Refresh to see current offers.');
      const credit = await this.credit.context(app.userId, tx, 'PERSONAL', app);
      const issue = this.selectionIssue(app, row, credit);
      if (issue) throw new ConflictException(issue);
      await tx.update(applications).set({ lenderId: row.candidate.lenderId, offerId: row.candidate.offerId, status: 'REFERRED' }).where(eq(applications.id, id));
      const agreement = await this.settlement.approve({ id: row.ownerUserId, email: null, roles: ['LENDER'] }, id, approveInput.parse(row.candidate.decisionPayload), tx);
      await tx.update(applicationCandidateOffers).set({ status: sql`CASE WHEN ${applicationCandidateOffers.id} = ${candidateId} THEN 'SELECTED' WHEN ${applicationCandidateOffers.status} = 'DECLINED' THEN 'DECLINED' ELSE 'NOT_SELECTED' END`, updatedAt: new Date() }).where(eq(applicationCandidateOffers.applicationId, id));
      await tx.update(loanCompetitions).set({ status: 'CLOSED', winnerLenderId: row.candidate.lenderId, version: sql`${loanCompetitions.version} + 1` }).where(eq(loanCompetitions.applicationId, id));
      await this.audit.log(a, 'personal_loan.candidate_offer_selected', 'personal_loan_application', id, { candidateOfferId: candidateId, agreementId: agreement.id }, tx);
      return agreement;
    });
  }
  async notifications(a: AuthUser) {
    const notifications: {
      key: string;
      applicationId: string;
      title: string;
      description: string;
      cta: string;
      kind: string;
      owner: string;
      createdAt: Date | string;
      read?: boolean;
    }[] = [];
    let rows: (typeof applications.$inferSelect)[] = [];
    let lenderOrganizationId: string | null = null;
    if (office(a)) rows = await this.db.select().from(applications)
      .where(or(inArray(applications.status, openStates), eq(applications.status, 'OFFERED'), eq(applications.status, 'ACCEPTED'), eq(applications.status, 'DISBURSED')))
      .orderBy(desc(applications.createdAt)).limit(100);
    else if (a.roles.includes("LENDER")) {
      const account = await this.db.query.lenderOrgs.findFirst({
        where: eq(lenderOrgs.ownerUserId, a.id),
      });
      if (account?.accreditationStatus !== "ACCREDITED")
        return {
          notifications: await this.activity.inbox(a.id),
          delivery: "IN_APP",
          externalDeliveryConfigured: false,
        };
      const org = await this.org(a);
      lenderOrganizationId = org.id;
      rows = await this.db
        .select()
        .from(applications)
        .where(or(and(isNull(applications.lenderId), inArray(applications.status, openStates)), eq(applications.lenderId, org.id)))
        .orderBy(desc(applications.createdAt))
        .limit(100);
    } else
      rows = await this.db
        .select()
        .from(applications)
        .where(eq(applications.userId, a.id))
        .orderBy(desc(applications.createdAt))
        .limit(100);
    const latestEvents = rows.length ? await this.db.select({ applicationId: applicationEvents.applicationId, createdAt: max(applicationEvents.createdAt) })
      .from(applicationEvents).where(inArray(applicationEvents.applicationId, rows.map(row => row.id))).groupBy(applicationEvents.applicationId) : [];
    const lastEventByApplication = new Map(latestEvents.map(event => [event.applicationId, event.createdAt]));
    const paidExternally = new Map((rows.length ? await this.db.select({id: externalLoanPayments.applicationId,route:externalLoanPayments.route}).from(externalLoanPayments).where(inArray(externalLoanPayments.applicationId,rows.map(r=>r.id))) : []).map(r=>[r.id,r.route] as const));
    const offeredProductIds = [...new Set(rows.filter(row => row.status === 'OFFERED' && row.offerId).map(row => row.offerId!))];
    const inactiveOffers = new Set((offeredProductIds.length
      ? await this.db.select({ id: loanOffers.id }).from(loanOffers)
          .where(and(inArray(loanOffers.id, offeredProductIds), eq(loanOffers.active, false)))
      : []).map(offer => offer.id));
    for (const app of rows) {
      let title = "",
        description = "",
        cta = "",
        owner = "";
      if (office(a) && openStates.includes(app.status)) {
        title = app.lenderId
          ? "Review lending progress"
          : "Match lenders or release for offers";
        description =
          "Review the request, manage consent and match a lender or open an offer competition.";
        cta = "Review application";
        owner = "Admin";
      } else if (office(a) && app.status === "OFFERED") {
        title = "Customer offers are ready";
        description = "The applicant has offers to compare. Monitor progress if support is needed.";
        cta = "View application";
        owner = "Platform admin";
      } else if (office(a) && app.status === "ACCEPTED") {
        title = "Confirm deposit and credit wallet";
        description =
          "The applicant accepted. Confirm the lender's deposit has reached the XTRA-CASH settlement account, then credit the applicant's wallet.";
        cta = "Confirm receipt";
        owner = "Finance admin";
      } else if (a.roles.includes("LENDER") && openStates.includes(app.status)) {
        title = "New loan request";
        description =
          "Review this customer request and submit an offer if it fits your lending criteria. XTRA-CASH ranks the customer’s three best current offers.";
        cta = "Review and make offer";
        owner = "Lender";
      } else if (a.roles.includes("LENDER") && app.lenderId && app.lenderId === lenderOrganizationId && app.status === "ACCEPTED") {
        title = "Applicant accepted your offer";
        description = "Review the signed agreement and funding status for this loan.";
        cta = "Open application";
        owner = "Lender";
      } else if (app.userId === a.id && app.status === "ACTION_REQUIRED") {
        title = "Your application needs information";
        description = app.reviewNotes ?? "Please reply to the request.";
        cta = "Reply now";
        owner = "Applicant";
      } else if (app.userId === a.id && app.status === "UNDER_REVIEW" && app.reviewNotes) {
        title = "Your application is under review";
        description = app.reviewNotes;
        cta = "View application";
        owner = "Applicant";
      } else if (app.userId === a.id && app.status === "OFFERED" && !inactiveOffers.has(app.offerId ?? '')) {
        title = "Your loan offer is ready";
        description =
          "Read the quotation and agreement. Accept only if you agree to the lender’s terms.";
        cta = "Read offer";
        owner = "Applicant";
      } else if (app.userId === a.id && app.status === "DISBURSED") {
        title = paidExternally.has(app.id) ? 'Your loan payment was sent' : "Manage your wallet";
        description =
          paidExternally.has(app.id) ? (paidExternally.get(app.id)==='WALLET_DEPOSIT'?'The lender deposit was received and credited to your XTRA-CASH wallet. View the payment reference and repayment schedule.':'View the recorded bank payout and repayment schedule.') : "Confirmed loan proceeds are in your wallet. EFT requires an activated banking connection and a verified own-name bank account.";
        cta = paidExternally.has(app.id) ? 'View payment and loan' : "Open wallet";
        owner = "Applicant";
      } else if (
        app.userId === a.id &&
        ["DECLINED", "FUNDING_FAILED"].includes(app.status)
      ) {
        title = "Review your application update";
        description =
          app.reviewNotes ??
          "Read the latest decision and available next steps.";
        cta = "View update";
        owner = "Applicant";
      }
      if (title)
        notifications.push({
          key: `application:${app.id}:${app.status}`,
          applicationId: app.id,
          title,
          description,
          cta,
          kind: app.status === "DISBURSED" && !paidExternally.has(app.id) ? "WALLET" : "APPLICATION",
          owner,
          createdAt: lastEventByApplication.get(app.id) ?? app.reviewedAt ?? app.createdAt,
        });
    }
    if (!office(a) && !a.roles.includes('LENDER')) {
      const [pendingDocs, flaggedReviews] = await Promise.all([
        this.db.select({ id: vaultDocuments.id, type: vaultDocuments.type, createdAt: vaultDocuments.createdAt }).from(vaultDocuments).where(and(eq(vaultDocuments.userId, a.id), inArray(vaultDocuments.status, ['PROCESSING', 'RECEIVED']))).orderBy(desc(vaultDocuments.createdAt)).limit(20),
        this.db.select({ id: vaultDocumentReviews.id, applicationId: vaultDocumentReviews.applicationId, status: vaultDocumentReviews.status, comment: vaultDocumentReviews.comment, documentId: vaultDocumentReviews.documentId, createdAt: vaultDocumentReviews.createdAt }).from(vaultDocumentReviews).where(and(eq(vaultDocumentReviews.userId, a.id), inArray(vaultDocumentReviews.status, ['REJECTED', 'REVOKED']))).orderBy(desc(vaultDocumentReviews.createdAt)).limit(20),
      ]);
      for (const doc of pendingDocs) notifications.unshift({ key: `vault:${doc.id}:processing`, applicationId: 'vault', title: 'Document received · review pending', description: 'This document is safely stored in your profile vault. Automated extraction is waiting for the OCR provider; no profile match or discrepancy has been confirmed yet.', cta: 'Open my data vault', kind: 'VAULT', owner: 'Applicant', createdAt: doc.createdAt });
      for (const review of flaggedReviews) notifications.unshift({ key: `vault-review:${review.id}`, applicationId: review.applicationId, title: review.status === 'REVOKED' ? 'Document acceptance was revoked' : 'Document needs attention', description: review.comment, cta: 'Review document', kind: 'VAULT', owner: 'Applicant', createdAt: review.createdAt });
    }
    const openCustomerApplications = a.roles.includes('CONSUMER') && (office(a) || a.roles.includes('LENDER'))
      ? await this.db.select().from(applications).where(and(eq(applications.userId, a.id), inArray(applications.status, openStates)))
          .orderBy(desc(applications.createdAt)).limit(100)
      : rows.filter(row => row.userId === a.id && openStates.includes(row.status));
    if (openCustomerApplications.length) {
      const candidates = await this.db.selectDistinct({ applicationId: applicationCandidateOffers.applicationId })
        .from(applicationCandidateOffers)
        .innerJoin(loanOffers, eq(loanOffers.id, applicationCandidateOffers.offerId))
        .innerJoin(lenderOrgs, eq(lenderOrgs.id, applicationCandidateOffers.lenderId))
        .where(and(inArray(applicationCandidateOffers.applicationId, openCustomerApplications.map(row => row.id)),
          eq(applicationCandidateOffers.status, 'SUBMITTED'), eq(loanOffers.active, true), eq(lenderOrgs.accreditationStatus, 'ACCREDITED')));
      const ids = new Set(candidates.map(row => row.applicationId));
      for (const app of openCustomerApplications.filter(row => ids.has(row.id))) {
        const offers = await this.currentCandidates(app);
        if (!offers.length) continue;
        const revision = createHash('sha256').update(JSON.stringify(offers.map(({ candidate }) => [candidate.id, candidate.updatedAt]))).digest('hex');
        notifications.unshift({
          key: `candidate-offer:${app.id}:${revision}`,
          applicationId: app.id,
          title: offers.length === 1 ? 'Your loan offer is ready' : 'Your loan offers are ready',
          description: 'Review the offer terms and choose an agreement to read.',
          cta: 'View offers', kind: 'APPLICATION', owner: 'Applicant',
          createdAt: offers.reduce((latest, row) => row.candidate.updatedAt > latest ? row.candidate.updatedAt : latest, offers[0].candidate.updatedAt),
        });
      }
    }
    const updates = await this.db.execute<{
      id: string; application_id: string | null; title: string; description: string; created_at: Date;
    }>(sql`
      SELECT id,application_id,title,description,created_at FROM lender_offer_updates
      WHERE user_id = ${a.id} ORDER BY created_at DESC LIMIT 20
    `);
    for (const update of updates.rows.reverse()) notifications.unshift({
      key: `offer-update:${update.id}`,
      applicationId: update.application_id ?? 'offers',
      title: update.title,
      description: update.description,
      cta: update.application_id ? 'View application' : 'View offers',
      kind: update.application_id ? 'APPLICATION' : 'OFFERS',
      owner: 'Applicant',
      createdAt: update.created_at,
    });
    const receipts = await this.db
      .select()
      .from(loanNotificationReceipts)
      .where(eq(loanNotificationReceipts.userId, a.id));
    const guarantees = await this.db.execute<{ id: string; status: string; signer: boolean; created_at: Date }>(sql`
      SELECT g.id,g.status,g.created_at,g.signer_id=${a.id} AS signer FROM personal_guarantees g
      JOIN personal_loan_applications a ON a.id=g.application_id
      WHERE (g.signer_id=${a.id} AND g.status='READY' AND g.expires_at>now()
        AND a.status IN ('SUBMITTED','REFERRED','UNDER_REVIEW','ACTION_REQUIRED','OFFERS_AVAILABLE'))
        OR (g.applicant_id=${a.id} AND g.status IN ('SIGNED','DECLINED'))
      ORDER BY g.created_at LIMIT 20
    `);
    for (const guarantee of guarantees.rows) notifications.unshift({
      key: `guarantee:${guarantee.id}:${guarantee.status}`, applicationId: guarantee.id,
      title: guarantee.signer ? 'Review a guarantee request' : guarantee.status === 'SIGNED' ? 'Your guarantor signed' : 'Guarantee request declined',
      description: guarantee.signer ? 'Read the terms and decide whether to sign.' : 'View the status of your guarantee request.',
      cta: 'View guarantees', kind: 'GUARANTEE', owner: guarantee.signer ? 'Guarantor' : 'Applicant', createdAt: guarantee.created_at,
    });
    return {
      notifications: [...await this.activity.inbox(a.id), ...notifications].map((n) => ({
        ...n,
        read: ('read' in n && !!n.read) || receipts.some((r) => r.notificationKey === n.key),
      })),
      delivery: "IN_APP",
      externalDeliveryConfigured: false,
    };
  }
  async read(a: AuthUser, key: string) {
    if (key.startsWith('activity:')) {
      const result = await this.activity.read(a.id, key);
      if (!result.ok) throw new NotFoundException();
      return result;
    }
    const current = await this.notifications(a);
    if (!current.notifications.some((n) => n.key === key))
      throw new NotFoundException();
    await this.db
      .insert(loanNotificationReceipts)
      .values({ userId: a.id, notificationKey: key })
      .onConflictDoNothing();
    return { ok: true };
  }
  async readAll(a: AuthUser) {
    const current = await this.notifications(a);
    const generatedKeys = current.notifications.filter(n => !n.key.startsWith('activity:')).map(n => n.key);
    if (generatedKeys.length) await this.db.insert(loanNotificationReceipts)
      .values(generatedKeys.map(notificationKey => ({ userId: a.id, notificationKey }))).onConflictDoNothing();
    await this.activity.markAllRead(a.id);
    return { ok: true };
  }
  async close(a: AuthUser, id: string, input: z.infer<typeof releaseInput>) {
    return this.db.transaction(async (tx) => {
      const [app] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, id))
        .for("update");
      if (!app) throw new NotFoundException();
      const [competition] = await tx
        .select()
        .from(loanCompetitions)
        .where(eq(loanCompetitions.applicationId, id));
      if (
        !competition ||
        competition.status !== "OPEN" ||
        !openStates.includes(app.status)
      )
        throw new ConflictException(
          "This competition is already closed or has a winning offer.",
        );
      await tx
        .update(loanCompetitions)
        .set({ status: "CLOSED", version: competition.version + 1 })
        .where(eq(loanCompetitions.applicationId, id));
      await tx
        .update(applications)
        .set({
          status: "SUBMITTED",
          reviewNotes:
            "Administration closed the offer competition and is reviewing your next step.",
        })
        .where(eq(applications.id, id));
      await tx
        .update(routingRequests)
        .set({ mode: "PRIVATE" })
        .where(eq(routingRequests.applicationId, id));
      await this.audit.log(
        a,
        "personal_loan.competition_closed",
        "personal_loan_application",
        id,
        { reason: input.authorityReference },
        tx,
      );
      await tx
        .insert(applicationEvents)
        .values({
          applicationId: id,
          actorId: a.id,
          status: "SUBMITTED",
          message:
            "Administration closed the offer competition and returned your request to private review.",
        });
      return { ok: true };
    });
  }
  async requestConsent(a: AuthUser, id: string) {
    return this.db.transaction(async (tx) => {
      const [app] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, id))
        .for("update");
      if (!app) throw new NotFoundException();
      if (!openStates.includes(app.status))
        throw new ConflictException("This request already has a decision.");
      const message =
        "Please confirm whether you consent to all active accredited lenders reviewing your loan request. Open your application and use Confirm competition consent.";
      await tx
        .update(applications)
        .set({ status: "ACTION_REQUIRED", reviewNotes: message })
        .where(eq(applications.id, id));
      await tx
        .insert(applicationEvents)
        .values({
          applicationId: id,
          actorId: a.id,
          status: "ACTION_REQUIRED",
          message,
        });
      await this.audit.log(
        a,
        "personal_loan.competition_consent_requested",
        "personal_loan_application",
        id,
        {},
        tx,
      );
      return { ok: true };
    });
  }
  async evidence(a: AuthUser, id: string) {
    const app = await this.db.query.personalLoanApplications.findFirst({
      where: eq(applications.id, id),
    });
    if (!app || app.userId === a.id) throw new NotFoundException();
    let lenderId = app.lenderId;
    if (!office(a)) {
      const org = await this.org(a);
      if (app.lenderId !== org.id) await this.visible(id);
      lenderId = org.id;
    }
    const [assessment] = await this.db
      .select()
      .from(lenderAssessments)
      .where(and(eq(lenderAssessments.applicationId, id), lenderId ? eq(lenderAssessments.lenderId,lenderId) : undefined));
    const [policy] = lenderId
      ? await this.db
          .select()
          .from(lenderAgentPolicies)
          .where(eq(lenderAgentPolicies.lenderId, lenderId))
      : [];
    return {
      assessmentReferences:
        assessment?.lenderId === lenderId
          ? [assessment.assessmentReference]
          : [],
      mandateReferences:
        assessment?.lenderId === lenderId ? [assessment.mandateReference] : [],
      legalTemplates:
        policy?.policy.legalReference && policy.policy.agreementTerms
          ? [
              {
                reference: policy.policy.legalReference,
                terms: policy.policy.agreementTerms,
              },
            ]
          : [],
    };
  }
}
@Controller("loan-operations")
export class LoanOperationsController {
  constructor(private service: LoanOperationsService) {}
  @Get("notifications") notifications(@CurrentUser() a: AuthUser) {
    return this.service.notifications(a);
  }
  @Post("notifications/read") read(
    @CurrentUser() a: AuthUser,
    @Body() b: unknown,
  ) {
    return this.service.read(
      a,
      parse(z.object({ key: z.string().min(1).max(250) }).strict(), b).key,
    );
  }
  @Post("notifications/read-all") readAll(@CurrentUser() a: AuthUser) {
    return this.service.readAll(a);
  }
  @Roles("ADMIN", "SUPER_ADMIN", "LENDER") @Get("evidence/:id") evidence(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
  ) {
    return this.service.evidence(a, id);
  }
  @Get("competitions/:id/state") state(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
  ) {
    return this.service.state(a, id);
  }
  @Roles("LENDER") @Get("competitions") queue(@CurrentUser() a: AuthUser) {
    return this.service.queue(a);
  }
  @Roles("LENDER") @Get("competitions/:id") detail(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
  ) {
    return this.service.detail(a, id);
  }
  @Roles("LENDER", "ADMIN", "SUPER_ADMIN") @Post("applications/:id/offer")
  makeOffer(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.service.makeOffer(actor, id, parse(manualOfferInput, body));
  }

  @Roles("LENDER") @Post("competitions/:id/offer") offer(
    @CurrentUser() a: AuthUser,
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.service.offer(a, id, parse(approveInput, b));
  }
  @Get("competitions/:id/offers") candidateOffers(@CurrentUser() a: AuthUser, @Param("id") id: string) {
    return this.service.candidateOffers(a, id);
  }
  @Post("competitions/:id/offers/:candidateId/decline") declineCandidate(@CurrentUser() a: AuthUser, @Param("id") id: string, @Param("candidateId") candidateId: string) {
    return this.service.declineCandidate(a, id, candidateId);
  }
  @Get("competitions/:id/conversations") conversations(@CurrentUser() a: AuthUser, @Param("id") id: string) {
    return this.service.conversations(a, id);
  }
  @Get("competitions/:id/lenders/:lenderId/messages") messages(@CurrentUser() a: AuthUser, @Param("id") id: string, @Param("lenderId") lenderId: string) {
    return this.service.messages(a, id, lenderId);
  }
  @Post("competitions/:id/lenders/:lenderId/messages") sendMessage(@CurrentUser() a: AuthUser, @Param("id") id: string, @Param("lenderId") lenderId: string, @Body() body: unknown) {
    return this.service.sendMessage(a, id, lenderId, parse(z.object({ body: z.string().trim().min(1).max(2000), clientKey: z.string().uuid() }).strict(), body));
  }
  @Post("competitions/:id/offers/:candidateId/select") selectCandidate(@CurrentUser() a: AuthUser, @Param("id") id: string, @Param("candidateId") candidateId: string) {
    return this.service.selectCandidate(a, id, candidateId);
  }
}
