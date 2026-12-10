import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, lt, ne, SQL, sql } from 'drizzle-orm';
import { InjectDb } from '../common/db.module';
import { Db } from '../db/client';
import { cardTransactions, installments, lenderOrgs, loanOffers, loans, repayments, users } from '../db/schema';
import { agreements, applicationEvents } from '../personal-loans/settlement.schema';
import { Accounts, LedgerService } from '../common/ledger.service';
import { SettingsService } from '../common/settings.service';
import { PAYMENT_GATEWAY } from '../integrations/integrations.module';
import type { PaymentGateway } from '../integrations/payments';
import { paginated, pageParams } from '../common/pagination';
import { isSimulationEnabled } from '../integrations/simulation';

type LoanRow = typeof loans.$inferSelect & {
  lender: { name: string };
  offer: { name: string };
  installments: (typeof installments.$inferSelect)[];
  repayments?: { lenderShareCents: number }[];
  user?: { id: string; firstName: string; lastName: string; email: string | null };
};

export function presentLoan(l: LoanRow, withSchedule = false) {
  const { lender, offer, installments: inst, repayments: paid, ...rest } = l;
  const sorted = [...inst].sort((a, b) => a.seq - b.seq);
  return {
    ...rest,
    lenderName: lender.name,
    offerName: offer.name,
    lenderRepaidCents: paid?.reduce((sum, r) => sum + r.lenderShareCents, 0) ?? 0,
    nextDue: sorted.find((i) => i.status !== 'PAID') ?? null,
    ...(withSchedule ? { installments: sorted } : {}),
  };
}

const loanWith = {
  lender: { columns: { name: true } },
  offer: { columns: { name: true } },
  installments: true,
  repayments: { columns: { lenderShareCents: true } },
} as const;

@Injectable()
export class LoansService {
  private readonly logger = new Logger(LoansService.name);
  constructor(
    @InjectDb() private db: Db,
    private ledger: LedgerService,
    private settings: SettingsService,
    @Inject(PAYMENT_GATEWAY) private gateway: PaymentGateway,
  ) {}

  async listForUser(userId: string) {
    const rows = await this.db.query.loans.findMany({ where: eq(loans.userId, userId), with: loanWith, orderBy: desc(loans.createdAt) });
    return rows.map((l) => presentLoan(l));
  }

  async getForUser(userId: string, loanId: string) {
    const l = await this.db.query.loans.findFirst({ where: and(eq(loans.id, loanId), eq(loans.userId, userId)), with: loanWith });
    if (!l) throw new NotFoundException('Loan not found');
    return presentLoan(l, true);
  }

  async page(filter: { userId?: string; lenderId?: string; status?: string; product?: string }, q: { page?: any; pageSize?: any }) {
    const { page, pageSize, offset } = pageParams(q);
    const where: SQL[] = [];
    if (filter.userId) where.push(eq(loans.userId, filter.userId));
    if (filter.lenderId) where.push(eq(loans.lenderId, filter.lenderId));
    if (filter.status) where.push(eq(loans.status, filter.status as any));
    if (filter.product) where.push(inArray(loans.offerId, this.db.select({ id: loanOffers.id }).from(loanOffers).where(sql`${loanOffers.productType} = ${filter.product}`)));
    const cond = where.length ? and(...where) : undefined;
    const [rows, [{ total }]] = await Promise.all([
      this.db.query.loans.findMany({
        where: cond,
        with: { ...loanWith, user: { columns: { id: true, firstName: true, lastName: true, email: true } } },
        orderBy: desc(loans.createdAt),
        limit: pageSize,
        offset,
      }),
      this.db.select({ total: count() }).from(loans).where(cond),
    ]);
    return paginated(rows.map((l) => presentLoan(l)), total, page, pageSize);
  }

  async transactions(userId: string, q: { page?: any }) {
    const { page, pageSize, offset } = pageParams(q);
    const [rows, [{ total }]] = await Promise.all([
      this.db.query.cardTransactions.findMany({
        where: eq(cardTransactions.userId, userId),
        orderBy: desc(cardTransactions.createdAt),
        limit: pageSize,
        offset,
        with: { loans: { columns: { id: true, principalCents: true }, with: { lender: { columns: { name: true } } } } },
      }),
      this.db.select({ total: count() }).from(cardTransactions).where(eq(cardTransactions.userId, userId)),
    ]);
    const items = rows.map((t) => ({ ...t, loans: t.loans.map((l) => ({ id: l.id, principalCents: l.principalCents, lenderName: l.lender.name })) }));
    return paginated(items, total, page, pageSize);
  }

  /** Mock wallet top-up. Production: redirect to the pay-in gateway and credit on its signed webhook. */
  async topUp(userId: string, amountCents: number) {
    if (!isSimulationEnabled()) throw new ForbiddenException('Direct top-ups are disabled; use the payment page');
    const pay = await this.gateway.collect({ amountCents, reference: `TOPUP-${userId}`, payerUserId: userId });
    if (!pay.success) throw new BadRequestException('Payment failed');
    const result = await this.db.transaction(async (tx) => {
      const [u] = await tx
        .update(users)
        .set({ walletBalanceCents: sql`${users.walletBalanceCents} + ${amountCents}` })
        .where(eq(users.id, userId))
        .returning({ walletBalanceCents: users.walletBalanceCents });
      await this.ledger.post(tx, { type: 'wallet_topup', refType: 'payment', refId: pay.providerRef }, [
        { account: Accounts.bank, amountCents },
        { account: Accounts.consumerWallet(userId), amountCents: -amountCents },
      ]);
      return u;
    });
    await this.collectWalletArrearsOnCredit(userId);
    return result;
  }

  /** Repays a loan from the consumer's wallet, oldest installment first. */
  async repay(userId: string, loanId: string, requestedCents: number, method = 'WALLET', idempotencyKey?: string, arrearsAt?: Date) {
    if (!Number.isSafeInteger(requestedCents) || requestedCents < 1) throw new BadRequestException('Enter a valid repayment amount.');
    const s = await this.settings.get();
    await this.db.transaction(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
      const [loan] = await tx.select().from(loans).where(and(eq(loans.id, loanId), eq(loans.userId, userId))).for('update');
      if (!loan) throw new NotFoundException('Loan not found');
      if (!user || user.status !== 'ACTIVE') throw new ForbiddenException('An active account is required.');
      if (idempotencyKey) {
        const [existing] = await tx.select().from(repayments).where(and(eq(repayments.loanId, loanId), eq(repayments.idempotencyKey, idempotencyKey)));
        if (existing) {
          if (existing.requestedCents !== requestedCents) throw new ConflictException('This payment reference was used for a different amount.');
          return;
        }
      }
      if (arrearsAt && !['ACTIVE','IN_ARREARS'].includes(loan.status)) return;
      if (loan.status === 'SETTLED') throw new BadRequestException('This loan is already settled');
      let open = await tx
        .select()
        .from(installments)
        .where(and(eq(installments.loanId, loanId), ne(installments.status, 'PAID')))
        .orderBy(asc(installments.seq));
      let amount = Math.min(requestedCents, loan.outstandingCents);
      if (arrearsAt) {
        const { rows:[mandate] }=await tx.execute<{terms:Array<{id:string;amount_cents:number;due_date:string}>}>(sql`SELECT terms
          FROM wallet_repayment_mandates WHERE loan_id=${loanId} AND revoked_at IS NULL
          AND notice_delivered_at IS NOT NULL AND notice_delivered_at<${arrearsAt.toISOString()} FOR UPDATE`);
        if (!mandate) return;
        open=open.filter(i=>i.dueDate<arrearsAt && mandate.terms.some(t=>t.id===i.id&&t.amount_cents===i.amountCents&&Date.parse(t.due_date)===i.dueDate.valueOf()));
        amount=Math.min(amount,user.walletBalanceCents,open.reduce((sum,i)=>sum+Math.max(i.amountCents-i.paidCents,0),0));
        if (amount<=0) return;
      }
      if (user.walletBalanceCents < amount) throw new BadRequestException('Not enough money in your wallet. Top up first.');
      let left = amount;
      for (const i of open) {
        if (left <= 0) break;
        const pay = Math.min(left, i.amountCents - i.paidCents);
        left -= pay;
        const paid = i.paidCents + pay;
        await tx
          .update(installments)
          .set({ paidCents: paid, status: paid >= i.amountCents ? 'PAID' : i.status })
          .where(eq(installments.id, i.id));
      }

      const platformShare = Math.floor((amount * s.platformShareBps) / 10_000);
      const lenderShare = amount - platformShare;
      const outstanding = loan.outstandingCents - amount;
      const [{ overdue }] = await tx
        .select({ overdue: count() })
        .from(installments)
        .where(and(eq(installments.loanId, loanId), eq(installments.status, 'OVERDUE')));

      await tx
        .update(loans)
        .set({
          outstandingCents: outstanding,
          status: outstanding <= 0 ? 'SETTLED' : overdue > 0 ? loan.status : loan.status === 'IN_ARREARS' ? 'ACTIVE' : loan.status,
          settledAt: outstanding <= 0 ? new Date() : null,
        })
        .where(eq(loans.id, loanId));
      await tx.update(users).set({ walletBalanceCents: sql`${users.walletBalanceCents} - ${amount}` }).where(eq(users.id, userId));
      await tx.update(lenderOrgs).set({ availableCents: sql`${lenderOrgs.availableCents} + ${lenderShare}` }).where(eq(lenderOrgs.id, loan.lenderId));
      const [r] = await tx
        .insert(repayments)
        .values({ loanId, amountCents: amount, lenderShareCents: lenderShare, platformShareCents: platformShare, method, idempotencyKey, requestedCents })
        .returning({ id: repayments.id });
      const [agreement] = await tx.select().from(agreements).where(eq(agreements.loanId, loanId));
      if (agreement) {
        await tx.insert(applicationEvents).values({
          applicationId: agreement.applicationId,
          actorId: userId,
          status: 'DISBURSED',
          message: outstanding <= 0 ? 'Loan repaid in full from the wallet.' : 'A wallet repayment was received and applied to the loan.',
        });
      }
      if (outstanding<=0) await tx.execute(sql`INSERT INTO activity_notifications(user_id,event_key,application_id,title,body,path,cta,owner)
        VALUES(${userId},${'loan-settled:'+loanId},${agreement?.applicationId??null},'Congratulations, your loan is paid off',
          'Your loan balance is fully settled. Open your loan to view your final repayment and explore available options.',
          ${'/app/loans/'+loanId},'View settled loan','Borrower') ON CONFLICT DO NOTHING`);
      await this.ledger.post(tx, { type: 'loan_repayment', refType: 'repayment', refId: r.id }, [
        { account: Accounts.consumerWallet(userId), amountCents: amount },
        { account: Accounts.lenderFunds(loan.lenderId), amountCents: -lenderShare },
        { account: Accounts.platformRevenue, amountCents: -platformShare },
      ]);
    });
    return this.getForUser(userId, loanId);
  }

  /** Marks missed installments overdue and flags loans in arrears (runs daily, or on demand by admin). */
  async runArrears(now = new Date()) {
    return this.db.transaction(async (tx) => {
      const overdue = await tx
        .update(installments)
        .set({ status: 'OVERDUE' })
        .where(and(eq(installments.status, 'DUE'), lt(installments.dueDate, now)))
        .returning({ loanId: installments.loanId });
      const loanIds = [...new Set(overdue.map((o) => o.loanId))];
      let flagged = 0;
      if (loanIds.length) {
        const r = await tx
          .update(loans)
          .set({ status: 'IN_ARREARS' })
          .where(and(inArray(loans.id, loanIds), eq(loans.status, 'ACTIVE')))
          .returning({ id: loans.id });
        flagged = r.length;
      }
      // 90+ days overdue => default (reported to lender; collections/bureau listing handled off-platform).
      const cutoff = new Date(now.getTime() - 90 * 86_400_000);
      const defaulted = await tx
        .select({ loanId: installments.loanId })
        .from(installments)
        .where(and(eq(installments.status, 'OVERDUE'), lt(installments.dueDate, cutoff)));
      if (defaulted.length) {
        await tx
          .update(loans)
          .set({ status: 'DEFAULTED' })
          .where(and(inArray(loans.id, [...new Set(defaulted.map((d) => d.loanId))]), eq(loans.status, 'IN_ARREARS')));
      }
      return { overdueInstallments: overdue.length, loansInArrears: flagged };
    });
  }

  async recoverWalletArrears(now=new Date(), scope?: { loanId: string; lenderOwnerId?: string }){
    const candidates=await this.db.execute<{id:string;user_id:string}>(sql`SELECT l.id,l.user_id FROM loans l
      JOIN users u ON u.id=l.user_id JOIN wallet_repayment_mandates m ON m.loan_id=l.id
      WHERE l.status IN ('ACTIVE','IN_ARREARS')
      AND ${scope ? sql`l.id=${scope.loanId}` : sql`true`}
      AND ${scope?.lenderOwnerId ? sql`EXISTS (SELECT 1 FROM lender_orgs o WHERE o.id=l.lender_id
        AND o.owner_user_id=${scope.lenderOwnerId} AND o.accreditation_status='ACCREDITED')` : sql`true`}
      AND u.status='ACTIVE' AND u.wallet_balance_cents>0 AND m.revoked_at IS NULL
      AND m.notice_delivered_at<${now.toISOString()} AND EXISTS(
        SELECT 1 FROM installments i
        JOIN jsonb_to_recordset(m.terms) AS authorised(id text, amount_cents integer, due_date timestamptz)
          ON authorised.id=i.id AND authorised.amount_cents=i.amount_cents AND authorised.due_date=i.due_date
        WHERE i.loan_id=l.id AND i.status<>'PAID' AND i.paid_cents<i.amount_cents AND i.due_date<${now.toISOString()})
      ORDER BY (SELECT min(i.due_date) FROM installments i WHERE i.loan_id=l.id AND i.paid_cents<i.amount_cents),l.id LIMIT 50`);
    let attempted=0, skipped=0;
    for (const loan of candidates.rows) {
      try { await this.repay(loan.user_id,loan.id,2147483647,'AUTO_WALLET',undefined,now); attempted++; }
      catch (error) {
        if (error instanceof ForbiddenException || error instanceof NotFoundException) { skipped++; continue; }
        throw error;
      }
    }
    return {attempted,skipped};
  }

  /** Apply a newly settled wallet credit immediately to overdue instalments covered by an active borrower mandate. */
  async collectWalletArrearsOnCredit(userId: string) {
    try {
      const candidates = await this.db.execute<{ id: string }>(sql`SELECT l.id FROM loans l
        JOIN wallet_repayment_mandates m ON m.loan_id=l.id
        WHERE l.user_id=${userId} AND l.status IN ('ACTIVE','IN_ARREARS')
        AND m.revoked_at IS NULL AND m.notice_delivered_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM installments i
          JOIN jsonb_to_recordset(m.terms) AS authorised(id text, amount_cents integer, due_date timestamptz)
            ON authorised.id=i.id AND authorised.amount_cents=i.amount_cents AND authorised.due_date=i.due_date
          WHERE i.loan_id=l.id AND i.status<>'PAID' AND i.paid_cents<i.amount_cents AND i.due_date<now())
        ORDER BY (SELECT min(i.due_date) FROM installments i WHERE i.loan_id=l.id AND i.paid_cents<i.amount_cents),l.id LIMIT 50`);
      for (const row of candidates.rows) await this.recoverWalletArrears(new Date(), { loanId: row.id });
    } catch (error) {
      // The credit is already committed. Keep it safe and let the scheduled recovery job retry.
      this.logger.error(`Immediate arrears collection could not complete for credited wallet ${userId}`, error instanceof Error ? error.stack : undefined);
    }
  }

  /** Sum of repayments received by a lender (for lender stats). */
  async lenderRepaid(lenderId: string) {
    const [r] = await this.db
      .select({ total: sql<string>`coalesce(sum(${repayments.lenderShareCents}), 0)` })
      .from(repayments)
      .innerJoin(loans, eq(repayments.loanId, loans.id))
      .where(eq(loans.lenderId, lenderId));
    return Number(r.total);
  }
}

