import type { PersonalLoanApplication } from './types';

type LoanRequestStatus = PersonalLoanApplication['status'];

export const LOAN_REQUEST_TABS = [
  { id: 'recent', label: 'Recent', description: 'Your 10 newest requests, across all statuses.' },
  { id: 'in-progress', label: 'In progress', description: 'Requests being reviewed, awaiting your reply or with offers to consider.' },
  { id: 'accepted', label: 'Accepted', description: 'Accepted offers that have not yet been funded.' },
  { id: 'active', label: 'Active', description: 'Funded loans that have not been settled.' },
  { id: 'rejected', label: 'Rejected', description: 'Requests that were declined.' },
  { id: 'closed', label: 'Closed', description: 'Cancelled requests and settled loans.' },
  { id: 'funding-failed', label: 'Funding failed', description: 'Requests whose funding did not go through.' },
  { id: 'all', label: 'All', description: 'Your complete request history, newest first.' },
] as const;

export type LoanRequestTab = typeof LOAN_REQUEST_TABS[number]['id'];
export type LoanRequestSummary = Pick<PersonalLoanApplication, 'id' | 'status' | 'amountCents' | 'termMonths' | 'purpose' | 'createdAt'>;
export type LoanRequestPage = { items: LoanRequestSummary[]; hasNextPage: boolean };

export const LOAN_REQUEST_STATUS_FILTERS: Record<Exclude<LoanRequestTab, 'recent' | 'all' | 'active' | 'closed'>, LoanRequestStatus[]> = {
  'in-progress': ['SUBMITTED', 'REFERRED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'OFFERS_AVAILABLE', 'OFFERED'],
  accepted: ['ACCEPTED', 'FUNDING_PENDING'],
  rejected: ['DECLINED'],
  'funding-failed': ['FUNDING_FAILED'],
};

export const RECENT_LOAN_REQUEST_LIMIT = 10;
export const LOAN_REQUEST_PAGE_SIZE = 20;
