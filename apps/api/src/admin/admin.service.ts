import { REQUIRED_DOCUMENTS } from '@xtra/shared';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, arrayContains, count, desc, eq, gte, ilike, or, sql, SQL } from 'drizzle-orm';
import { InjectDb } from '../common/db.module';
import { Db } from '../db/client';
import {
  accreditationDocuments,
  affiliateProfiles,
  auditLogs,
  cardTransactions,
  cards,
  commissions,
  kycProfiles,
  lenderFunding,
  lenderOrgs,
  loanOffers,
  loans,
  payouts,
  users,
  ledgerEntries, ledgerJournals, personalLoanApplications,
} from '../db/schema';
import { AuditService } from '../common/audit.service';
import { Accounts, LedgerService } from '../common/ledger.service';
import { paginated, pageParams, sanitizeUser } from '../common/pagination';
import type { AuthUser } from '../common/auth';
import { CommissionService } from '../affiliate/commission.service';
import { LenderService, presentDoc } from '../lender/lender.service';
import { LoansService, presentLoan } from '../consumer/loans.service';
import { AuthService } from '../auth/auth.service';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { lenderSupportSessions } from '../db/schema';

const num = (v: unknown) => Number(v ?? 0);
const userCols = { columns: { id: true, firstName: true, lastName: true, email: true, status: true } } as const;

@Injectable()
export class AdminService {
  constructor(
    @InjectDb() private db: Db,
    private audit: AuditService,
    private ledger: LedgerService,
    private commissions: CommissionService,
    private lenders: LenderService,
    private loans: LoansService,
    private auth: AuthService,
  ) {}

  async stats() {
    const since7 = new Date(Date.now() - 7 * 86_400_000);
    const since30 = new Date(Date.now() - 30 * 86_400_000);
    const [u] = await this.db
      .select({
        total: count(),
        consumers: sql`count(*) filter (where 'CONSUMER' = any(${users.roles}))`,
        lenders: sql`count(*) filter (where 'LENDER' = any(${users.roles}))`,
        affiliates: sql`count(*) filter (where 'AFFILIATE' = any(${users.roles}))`,
        new7: sql`count(*) filter (where ${users.createdAt} >= ${since7.toISOString()})`,
      })
      .from(users);
    const [[kyc], [lp], [fp], [pp], [cp]] = await Promise.all([
      this.db.select({ n: count() }).from(kycProfiles).where(eq(kycProfiles.status, 'PENDING')),
      this.db.select({ n: count() }).from(lenderOrgs).where(sql`${lenderOrgs.accreditationStatus} in ('SUBMITTED','UNDER_REVIEW')`),
      this.db.select({ n: count() }).from(lenderFunding).where(eq(lenderFunding.status, 'PENDING')),
      this.db.select({ n: count() }).from(payouts).where(eq(payouts.status, 'REQUESTED')),
      this.db.select({ n: count() }).from(commissions).where(eq(commissions.status, 'PENDING')),
    ]);
    const [l] = await this.db
      .select({
        active: sql`count(*) filter (where ${loans.status} = 'ACTIVE')`,
        arrears: sql`count(*) filter (where ${loans.status} = 'IN_ARREARS')`,
        outstanding: sql`coalesce(sum(${loans.outstandingCents}) filter (where ${loans.status} <> 'SETTLED'), 0)`,
        advanced: sql`coalesce(sum(${loans.principalCents}), 0)`,
      })
      .from(loans);
    const [t] = await this.db
      .select({
        n: sql`count(*) filter (where ${cardTransactions.status} = 'APPROVED')`,
        volume: sql`coalesce(sum(${cardTransactions.amountCents}) filter (where ${cardTransactions.status} = 'APPROVED'), 0)`,
        credit: sql`coalesce(sum(${cardTransactions.fromCreditCents}) filter (where ${cardTransactions.status} = 'APPROVED'), 0)`,
        declined: sql`count(*) filter (where ${cardTransactions.status} = 'DECLINED')`,
        all: count(),
      })
      .from(cardTransactions)
      .where(gte(cardTransactions.createdAt, since30));
    const [liq] = await this.db.select({ total: sql`coalesce(sum(${lenderOrgs.availableCents}), 0)` }).from(lenderOrgs);
    const daily = await this.db.execute<{ date: string; wallet: string; credit: string }>(sql`
      select to_char(d::date, 'YYYY-MM-DD') as date,
             coalesce(sum(t.from_wallet_cents), 0) as wallet,
             coalesce(sum(t.from_credit_cents), 0) as credit
      from generate_series(current_date - interval '29 days', current_date, interval '1 day') d
      left join card_transactions t on t.created_at::date = d::date and t.status = 'APPROVED'
      group by d order by d`);
    const revenue = -(await this.ledger.balance(Accounts.platformRevenue));
    const [applications] = await this.db.select({ n: count() }).from(personalLoanApplications);

    return {
      users: { total: u.total, consumers: num(u.consumers), lenders: num(u.lenders), affiliates: num(u.affiliates), newLast7Days: num(u.new7) },
      kycPending: kyc.n,
      lendersPendingReview: lp.n,
      fundingPending: fp.n,
      payoutsPending: pp.n,
      commissionsPending: cp.n,
      loans: { active: num(l.active), inArrears: num(l.arrears), outstandingCents: num(l.outstanding), advancedCents: num(l.advanced) },
      transactions: {
        last30DaysCount: num(t.n),
        last30DaysVolumeCents: num(t.volume),
        last30DaysCreditCents: num(t.credit),
        declineRate: t.all ? num(t.declined) / t.all : 0,
      },
      lenderLiquidityCents: num(liq.total),
      platformRevenueCents: revenue,
      personalApplications: applications.n,
      dailyVolume: daily.rows.map((r) => ({ date: r.date, walletCents: num(r.wallet), creditCents: num(r.credit) })),
    };
  }

  async users(q: { q?: string; role?: string; page?: string; pageSize?: string }) {
    const { page, pageSize, offset } = pageParams(q);
    const where: SQL[] = [];
    if (q.q) {
      const like = `%${q.q.trim()}%`;
      where.push(or(ilike(users.email, like), ilike(users.firstName, like), ilike(users.lastName, like), ilike(users.phone, like))!);
    }
    if (q.role) where.push(arrayContains(users.roles, [q.role as any]));
    const cond = where.length ? and(...where) : undefined;
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({ user: users, kycStatus: sql<string>`coalesce(${kycProfiles.status}::text, 'NOT_STARTED')` })
        .from(users)
        .leftJoin(kycProfiles, eq(kycProfiles.userId, users.id))
        .where(cond)
        .orderBy(desc(users.createdAt))
        .limit(pageSize)
        .offset(offset),
      this.db.select({ total: count() }).from(users).where(cond),
    ]);
    return paginated(rows.map((r) => ({ ...sanitizeUser(r.user), kycStatus: r.kycStatus })), total, page, pageSize);
  }

  async user(id: string) {
    const u = await this.db.query.users.findFirst({ where: eq(users.id, id), with: { kyc: true, lender: true, affiliate: true } });
    if (!u) throw new NotFoundException();
    const [userLoans, txs, userCards] = await Promise.all([
      this.db.query.loans.findMany({
        where: eq(loans.userId, id),
        with: { lender: { columns: { name: true } }, offer: { columns: { name: true } }, installments: true },
        orderBy: desc(loans.createdAt),
      }),
      this.db.query.cardTransactions.findMany({ where: eq(cardTransactions.userId, id), orderBy: desc(cardTransactions.createdAt), limit: 50 }),
      this.db.query.cards.findMany({ where: eq(cards.userId, id) }),
    ]);
    const { kyc, lender, affiliate, ...rest } = sanitizeUser(u);
    return {
      ...rest,
      kyc: kyc ?? null,
      lender: lender ?? null,
      affiliate: affiliate ?? null,
      loans: userLoans.map((l) => presentLoan(l)),
      transactions: txs,
      cards: userCards.map(({ processorRef: _p, ...c }) => c),
    };
  }

  async setUserStatus(actor: AuthUser, id: string, status: 'ACTIVE' | 'SUSPENDED') {
    if (id === actor.id) throw new BadRequestException('You cannot change your own status');
    const [u] = await this.db.update(users).set({ status }).where(eq(users.id, id)).returning();
    if (!u) throw new NotFoundException();
    if (status === 'SUSPENDED') {
      await this.auth.revokeAll(id);
      await this.db.update(cards).set({ status: 'FROZEN' }).where(and(eq(cards.userId, id), eq(cards.status, 'ACTIVE')));
    }
    await this.audit.log(actor, `user.${status.toLowerCase()}`, 'user', id);
    return sanitizeUser(u);
  }

  async resetUserPassword(actor: AuthUser, id: string, password: string) {
    if (id === actor.id) throw new BadRequestException('Use your own sign-in security settings to change your password');
    if (Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('Password must be at most 72 UTF-8 bytes');
    const passwordHash = await bcrypt.hash(password, 12);
    return this.db.transaction(async tx => {
      const [user] = await tx.select({ id: users.id, roles: users.roles }).from(users).where(eq(users.id, id)).for('update');
      if (!user) throw new NotFoundException();
      if (user.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
        throw new ForbiddenException('Only a super admin can reset a staff password.');
      }
      await tx.update(users).set({ passwordHash }).where(eq(users.id, id));
      await this.auth.revokeAll(id, tx);
      await this.audit.log(actor, 'user.password_reset_by_admin', 'user', id, { sessionsRevoked: true }, tx);
      return { ok: true, sessionsRevoked: true };
    });
  }

  async setUserRoles(actor: AuthUser, id: string, roles: string[]) {
    if (id === actor.id && !roles.includes('SUPER_ADMIN')) throw new BadRequestException('You cannot remove your own super-admin role');
    const [u] = await this.db.update(users).set({ roles: roles as any }).where(eq(users.id, id)).returning();
    if (!u) throw new NotFoundException();
    if (roles.includes('AFFILIATE')) {
      await this.db.insert(affiliateProfiles).values({ userId: id }).onConflictDoNothing({ target: affiliateProfiles.userId });
    }
    await this.auth.revokeAll(id);
    await this.audit.log(actor, 'user.roles_changed', 'user', id, { roles });
    return sanitizeUser(u);
  }

  kycQueue(status = 'PENDING') {
    return this.db.query.kycProfiles.findMany({
      where: eq(kycProfiles.status, status as any),
      with: { user: userCols },
      orderBy: desc(kycProfiles.updatedAt),
      limit: 200,
    });
  }

  async createLenderSupportSession(actor: AuthUser, lenderId: string) {
    if (!actor.sessionId) throw new BadRequestException('Sign in again before opening lender support mode.');
    const lender = await this.db.query.lenderOrgs.findFirst({ where: eq(lenderOrgs.id, lenderId), with: { owner: true } });
    if (!lender || lender.accreditationStatus !== 'ACCREDITED' || lender.owner.status !== 'ACTIVE' || !lender.owner.roles.includes('LENDER')) throw new BadRequestException('Only an active accredited lender account can be opened.');
    const code = randomBytes(32).toString('base64url');
    await this.db.insert(lenderSupportSessions).values({ codeHash: createHash('sha256').update(code).digest('hex'), adminUserId: actor.id, adminSessionId: actor.sessionId, lenderUserId: lender.ownerUserId, expiresAt: new Date(Date.now() + 60_000) });
    await this.audit.log(actor, 'admin.lender_support_started', 'lender', lenderId, { lenderUserId: lender.ownerUserId, oneTimeHandoff: true });
    return { code, lenderName: lender.name, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  }

  lendersList(status?: string) {
    return this.db.query.lenderOrgs.findMany({
      where: status ? eq(lenderOrgs.accreditationStatus, status as any) : undefined,
      with: { owner: userCols },
      orderBy: desc(lenderOrgs.updatedAt),
    });
  }

  async lender(id: string) {
    const l = await this.db.query.lenderOrgs.findFirst({
      where: eq(lenderOrgs.id, id),
      with: { documents: true, offers: true, funding: { orderBy: desc(lenderFunding.createdAt), limit: 50 }, owner: userCols },
    });
    if (!l) throw new NotFoundException();
    return { ...l, documents: l.documents.map((d) => ({ ...presentDoc(d,l.name), url: `/admin/lenders/${id}/documents/${d.id}/file` })), stats: await this.lenders.stats(id) };
  }

  async correctLenderCompanyDetails(actor: AuthUser, id: string, input: { name: string; registrationNumber: string }) {
    if (!actor.roles.includes('SUPER_ADMIN') || actor.supportSessionId) throw new ForbiddenException();
    const name = input.name.trim().replace(/\s+/g, ' ');
    const registrationNumber = input.registrationNumber.trim().replace(/\s+/g, '');
    if (name.length < 2 || name.length > 160 || registrationNumber.length < 6 || registrationNumber.length > 32)
      throw new BadRequestException('Enter the legal company name and registration number from the official company record.');
    return this.db.transaction(async tx => {
      const [current] = await tx.select({id:lenderOrgs.id,name:lenderOrgs.name,registrationNumber:lenderOrgs.registrationNumber})
        .from(lenderOrgs).where(eq(lenderOrgs.id,id)).for('update');
      if (!current) throw new NotFoundException('Lender not found.');
      const [updated] = await tx.update(lenderOrgs).set({name,registrationNumber}).where(eq(lenderOrgs.id,id)).returning();
      await this.audit.log(actor,'lender.company_details_corrected','lender',id,
        {before:{name:current.name,registrationNumber:current.registrationNumber},after:{name,registrationNumber},source:'official company record'},tx);
      return updated;
    });
  }

  async reviewLender(actor: AuthUser, id: string, status: string, notes?: string) {
    const allowed = ['UNDER_REVIEW', 'ACCREDITED', 'REJECTED', 'SUSPENDED'];
    if (!allowed.includes(status)) throw new BadRequestException('Invalid status');
    return this.db.transaction(async (tx) => {
      const [l] = await tx.select().from(lenderOrgs).where(eq(lenderOrgs.id, id)).for('update');
      if (!l) throw new NotFoundException();
      if (status === 'ACCREDITED') {
        if (l.agencyOnboarding) throw new BadRequestException('Lender-led signing does not enable Credit Mall funding. This provider-led route must remain inactive.');
        if (l.assistedAccreditation && !l.accreditationFeePaid) throw new BadRequestException('The assisted accreditation fee has not been paid');
        if (!l.ncrNumber) throw new BadRequestException('Capture the lender NCR registration number before accrediting');
        const managed = await tx.execute(sql`SELECT claimed_at FROM lender_onboarding_invites WHERE lender_id=${id} ORDER BY created_at DESC LIMIT 1`);
        if (managed.rows.length) {
          if (!managed.rows[0].claimed_at) throw new BadRequestException('The lender must activate their account before accreditation.');
          const documents = await tx.select({ type: accreditationDocuments.type, status: accreditationDocuments.status })
            .from(accreditationDocuments).where(eq(accreditationDocuments.lenderId, id))
            .orderBy(desc(accreditationDocuments.createdAt), desc(accreditationDocuments.id));
          if (REQUIRED_DOCUMENTS.some(type => documents.find(document => document.type === type)?.status !== 'ACCEPTED')) throw new BadRequestException('Accept every required accreditation document before approving this lender.');
        }
      }
      if ((status === 'REJECTED' || status === 'SUSPENDED') && !notes) throw new BadRequestException('Notes are required');
      const [updated] = await tx
        .update(lenderOrgs)
        .set({
          accreditationStatus: status as any,
          reviewNotes: notes ?? l.reviewNotes,
          accreditedAt: status === 'ACCREDITED' ? l.accreditedAt ?? new Date() : l.accreditedAt,
        })
        .where(eq(lenderOrgs.id, id))
        .returning();
      if (status === 'ACCREDITED') {
        await this.commissions.award(tx, { sourceUserId: l.ownerUserId, type: 'LENDER_ACCREDITED', eventId: l.id });
      }
      await this.audit.log(actor, `lender.${status.toLowerCase()}`, 'lender', id, { notes }, tx);
      return updated;
    });
  }

  /** Lets back-office staff capture the NCR number while helping an assisted lender. */
  async setLenderNcr(actor: AuthUser, id: string, ncrNumber: string) {
    const [l] = await this.db.update(lenderOrgs).set({ ncrNumber }).where(eq(lenderOrgs.id, id)).returning();
    if (!l) throw new NotFoundException();
    await this.audit.log(actor, 'lender.ncr_captured', 'lender', id, { ncrNumber });
    return l;
  }

  async reviewDocument(actor: AuthUser, lenderId: string, docId: string, status: 'ACCEPTED' | 'REJECTED', comment?: string) {
    if (status === 'REJECTED' && !comment?.trim()) throw new BadRequestException('A comment is required when rejecting a document');
    const [d] = await this.db
      .update(accreditationDocuments)
      .set({ status, reviewComment: comment?.trim() || null })
      .where(and(eq(accreditationDocuments.id, docId), eq(accreditationDocuments.lenderId, lenderId)))
      .returning();
    if (!d) throw new NotFoundException();
    await this.audit.log(actor, `document.${status.toLowerCase()}`, 'document', docId, { lenderId, comment: comment?.trim() || undefined });
    return presentDoc(d);
  }

  funding(status?: string) {
    return this.db.query.lenderFunding.findMany({
      where: status ? eq(lenderFunding.status, status as any) : undefined,
      with: { lender: { columns: { id: true, name: true } } },
      orderBy: desc(lenderFunding.createdAt),
      limit: 200,
    });
  }

  offers() {
    return this.db.query.loanOffers.findMany({ with: { lender: { columns: { id: true, name: true } } }, orderBy: desc(loanOffers.createdAt) });
  }

  async setOfferActive(actor: AuthUser, id: string, active: boolean, suspended?: boolean) {
    if (active && suspended) throw new BadRequestException('A suspended offer cannot be active.');
    if (active) {
      const offer = await this.db.query.loanOffers.findFirst({ where: eq(loanOffers.id, id) });
      if (offer) await this.lenders.checkOfferActivation(offer.lenderId, offer.productType);
    }
    const [o] = await this.db.update(loanOffers).set({ active, suspended: active ? false : suspended }).where(eq(loanOffers.id, id)).returning();
    if (!o) throw new NotFoundException();
    await this.audit.log(actor, active ? 'offer.enabled' : o.suspended ? 'offer.suspended' : 'offer.disabled', 'offer', id);
    return o;
  }

  async setWelcomeFallback(actor: AuthUser, id: string, enabled: boolean) {
    return this.db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('xtra-welcome-fallback'))`);
      const [offer] = await tx.select().from(loanOffers).where(eq(loanOffers.id, id)).for('update');
      if (!offer) throw new NotFoundException('Offer not found');
      if (enabled) {
        const funding = await tx.execute(sql`
          SELECT 1 FROM lender_capacity c JOIN lender_orgs l ON l.id = c.lender_id
          WHERE c.lender_id = ${offer.lenderId} AND l.accreditation_status = 'ACCREDITED'
            AND LEAST(c.bnpl_limit - c.bnpl_committed, c.bnpl_customer_limit, l.available_cents) >= ${offer.maxAmountPerUserCents}
        `);
        if (!offer.active || !offer.welcomeOnly || offer.maxAmountPerUserCents > 50000 || !funding.rows.length)
          throw new BadRequestException('Choose an active Welcome BNPL offer of R500 or less with funds allocated.');
        const [other] = await tx.select({ id: loanOffers.id }).from(loanOffers).where(eq(loanOffers.welcomeFallback, true));
        if (other && other.id !== id) throw new BadRequestException('Remove the current platform fallback first.');
      } else if (!offer.welcomeFallback) {
        return offer;
      }
      const [saved] = await tx.update(loanOffers).set({ welcomeFallback: enabled, ...(enabled ? {} : { active: false }) })
        .where(eq(loanOffers.id, id)).returning();
      await this.audit.log(actor, enabled ? 'welcome.fallback_enabled' : 'welcome.fallback_removed', 'offer', id, {}, tx);
      return saved;
    });
  }

  async transactions(q: { page?: string; status?: string; userId?: string }) {
    const { page, pageSize, offset } = pageParams(q);
    const where: SQL[] = [];
    if (q.status) where.push(eq(cardTransactions.status, q.status as any));
    if (q.userId) where.push(eq(cardTransactions.userId, q.userId));
    const cond = where.length ? and(...where) : undefined;
    const [rows, [{ total }]] = await Promise.all([
      this.db.query.cardTransactions.findMany({ where: cond, with: { user: userCols }, orderBy: desc(cardTransactions.createdAt), limit: pageSize, offset }),
      this.db.select({ total: count() }).from(cardTransactions).where(cond),
    ]);
    return paginated(rows, total, page, pageSize);
  }

  commissionsList(status?: string) {
    return this.db.query.commissions.findMany({
      where: status ? eq(commissions.status, status as any) : undefined,
      with: { affiliate: userCols },
      orderBy: desc(commissions.createdAt),
      limit: 200,
    });
  }

  payoutsList(status?: string) {
    return this.db.query.payouts.findMany({
      where: status ? eq(payouts.status, status as any) : undefined,
      with: { affiliate: userCols },
      orderBy: desc(payouts.createdAt),
      limit: 200,
    });
  }

  async auditLog(q: { page?: string }) {
    const { page, pageSize, offset } = pageParams({ ...q, pageSize: 50 });
    const [rows, [{ total }]] = await Promise.all([
      this.db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(pageSize).offset(offset),
      this.db.select({ total: count() }).from(auditLogs),
    ]);
    return paginated(rows, total, page, pageSize);
  }

  async ledgerCheck() {
    return { trialBalanceCents: await this.ledger.trialBalance(), balanced: (await this.ledger.trialBalance()) === 0 };
  }
  async revenueDetails() {
    const [revenueCents, trialBalanceCents, entries] = await Promise.all([
      this.ledger.balance(Accounts.platformRevenue), this.ledger.trialBalance(),
      this.db.select({ id: ledgerEntries.id, amountCents: ledgerEntries.amountCents, type: ledgerJournals.type, reference: ledgerJournals.refId, memo: ledgerJournals.memo, createdAt: ledgerJournals.createdAt }).from(ledgerEntries).innerJoin(ledgerJournals, eq(ledgerEntries.journalId, ledgerJournals.id)).where(eq(ledgerEntries.account, Accounts.platformRevenue)).orderBy(desc(ledgerJournals.createdAt)).limit(100),
    ]);
    return { revenueCents: -revenueCents, trialBalanceCents, balanced: trialBalanceCents === 0, entries: entries.map(e => ({ ...e, amountCents: -e.amountCents })) };
  }

  async managementAccounts(from: string, through: string) {
    const start = new Date(from + 'T00:00:00+02:00');
    const end = new Date(through + 'T00:00:00+02:00');
    end.setUTCDate(end.getUTCDate() + 1);
    const { rows } = await this.db.execute<{
      category: string; account: string; journal_type: string;
      opening: string; debits: string; credits: string;
    }>(sql`
      SELECT split_part(e.account, ':', 1) AS category,
        split_part(e.account, ':', 2) AS account,
        CASE WHEN split_part(e.account, ':', 1) IN ('income','expense') THEN j.type ELSE '' END AS journal_type,
        coalesce(sum(e.amount_cents) FILTER (WHERE j.created_at < ${start.toISOString()}),0)::text AS opening,
        coalesce(sum(e.amount_cents) FILTER (WHERE j.created_at >= ${start.toISOString()} AND e.amount_cents > 0),0)::text AS debits,
        coalesce(-sum(e.amount_cents) FILTER (WHERE j.created_at >= ${start.toISOString()} AND e.amount_cents < 0),0)::text AS credits
      FROM ledger_entries e JOIN ledger_journals j ON j.id=e.journal_id
      WHERE j.created_at < ${end.toISOString()}
      GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`);
    const lines = rows.map(({ category, account, journal_type, opening, debits, credits }) => ({
      category, account, journalType: journal_type,
      openingCents: Number(opening), debitCents: Number(debits), creditCents: Number(credits),
      closingCents: Number(opening) + Number(debits) - Number(credits),
    }));
    return {
      from, through, currency: 'ZAR',
      recordedRevenueCents: lines.filter(line => line.category === 'income').reduce((sum, line) => sum + line.creditCents - line.debitCents, 0),
      recordedExpensesCents: lines.filter(line => line.category === 'expense').reduce((sum, line) => sum + line.debitCents - line.creditCents, 0),
      trialBalanceCents: lines.reduce((sum, line) => sum + line.closingCents, 0),
      lines,
    };
  }

  loansPage(q: { page?: string; status?: string; lenderId?: string; userId?: string }) {
    return this.loans.page({ status: q.status, lenderId: q.lenderId, userId: q.userId }, q);
  }
}
