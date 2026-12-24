import type { PersonalLoanApplication } from "./types";
export interface MoneyConfiguration {
  enabled: boolean;
  agreementsEnabled: boolean;
  missing: string[];
  provider: string;
  currency: string;
}
export interface MoneyMovement {
  id: string;
  kind: "FUNDING" | "WITHDRAWAL";
  amountCents: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  failureCode: string | null;
  providerReference: string | null;
  userId: string;
  attempts: number;
}
export interface PersonalSettlement {
  depositReference?: string;
  externalPayment?: null | { depositReference: string; amountCents: number; note: string | null; confirmedAt: string; route?: "WALLET_DEPOSIT" | "DIRECT_BANK" | "PLATFORM_BANK"; bankReference?: string | null; paidAt?: string | null };
  sharedReadOnly?:boolean;
  humanReviewPending?:boolean;
  application: PersonalLoanApplication;
  documents: {
    id: string;
    type: string;
    originalName: string;
    status: string;
    processingNote: string | null;
    createdAt: string;
    reviews: { status: string; comment: string; createdAt: string }[];
  }[];
  agreement: null | {
    id: string;
    content: string;
    digest: string;
    status: string;
    expiresAt: string;
    acceptedAt: string | null;
    approvedBy: string;
    lenderSignatureRequired?: boolean;
    lenderSignedAt?: string | null;
    loanId: string | null;
    terms: {
      principalCents: number;
      monthlyInstallmentCents: number;
      totalRepayableCents: number;
      termMonths: number;
      repaymentDays?: number | null;
    };
  };
  timeline: {
    id: string;
    status: string;
    message: string;
    createdAt: string;
  }[];
  funding: MoneyMovement[];
  configuration: MoneyConfiguration;
}
export interface WalletState {
  availableCents: number;
  heldCents: number;
  configuration: MoneyConfiguration;
  beneficiaries: {
    id: string;
    bankCode: string;
    last4: string;
    status: string;
    verifiedAt: string | null;
    channel?: string;
  }[];
  movements: MoneyMovement[];
}

/** An external payment record is not evidence that the wallet was credited. */
export function describeFundingDestination(route: NonNullable<PersonalSettlement['externalPayment']>['route']) {
  if (route === 'WALLET_DEPOSIT') return { title: 'Money is in your wallet', wallet: true };
  if (route === 'DIRECT_BANK' || route === 'PLATFORM_BANK') return { title: 'Payment to your bank recorded', wallet: false };
  return { title: 'Loan payment recorded', wallet: false };
}
