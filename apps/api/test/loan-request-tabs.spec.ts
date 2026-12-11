import 'reflect-metadata';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { LOAN_REQUEST_STATUS_FILTERS } from '@xtra/shared';
import { listLoanRequestPage } from '../src/personal-loans/loan-request-list';

const pg = new PGlite();
const db = drizzle(pg);
const borrowerId = 'borrower-1';
const listPage = (tab: Parameters<typeof listLoanRequestPage>[2], page: number) => listLoanRequestPage(db, borrowerId, tab, page);
const statuses = Object.values(LOAN_REQUEST_STATUS_FILTERS).flat();

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE personal_loan_applications (
      id text PRIMARY KEY, user_id text, status text, amount_cents int DEFAULT 100000,
      term_months int DEFAULT 3, purpose text DEFAULT 'Example', created_at timestamptz
    );
    CREATE TABLE loans (id text PRIMARY KEY, user_id text, status text);
    CREATE TABLE personal_agreements (application_id text PRIMARY KEY, loan_id text);
    INSERT INTO personal_loan_applications (id, user_id, status, created_at)
      SELECT 'request-' || lpad(n::text, 2, '0'), 'borrower-1', 'SUBMITTED', '2025-01-01'::date + n
      FROM generate_series(1, 38) AS n;
    INSERT INTO personal_loan_applications (id, user_id, status, created_at) VALUES
      ('active', 'borrower-1', 'DISBURSED', '2025-03-01'),
      ('settled', 'borrower-1', 'DISBURSED', '2025-03-02'),
      ('unlinked', 'borrower-1', 'DISBURSED', '2025-03-03'),
      ('cancelled', 'borrower-1', 'CANCELLED', '2025-03-04'),
      ('other', 'borrower-2', 'DECLINED', '2025-04-01');
    INSERT INTO loans VALUES ('loan-1','borrower-1','IN_ARREARS'), ('loan-2','borrower-1','SETTLED');
    INSERT INTO personal_agreements VALUES ('active','loan-1'), ('settled','loan-2');
  `);
  for (const [i, status] of statuses.entries()) {
    await pg.query(
      'INSERT INTO personal_loan_applications (id, user_id, status, created_at) VALUES ($1,$2,$3,$4)',
      [status, borrowerId, status, new Date(Date.UTC(2025, 4, i + 1))],
    );
  }
});
afterAll(async () => { await pg.close(); });

it('returns only the newest ten, regardless of status', async () => {
  const recent = await listPage('recent', 0);
  expect(recent.items.map(item => item.status)).toEqual([...statuses].reverse());
  expect(recent.hasNextPage).toBe(false);
});

it('filters the full history before paging and isolates borrowers', async () => {
  for (const [tab, expected] of Object.entries(LOAN_REQUEST_STATUS_FILTERS)) {
    const result = await listPage(tab as keyof typeof LOAN_REQUEST_STATUS_FILTERS, 0);
    expect(new Set(result.items.map(item => item.status))).toEqual(new Set(expected));
    expect(result.items.some(item => item.id === 'other')).toBe(false);
  }
  const pages = await Promise.all([0, 1, 2].map(page => listPage('all', page)));
  expect(pages.map(page => page.hasNextPage)).toEqual([true, true, false]);
  const ids = pages.flatMap(page => page.items.map(item => item.id));
  expect(ids).toHaveLength(52);
  expect(new Set(ids).size).toBe(52);
  expect(ids.at(-1)).toBe('request-01');
  expect(ids).not.toContain('other');
});

it('separates funded outstanding loans from settled or unlinked requests', async () => {
  const active = await listPage('active', 0);
  const closed = await listPage('closed', 0);
  expect(active.items.map(item => item.id)).toEqual(['active']);
  expect(closed.items.map(item => item.id)).toEqual(['cancelled', 'settled']);
});
