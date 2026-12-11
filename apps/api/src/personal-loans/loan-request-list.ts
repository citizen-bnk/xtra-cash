import { and, desc, eq, exists, inArray, ne, or } from 'drizzle-orm';
import { LOAN_REQUEST_PAGE_SIZE, LOAN_REQUEST_STATUS_FILTERS, RECENT_LOAN_REQUEST_LIMIT, type LoanRequestTab } from '@xtra/shared';
import type { Db } from '../db/client';
import { loans, personalLoanApplications } from '../db/schema';
import { agreements } from './settlement.schema';

export async function listLoanRequestPage(db: Pick<Db, 'select'>, userId: string, tab: LoanRequestTab, page: number) {
  const a = personalLoanApplications;
  const settled = (isSettled: boolean) => exists(db.select({ id: loans.id }).from(agreements)
    .innerJoin(loans, eq(loans.id, agreements.loanId))
    .where(and(eq(agreements.applicationId, a.id), eq(loans.userId, userId),
      isSettled ? eq(loans.status, 'SETTLED') : ne(loans.status, 'SETTLED'))));

  const statusFilter = tab === 'active' ? and(eq(a.status, 'DISBURSED'), settled(false))
    : tab === 'closed' ? or(eq(a.status, 'CANCELLED'), and(eq(a.status, 'DISBURSED'), settled(true)))
    : tab === 'recent' || tab === 'all' ? undefined
    : inArray(a.status, LOAN_REQUEST_STATUS_FILTERS[tab]);

  const recent = tab === 'recent';
  const size = recent ? RECENT_LOAN_REQUEST_LIMIT : LOAN_REQUEST_PAGE_SIZE;
  const rows = await db.select({ id: a.id, status: a.status, amountCents: a.amountCents,
    termMonths: a.termMonths, purpose: a.purpose, createdAt: a.createdAt }).from(a)
    .where(and(eq(a.userId, userId), statusFilter))
    .orderBy(desc(a.createdAt), desc(a.id))
    .limit(recent ? size : size + 1)
    .offset(page * size);
  return { items: rows.slice(0, size), hasNextPage: !recent && rows.length > size };
}
