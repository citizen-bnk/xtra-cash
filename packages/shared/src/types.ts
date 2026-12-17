import type {
  AccreditationStatus,
  CardStatus,
  CommissionStatus,
  CommissionType,
  DocumentType,
  EmploymentStatus,
  FundingStatus,
  FundingType,
  InstallmentStatus,
  KycStatus,
  LoanStatus,
  PayoutStatus,
  Role,
  TxChannel,
  TxStatus,
} from './enums';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse extends Tokens {
  user: User;
}

/** A one-click demo account shown on the sign-in pages when demo mode is on. */
export interface DemoPersona {
  key: string;
  /** Which site signs in with it: the shopper/lender/affiliate web app or the back office. */
  app: 'web' | 'admin';
  group: string;
  title: string;
  description: string;
}

export interface User {
  profileComplete?: boolean;
  id: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  roles: Role[];
  status: 'ACTIVE' | 'SUSPENDED';
  referralCode: string;
  createdAt: string;
}

export interface KycProfile {
  idNumber: string;
  dateOfBirth: string;
  province: string;
  employmentStatus: EmploymentStatus;
  employerName: string | null;
  monthlyIncomeCents: number;
  monthlyExpensesCents: number;
  creditScore: number | null;
  status: KycStatus;
  rejectionReason: string | null;
  verifiedAt: string | null;
}

export interface Me extends User {
  kyc: KycProfile | null;
  walletBalanceCents: number;
  lender: LenderOrg | null;
  affiliate: AffiliateSummary | null;
  supportSession?: { adminEmail: string | null } | null;
}

export interface OfferCriteria {
  minMonthlyIncomeCents: number;
  minCreditScore: number;
  minAge: number;
  maxAge: number;
  employmentStatuses: EmploymentStatus[];
  provinces: string[];
}

export interface LoanOffer extends OfferCriteria {
  applicationId?: string | null;
  welcomeFallback?: boolean;
  suspended?: boolean;
  welcomeOnly?: boolean;
  incomeMultiple?: number;
  locationTarget?: LocationTarget | null;
  productType?: 'BNPL' | 'PERSONAL';
  id: string;
  lenderId: string;
  name: string;
  description: string | null;
  active: boolean;
  monthlyInterestRateBps: number;
  termMonths: number;
  repaymentDays?: number | null;
  initiationFeeCents: number;
  monthlyServiceFeeCents: number;
  minAmountCents: number;
  maxAmountPerUserCents: number;
  createdAt: string;
  lender?: { id: string; name: string };
}

export interface LocationTarget { latitude: number; longitude: number; radiusMeters: number; label: string; placeId?: string; }
export interface NearbyCampaign { id: string; title: string; message: string; place: string; radiusMeters: number; offerId: string; productType: string; minAmountCents: number; maxAmountCents: number; termMonths: number; }

export interface PersonalLoanInput {
  amountCents: number;
  termMonths: number;
  /** One-off short-term repayment due 1, 7 or 30 days after funding. */
  repaymentDays?: number | null;
  purpose: string;
  monthlyIncomeCents: number;
  monthlyExpensesCents: number;
  consent: boolean;
  idempotencyKey: string;
  offerId?: string;
  routingConsent?:boolean;
  latitude?:number;
  longitude?:number;
  vaultValidationId?: string;
}

export interface PersonalLoanMatch {
  offerId: string; lenderName: string; offerName: string; termMonths: number; repaymentDays?: number | null;
  monthlyInstallmentCents: number; totalRepayableCents: number; costOfCreditCents: number;
}
export interface PersonalLoanApplication extends PersonalLoanInput {
  accessMode?: 'SELECTED_LENDER' | 'SHARED_VIEW' | 'OPEN_POOL';
  id: string; userId: string; status: 'SUBMITTED' | 'REFERRED' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'OFFERS_AVAILABLE' | 'OFFERED' | 'ACCEPTED' | 'FUNDING_PENDING' | 'DISBURSED' | 'FUNDING_FAILED' | 'DECLINED' | 'CANCELLED'; createdAt: string;
  reviewNotes?: string | null;
  lenderId: string | null; firstName?: string; lastName?: string;
}
export interface PersonalVerification {
  status: 'NOT_STARTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  identityType?: 'ID' | 'PASSPORT'; maskedIdentity?: string; mobile?: string;
  reason?: string | null; userId?: string; firstName?: string; lastName?: string;
  address?: string; createdAt?: string;
}
export interface ApplicantVaultStatus {
  eligible: boolean;
  eligibilityBasis: 'PROBATION_COMPLETE' | 'FAST_TRACK_EVIDENCE' | 'PROBATION';
  probation: { days: number; startedAt: string; endsAt: string; complete: boolean; daysRemaining: number };
  fastTrack: { ready: boolean; required: { key: string; label: string; supplied: boolean; status: string }[]; optional?: { key: string; label: string; supplied: boolean; status: string }[] };
  pillars: {
    id: { status: string; confidenceBps: number };
    risk: { status: string; score: number | null; confidenceBps: number };
    income: { status: string; trueDisposableIncomeCents: number | null; confidenceBps: number };
    fraud: { status: string; score: number | null; homeBase: { sampleCount: number; confidenceBps: number; addressConsistent: boolean | null } };
  };
  locationMonitoring: { enabled: boolean; consentAt: string | null };
  documents: { id: string; type: string; originalName: string; status: string; processingNote: string | null; extracted?: { summary: string; fields: Record<string, string | number | null | string[]>; confidenceBps: number; reviewRequired: boolean; portrait?: { detected: boolean; saved: boolean; verification: 'UNVERIFIED' } } | null; createdAt: string; observedFrom: string | null; observedTo: string | null }[];
}
export interface OfferAssistantResponse {
  advertisingArea?: { query: string; radiusMeters: number } | null;
  id: string; message: string; draft: import('./client').OfferInput | null;
  model: string; source?: 'ai' | 'guided-fallback'; monthlyOriginationTargetCents?: number | null; eligibleConsumers?: number; totalConsumers?: number;
  example?: { principalCents: number; monthlyInstallmentCents: number; totalRepayableCents: number; costOfCreditCents: number; lenderRevenueCents: number };
}

export interface MatchedOffer {
  offerId: string;
  offerName: string;
  lenderId: string;
  lenderName: string;
  monthlyInterestRateBps: number;
  termMonths: number;
  initiationFeeCents: number;
  monthlyServiceFeeCents: number;
  /** How much this offer can advance right now (per-user cap, lender liquidity and affordability). */
  availableCents: number;
  /** Portion of the combined spending power allocated to this offer after affordability and lender-capacity limits. */
  spendableCents?: number;
  /** Illustrative quote for R1 000 (or the offer's available amount if smaller). */
  exampleQuote: { principalCents: number; monthlyInstallmentCents: number; totalRepayableCents: number } | null;
}

export interface XtraBalance {
  /** Cleared cash in the wallet. Kept as walletCents for existing consumers. */
  walletCents: number;
  /** All wallet funds, including deposits awaiting reconciliation. */
  walletBalanceCents?: number;
  /** Cash that is cleared and spendable from the wallet. */
  availableBalanceCents?: number;
  /** Customer top-ups not yet reconciled by XTRA-CASH. Not spendable. */
  pendingWalletCents?: number;
  creditCents: number;
  /** wallet + credit — the total purchasing power at the point of payment */
  xtraBalanceCents: number;
  /** Spending power plus deposits still pending reconciliation. Informational total only. */
  balanceCents?: number;
  affordableInstallmentCents: number;
  offers: MatchedOffer[];
  reasonIfNone: string | null;
}

export interface Card {
  id: string;
  maskedPan: string;
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  status: CardStatus;
  kind: 'VIRTUAL' | 'PHYSICAL';
  createdAt: string;
}

export interface Transaction {
  id: string;
  cardId: string;
  userId: string;
  merchantName: string;
  merchantCategory: string | null;
  channel: TxChannel;
  amountCents: number;
  fromWalletCents: number;
  fromCreditCents: number;
  status: TxStatus;
  declineReason: string | null;
  createdAt: string;
  loans?: Pick<Loan, 'id' | 'principalCents' | 'lenderName'>[];
  user?: Pick<User, 'id' | 'firstName' | 'lastName' | 'email'>;
}

export interface Installment {
  id: string;
  seq: number;
  dueDate: string;
  amountCents: number;
  paidCents: number;
  status: InstallmentStatus;
}

export interface Loan {
  lenderRepaidCents?: number;
  id: string;
  userId: string;
  offerId: string;
  lenderId: string;
  lenderName: string;
  offerName: string;
  transactionId: string | null;
  principalCents: number;
  monthlyInterestRateBps: number;
  termMonths: number;
  initiationFeeCents: number;
  monthlyServiceFeeCents: number;
  totalRepayableCents: number;
  outstandingCents: number;
  status: LoanStatus;
  createdAt: string;
  nextDue?: Installment | null;
  installments?: Installment[];
  user?: Pick<User, 'id' | 'firstName' | 'lastName' | 'email'>;
}

export interface LenderDocument {
  id: string;
  version?: number;
  type: DocumentType;
  fileName: string;
  url: string;
  status: 'UPLOADED' | 'ACCEPTED' | 'REJECTED';
  reviewComment?: string | null;
  analysisStatus?: 'AWAITING_PROVIDER' | 'PROCESSING' | 'COMPLETE' | 'FAILED';
  analysisNote?: string | null;
  extracted?: { summary: string; fields: Record<string, string | number | null | string[]>; confidenceBps: number; reviewRequired: boolean } | null;
  createdAt: string;
}

export interface LenderOrg {
  agencyOnboarding?: boolean;
  id: string;
  ownerUserId: string;
  name: string;
  tradingName: string | null;
  registrationNumber: string | null;
  ncrNumber: string | null;
  contactEmail: string;
  contactPhone: string;
  accreditationStatus: AccreditationStatus;
  assistedAccreditation: boolean;
  accreditationFeeCents: number;
  accreditationFeePaid: boolean;
  reviewNotes: string | null;
  accreditedAt: string | null;
  availableCents: number;
  totalLoadedCents: number;
  createdAt: string;
  documents?: LenderDocument[];
  profileCompletion?: {
    personal: { completed: number; total: number; percent: number };
    lender: { completed: number; total: number; percent: number };
    affiliate?: { completed: number; total: number; percent: number } | null;
    overallPercent: number;
  };
}

export interface LenderFunding {
  id: string;
  lenderId: string;
  type: FundingType;
  amountCents: number;
  reference: string;
  status: FundingStatus;
  createdAt: string;
  lender?: { id: string; name: string };
}

export interface LenderStats {
  availableCents: number;
  totalLoadedCents: number;
  outstandingCents: number;
  activeLoans: number;
  loansInArrears: number;
  totalAdvancedCents: number;
  totalRepaidCents: number;
  activeOffers: number;
}

export type LendingProduct = 'BNPL' | 'PERSONAL' | 'BUSINESS' | 'OTHER';
export interface LendingPerformance {
  product: LendingProduct;
  fundedLoans: number;
  activeLoans: number;
  outstandingCents: number;
  advancedCents: number;
  netReceivedCents: number;
  realizedReturnCents: number;
  projectedNetReturnCents: number;
  /** Read-only estimates in millionths of one rand; ledger balances remain integer cents. */
  estimatedAccruedMicros: number;
  estimatedDailyMicros: number;
}
export interface LenderPerformance extends LenderStats {
  asOf: string;
  pendingApplications: number;
  models: LendingPerformance[];
  totals: Omit<LendingPerformance, 'product'>;
}

export interface AffiliateSummary {
  commissionBalanceCents: number;
  lifetimeEarnedCents: number;
  pendingCents: number;
  referrals: number;
  bankName: string | null;
  bankAccountNumber: string | null;
}

export interface Referral {
  id: string;
  firstName: string;
  lastName: string;
  roles: Role[];
  kycStatus: KycStatus;
  createdAt: string;
}

export interface Commission {
  id: string;
  affiliateId: string;
  sourceUserId: string | null;
  type: CommissionType;
  amountCents: number;
  status: CommissionStatus;
  description: string;
  createdAt: string;
  affiliate?: Pick<User, 'id' | 'firstName' | 'lastName' | 'email'>;
}

export interface Payout {
  id: string;
  affiliateId: string;
  amountCents: number;
  status: PayoutStatus;
  bankName: string;
  bankAccountNumber: string;
  reference: string | null;
  createdAt: string;
  affiliate?: Pick<User, 'id' | 'firstName' | 'lastName' | 'email'>;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminStats {
  personalApplications?: number;
  users: { total: number; consumers: number; lenders: number; affiliates: number; newLast7Days: number };
  kycPending: number;
  lendersPendingReview: number;
  fundingPending: number;
  payoutsPending: number;
  commissionsPending: number;
  loans: { active: number; inArrears: number; outstandingCents: number; advancedCents: number };
  transactions: { last30DaysCount: number; last30DaysVolumeCents: number; last30DaysCreditCents: number; declineRate: number };
  lenderLiquidityCents: number;
  platformRevenueCents: number;
  dailyVolume: { date: string; walletCents: number; creditCents: number }[];
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  meta: unknown;
  createdAt: string;
}

export interface PlatformSettings {
  applicantProbationDays: number;
  affordabilityRatioBps: number;
  maxRateBps: number;
  maxMonthlyServiceFeeCents: number;
  platformShareBps: number;
  assistedAccreditationFeeCents: number;
  commissionConsumerActivationCents: number;
  commissionLenderAccreditedCents: number;
  commissionLoanOriginationBps: number;
  minPayoutCents: number;
  platformBankDetails: string;
}

export interface QuoteResponse {
  principalCents: number;
  financedCents: number;
  monthlyInstallmentCents: number;
  totalRepayableCents: number;
  costOfCreditCents: number;
  schedule: { seq: number; amountCents: number; dueDate: string }[];
}
