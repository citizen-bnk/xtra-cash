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

/** Display-only customer journey. Status comes from the API, never inferred from a signature. */
const customerLoanJourney = {
  SUBMITTED: { progress: 15, message: 'Your request has been submitted for lender review.' },
  REFERRED: { progress: 25, message: 'Your request has been referred for lender review.' },
  UNDER_REVIEW: { progress: 50, message: 'Your request is with the lending team.' },
  ACTION_REQUIRED: { progress: 50, message: 'The lender needs more information before continuing.' },
  OFFERS_AVAILABLE: { progress: 65, message: 'Offers are available. Review and compare your options.' },
  OFFERED: { progress: 75, message: 'A lender has made an offer. Review the repayment terms and agreement before accepting.' },
  ACCEPTED: { progress: 90, message: 'Your agreement has been accepted. Funding must still be confirmed.' },
  FUNDING_PENDING: { progress: 90, message: 'Funding is being arranged. Funds are not yet available.' },
  DISBURSED: { progress: 100, message: 'Funds have been released. Review the payment destination and repayment schedule.' },
  FUNDING_FAILED: { progress: 0, message: 'Funding did not go through. Contact support for the next step.' },
  DECLINED: { progress: 0, message: 'This request was declined. Review the lender’s note or contact support.' },
  CANCELLED: { progress: 0, message: 'This request has been cancelled.' },
} satisfies Record<LoanRequestStatus, { progress: number; message: string }>;

export function describeLoanRequest(status: LoanRequestStatus) {
  return customerLoanJourney[status] ?? { progress: 0, message: 'Review your request for the latest update.' };
}
