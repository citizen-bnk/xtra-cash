import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { addDays, addMonths, quoteLoan, type MatchedOffer, type QuoteResponse, type XtraBalance } from '@xtra/shared';
import { InjectDb } from '../common/db.module';
import { Db, DbOrTx } from '../db/client';
import { kycProfiles, lenderOrgs, loanOffers, loans, personalVerifications, users } from '../db/schema';
import { SettingsService } from '../common/settings.service';
import { agreements, movements } from '../personal-loans/settlement.schema';
import {
  affordableInstallmentCents,
  allocate,
  CandidateOffer,
  ConsumerProfile,
  ineligibilityReason,
  offerCapacity,
  costRank,
} from './credit-engine';

export interface CreditContext {
  profile: ConsumerProfile | null;
  walletCents: number;
  eligible: CandidateOffer[];
  affordableCents: number;
  reasonIfNone: string | null;
}

const OPEN_LOAN = ['ACTIVE', 'IN_ARREARS'] as const;

@Injectable()
export class CreditService {
  constructor(@InjectDb() private db: Db, private settings: SettingsService) {}

  /** Loads everything needed for a credit decision. Call inside the authorisation transaction. */
  async context(userId: string, conn: DbOrTx = this.db, productType: 'BNPL' | 'PERSONAL' = 'BNPL', declared?: { monthlyIncomeCents: number; monthlyExpensesCents: number; repaymentDays?: number | null; id?: string; userId?: string }): Promise<CreditContext> {
    const user = await conn.query.users.findFirst({ where: eq(users.id, userId) });
    if (!user) throw new NotFoundException('User not found');
    const kyc = await conn.query.kycProfiles.findFirst({ where: eq(kycProfiles.userId, userId) });
    const base = { walletCents: user.walletBalanceCents, eligible: [], affordableCents: 0 };

    if (user.status !== 'ACTIVE') return { ...base, profile: null, reasonIfNone: 'Your account is suspended.' };
    if (kyc?.status !== 'VERIFIED') {
      const verification = await conn.query.personalVerifications.findFirst({
        where: eq(personalVerifications.userId, userId), columns: { status: true },
      });
      let reasonIfNone = 'Add your identity and affordability details to check which credit offers are available.';
      if (kyc?.status === 'PENDING') {
        reasonIfNone = 'Your credit profile is under review. You can check its status in My Profile.';
      } else if (verification?.status === 'VERIFIED') {
        reasonIfNone = kyc?.status === 'REJECTED'
          ? 'Your identity is verified. Check My Profile for the feedback on your credit application details.'
          : 'Your identity is verified. Add your monthly income and expenses so we can assess your credit profile.';
      } else if (verification?.status === 'PENDING') {
        reasonIfNone = 'Your identity documents are under review. You can check their status in My Profile.';
      } else if (verification?.status === 'REJECTED' || kyc?.status === 'REJECTED') {
        reasonIfNone = 'Check My Profile for the details that need your attention.';
      }
      return { ...base, profile: null, reasonIfNone };
    }
    const profile: ConsumerProfile = {
      dateOfBirth: kyc.dateOfBirth,
      province: kyc.province,
      employmentStatus: kyc.employmentStatus,
      monthlyIncomeCents: kyc.monthlyIncomeCents,
      monthlyExpensesCents: kyc.monthlyExpensesCents,
      creditScore: kyc.creditScore,
      ...declared,
    };

    const open = await conn.query.loans.findMany({ where: and(eq(loans.userId, userId), inArray(loans.status, [...OPEN_LOAN])) });
    if (open.some((l) => l.status === 'IN_ARREARS')) {
      return { ...base, profile, reasonIfNone: 'You have an overdue installment. Settle it to unlock new credit.' };
    }
    // Reserved personal loans also consume affordability while banking is processing.
    const pendingPersonal = await conn.select({ terms: agreements.terms }).from(movements)
      .innerJoin(agreements, eq(movements.agreementId, agreements.id))
      .where(and(eq(movements.userId, userId), eq(movements.kind, 'FUNDING'), inArray(movements.status, ['QUEUED','PROCESSING','PENDING'])));
    const existingInstallments = open.reduce((s, l) => s + quoteLoan(l.principalCents, l).monthlyInstallmentCents, 0)
      + pendingPersonal.reduce((s, p) => s + p.terms.monthlyInstallmentCents, 0);
    const openByOffer = new Map<string, number>();
    for (const l of open) openByOffer.set(l.offerId, (openByOffer.get(l.offerId) ?? 0) + l.principalCents);
    for (const p of pendingPersonal) openByOffer.set(p.terms.offerId, (openByOffer.get(p.terms.offerId) ?? 0) + p.terms.principalCents);

    const s = await this.settings.get(conn);
    const affordable = affordableInstallmentCents(profile, existingInstallments, s.affordabilityRatioBps);

    const rows = await conn
      .select({
        offer: loanOffers,
        lenderName: lenderOrgs.name,
        lenderAvailable: sql<number>`LEAST(${lenderOrgs.availableCents}, (
          SELECT CASE WHEN ${productType} = 'BNPL' THEN LEAST(c.bnpl_limit - c.bnpl_committed,
            c.bnpl_customer_limit - COALESCE(u.committed, 0))
          ELSE c.personal_limit - c.personal_committed END
          FROM lender_capacity c LEFT JOIN lender_bnpl_usage u ON u.lender_id = c.lender_id AND u.user_id = ${userId}
          WHERE c.lender_id = ${lenderOrgs.id}
        ))`,
      })
      .from(loanOffers)
      .innerJoin(lenderOrgs, eq(loanOffers.lenderId, lenderOrgs.id))
      .where(and(eq(loanOffers.active, true), eq(loanOffers.productType, productType),
        declared?.id && declared.userId === userId
          ? or(isNull(loanOffers.applicationId), eq(loanOffers.applicationId, declared.id))
          : isNull(loanOffers.applicationId),
        eq(lenderOrgs.accreditationStatus, 'ACCREDITED'), sql`${lenderOrgs.ownerUserId} <> ${userId}`));

    const priorLoan = await conn.select({ id: loans.id }).from(loans).where(eq(loans.userId, userId)).limit(1);
    const matches = rows
      .filter(({ offer }) => !offer.welcomeOnly || (priorLoan.length === 0 && pendingPersonal.length === 0))
      .map<CandidateOffer>(({ offer, lenderName, lenderAvailable }) => ({
        offerId: offer.id,
        offerName: offer.name,
        welcomeOnly: offer.welcomeOnly,
        welcomeFallback: offer.welcomeFallback,
        lenderId: offer.lenderId,
        lenderName,
        monthlyInterestRateBps: offer.monthlyInterestRateBps,
        termMonths: offer.termMonths,
        repaymentDays: offer.repaymentDays,
        initiationFeeCents: offer.initiationFeeCents,
        monthlyServiceFeeCents: offer.monthlyServiceFeeCents,
        minAmountCents: offer.minAmountCents,
        maxAmountPerUserCents: offer.maxAmountPerUserCents,
        minMonthlyIncomeCents: Math.max(offer.minMonthlyIncomeCents, offer.maxAmountPerUserCents * offer.incomeMultiple),
        minCreditScore: offer.minCreditScore,
        minAge: offer.minAge,
        maxAge: offer.maxAge,
        employmentStatuses: offer.employmentStatuses,
        provinces: offer.provinces,
        lenderAvailableCents: lenderAvailable,
        userOpenPrincipalCents: openByOffer.get(offer.id) ?? 0,
      }))
      .filter((o) => ineligibilityReason(profile, o) === null
        && (productType !== 'PERSONAL' || !declared || (o.repaymentDays ?? null) === (declared.repaymentDays ?? null)));
    const hasWelcome = matches.some(offer => offer.welcomeOnly && !offer.welcomeFallback && offerCapacity(offer, affordable) > 0);
    const eligible = matches.filter(offer => !offer.welcomeFallback || !hasWelcome);

    let reasonIfNone: string | null = null;
    if (!rows.length) reasonIfNone = 'No lenders are offering credit right now. Check back soon.';
    else if (!eligible.length) reasonIfNone = 'None of the current lender offers match your profile yet.';
    else if (affordable <= 0) reasonIfNone = 'Your current commitments leave no room for new installments under responsible-lending rules.';

    return { profile, walletCents: user.walletBalanceCents, eligible, affordableCents: affordable, reasonIfNone };
  }

  async balance(userId: string): Promise<XtraBalance> {
    const ctx = await this.context(userId);
    const pending = await this.db.execute<{ pending_cents: number }>(sql`
      SELECT COALESCE(SUM(amount_cents),0)::int AS pending_cents
      FROM wallet_deposits WHERE user_id=${userId} AND status='PENDING'`);
    const pendingWalletCents = Number(pending.rows[0]?.pending_cents ?? 0);
    const total = allocate(ctx.eligible, Infinity, ctx.affordableCents);
    const spendableByOffer = new Map(total.allocations.map(allocation => [allocation.offer.offerId, allocation.principalCents]));
    const offers: MatchedOffer[] = ctx.eligible
      .map((o) => {
        const available = offerCapacity(o, ctx.affordableCents);
        const example = available > 0 ? quoteLoan(Math.min(100_000, available), o) : null;
        return {
          offerId: o.offerId,
          offerName: o.offerName,
          lenderId: o.lenderId,
          lenderName: o.lenderName,
          monthlyInterestRateBps: o.monthlyInterestRateBps,
          termMonths: o.termMonths,
          initiationFeeCents: o.initiationFeeCents,
          monthlyServiceFeeCents: o.monthlyServiceFeeCents,
          availableCents: available,
          spendableCents: spendableByOffer.get(o.offerId) ?? 0,
          exampleQuote: example && {
            principalCents: example.principalCents,
            monthlyInstallmentCents: example.monthlyInstallmentCents,
            totalRepayableCents: example.totalRepayableCents,
          },
          _rank: costRank(o),
        };
      })
      .sort((a, b) => a._rank - b._rank)
      .map(({ _rank, ...o }) => o);

    const creditCents = total.fundedCents;
    const visibleOffers = offers.filter(offer => (offer.spendableCents ?? 0) > 0);
    if (visibleOffers.length) await this.db.execute(sql`
      INSERT INTO lender_offer_followers (offer_id,user_id)
      VALUES ${sql.join(visibleOffers.map(offer => sql`(${offer.offerId},${userId})`), sql`,`)}
      ON CONFLICT DO NOTHING
    `);
    return {
      walletCents: ctx.walletCents,
      walletBalanceCents: ctx.walletCents + pendingWalletCents,
      availableBalanceCents: ctx.walletCents,
      pendingWalletCents,
      creditCents,
      xtraBalanceCents: ctx.walletCents + creditCents,
      balanceCents: ctx.walletCents + creditCents + pendingWalletCents,
      affordableInstallmentCents: ctx.affordableCents,
      offers,
      reasonIfNone: creditCents > 0 ? null : ctx.reasonIfNone ?? 'No credit is available right now.',
    };
  }

  async quote(userId: string, offerId: string, amountCents: number): Promise<QuoteResponse> {
    const ctx = await this.context(userId);
    const offer = ctx.eligible.find((o) => o.offerId === offerId);
    if (!offer) throw new BadRequestException(ctx.reasonIfNone ?? 'This offer is not available to you');
    const cap = offerCapacity(offer, ctx.affordableCents);
    if (amountCents < offer.minAmountCents) throw new BadRequestException(`Minimum amount for this offer is R${offer.minAmountCents / 100}`);
    if (amountCents > cap) throw new BadRequestException(`You can borrow up to R${(cap / 100).toFixed(2)} from this offer`);
    const q = quoteLoan(amountCents, offer);
    const now = new Date();
    return {
      principalCents: q.principalCents,
      financedCents: q.financedCents,
      monthlyInstallmentCents: q.monthlyInstallmentCents,
      totalRepayableCents: q.totalRepayableCents,
      costOfCreditCents: q.costOfCreditCents,
      schedule: q.schedule.map((i) => ({ seq: i.seq, amountCents: i.amountCents, dueDate: (offer.repaymentDays ? addDays(now, offer.repaymentDays) : addMonths(now, i.seq)).toISOString() })),
    };
  }
}
