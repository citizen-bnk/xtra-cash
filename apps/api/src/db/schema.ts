/**
 * XTRA-CASH data model (Drizzle ORM / PostgreSQL).
 * All money is integer cents (ZAR). Interest rates are monthly basis points.
 */
import { randomUUID } from 'crypto';
import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/** Raw file bytes (Postgres bytea). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

const id = () => text('id').primaryKey().$defaultFn(() => randomUUID());
const createdAt = () => timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const roleEnum = pgEnum('role', ['CONSUMER', 'LENDER', 'AFFILIATE', 'ADMIN', 'SUPER_ADMIN', 'SALES_REP']);
export const userStatusEnum = pgEnum('user_status', ['ACTIVE', 'SUSPENDED']);
export const kycStatusEnum = pgEnum('kyc_status', ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED']);
export const employmentEnum = pgEnum('employment_status', [
  'EMPLOYED_FULL_TIME',
  'EMPLOYED_PART_TIME',
  'SELF_EMPLOYED',
  'INFORMAL_TRADER',
  'GIG_WORKER',
  'UNEMPLOYED',
  'STUDENT',
  'PENSIONER',
]);
export const accreditationEnum = pgEnum('accreditation_status', ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACCREDITED', 'REJECTED', 'SUSPENDED']);
export const documentTypeEnum = pgEnum('document_type', [
  'NCR_CERTIFICATE',
  'CIPC_REGISTRATION',
  'CIPC_DIRECTOR_RECORD',
  'TAX_CLEARANCE',
  'BANK_CONFIRMATION',
  'DIRECTOR_ID',
  'FICA_PROOF_OF_ADDRESS',
  'PROVIDER_INTAKE',
  'FUNDS_FLOW_REVIEW',
]);
export const documentStatusEnum = pgEnum('document_status', ['UPLOADED', 'ACCEPTED', 'REJECTED']);
export const fundingTypeEnum = pgEnum('funding_type', ['LOAD', 'WITHDRAWAL']);
export const fundingStatusEnum = pgEnum('funding_status', ['PENDING', 'CONFIRMED', 'REJECTED']);
export const cardStatusEnum = pgEnum('card_status', ['ACTIVE', 'FROZEN', 'CANCELLED']);
export const cardKindEnum = pgEnum('card_kind', ['VIRTUAL', 'PHYSICAL']);
export const txStatusEnum = pgEnum('tx_status', ['APPROVED', 'DECLINED', 'REVERSED']);
export const txChannelEnum = pgEnum('tx_channel', ['ONLINE', 'IN_STORE', 'MARKETPLACE']);
export const loanStatusEnum = pgEnum('loan_status', ['ACTIVE', 'IN_ARREARS', 'SETTLED', 'DEFAULTED']);
export const installmentStatusEnum = pgEnum('installment_status', ['DUE', 'PAID', 'OVERDUE']);
export const commissionTypeEnum = pgEnum('commission_type', ['CONSUMER_ACTIVATION', 'LENDER_ACCREDITED', 'LOAN_ORIGINATION']);
export const commissionStatusEnum = pgEnum('commission_status', ['PENDING', 'APPROVED', 'PAID', 'REJECTED']);
export const payoutStatusEnum = pgEnum('payout_status', ['REQUESTED', 'PAID', 'REJECTED']);

// ---------------------------------------------------------------- users & auth
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').unique(),
    phone: text('phone').unique(),
    /** Canonical residential address shared by customer and lender identities. */
    address: text('address'),
    passwordHash: text('password_hash'),
    identityType: text('identity_type').$type<'ID' | 'PASSPORT'>(),
    identityEncrypted: text('identity_encrypted'),
    identityHash: text('identity_hash').unique(),
    profileComplete: boolean('profile_complete').notNull().default(true),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    roles: roleEnum('roles').array().notNull(),
    status: userStatusEnum('status').notNull().default('ACTIVE'),
    referralCode: text('referral_code').notNull().unique(),
    referredById: text('referred_by_id'),
    walletAccountNumber: text('wallet_account_number').notNull().unique().default(sql`'XCW' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))`),
    walletBalanceCents: integer('wallet_balance_cents').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [index('users_referred_by_idx').on(t.referredById)],
);

export const refreshTokens = pgTable('refresh_tokens', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
  createdAt: createdAt(),
  authenticatedAt: ts('authenticated_at').notNull().defaultNow(),
  replacementEncrypted: text('replacement_encrypted'),
});

/** Short-lived, auditable admin support access into an accredited lender account. */
export const lenderSupportSessions = pgTable('lender_support_sessions', {
  id: text('id').primaryKey().$defaultFn(() => randomUUID()),
  codeHash: text('code_hash').notNull().unique(),
  adminUserId: text('admin_user_id').notNull().references(() => users.id),
  adminSessionId: text('admin_session_id').notNull().references(() => refreshTokens.id),
  lenderUserId: text('lender_user_id').notNull().references(() => users.id),
  expiresAt: ts('expires_at').notNull(),
  redeemedAt: ts('redeemed_at'),
  revokedAt: ts('revoked_at'),
  createdAt: createdAt(),
});

export const passkeys = pgTable('passkeys', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  publicKey: text('public_key').notNull(),
  counter: integer('counter').notNull().default(0),
  transports: jsonb('transports').$type<string[]>().notNull().default([]),
  rpId: text('rp_id').notNull(),
  name: text('name').notNull().default('My passkey'),
  createdAt: createdAt(),
  lastUsedAt: ts('last_used_at'),
});

export const serviceDrafts = pgTable('service_drafts', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  encrypted: text('encrypted').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const kycProfiles = pgTable(
  'kyc_profiles',
  {
    id: id(),
    userId: text('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
    idNumber: text('id_number').notNull().unique(),
    dateOfBirth: ts('date_of_birth').notNull(),
    province: text('province').notNull(),
    employmentStatus: employmentEnum('employment_status').notNull(),
    employerName: text('employer_name'),
    monthlyIncomeCents: integer('monthly_income_cents').notNull(),
    monthlyExpensesCents: integer('monthly_expenses_cents').notNull(),
    creditScore: integer('credit_score'),
    bureauReference: text('bureau_reference'),
    consentAt: ts('consent_at').notNull(),
    status: kycStatusEnum('status').notNull().default('PENDING'),
    rejectionReason: text('rejection_reason'),
    verifiedAt: ts('verified_at'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [index('kyc_status_idx').on(t.status)],
);

// ---------------------------------------------------------------- credit mall (lenders)
export const lenderOrgs = pgTable(
  'lender_orgs',
  {
    id: id(),
    ownerUserId: text('owner_user_id').notNull().unique().references(() => users.id),
    name: text('name').notNull(),
    tradingName: text('trading_name'),
    registrationNumber: text('registration_number'),
    ncrNumber: text('ncr_number'),
    contactEmail: text('contact_email').notNull(),
    contactPhone: text('contact_phone').notNull(),
    accreditationStatus: accreditationEnum('accreditation_status').notNull().default('DRAFT'),
    agencyOnboarding: boolean('agency_onboarding').notNull().default(false),
    assistedAccreditation: boolean('assisted_accreditation').notNull().default(false),
    accreditationFeeCents: integer('accreditation_fee_cents').notNull().default(0),
    accreditationFeePaid: boolean('accreditation_fee_paid').notNull().default(false),
    reviewNotes: text('review_notes'),
    accreditedAt: ts('accredited_at'),
    availableCents: integer('available_cents').notNull().default(0),
    totalLoadedCents: integer('total_loaded_cents').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [index('lender_accreditation_idx').on(t.accreditationStatus)],
);

export const accreditationDocuments = pgTable('accreditation_documents', {
  id: id(),
  lenderId: text('lender_id').notNull().references(() => lenderOrgs.id, { onDelete: 'cascade' }),
  type: documentTypeEnum('type').notNull(),
  fileName: text('file_name').notNull(),
  version: integer('version').notNull().default(1),
  storageKey: text('storage_key').notNull(),
  status: documentStatusEnum('status').notNull().default('UPLOADED'),
  reviewComment: text('review_comment'),
  analysisStatus: text('analysis_status').notNull().default('AWAITING_PROVIDER'),
  analysisAttempts: integer('analysis_attempts').notNull().default(0),
  analysisStartedAt: ts('analysis_started_at'),
  analysisProcessedAt: ts('analysis_processed_at'),
  analysisNote: text('analysis_note').notNull().default('Waiting for secure document processing.'),
  extracted: jsonb('extracted').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

export const lenderFunding = pgTable(
  'lender_funding',
  {
    id: id(),
    lenderId: text('lender_id').notNull().references(() => lenderOrgs.id),
    type: fundingTypeEnum('type').notNull(),
    amountCents: integer('amount_cents').notNull(),
    reference: text('reference').notNull().unique(),
    status: fundingStatusEnum('status').notNull().default('PENDING'),
    decidedById: text('decided_by_id'),
    decidedAt: ts('decided_at'),
    createdAt: createdAt(),
  },
  (t) => [index('funding_status_idx').on(t.status)],
);

export const loanOffers = pgTable(
  'loan_offers',
  {
    id: id(),
    lenderId: text('lender_id').notNull().references(() => lenderOrgs.id),
    name: text('name').notNull(),
    description: text('description'),
    locationTarget: jsonb('location_target').$type<import('@xtra/shared').LocationTarget | null>(),
    productType: text('product_type').$type<'BNPL' | 'PERSONAL'>().notNull().default('BNPL'),
    welcomeOnly: boolean('welcome_only').notNull().default(false),
    welcomeFallback: boolean('welcome_fallback').notNull().default(false),
    suspended: boolean('suspended').notNull().default(false),
    applicationId: text('application_id'),
    fundingMode: text('funding_mode').$type<'PLATFORM' | 'LENDER_DEPOSIT'>().notNull().default('PLATFORM'),
    incomeMultiple: integer('income_multiple').notNull().default(0),
    active: boolean('active').notNull().default(true),
    monthlyInterestRateBps: integer('monthly_interest_rate_bps').notNull(),
    termMonths: integer('term_months').notNull(),
    repaymentDays: integer('repayment_days'),
    initiationFeeCents: integer('initiation_fee_cents').notNull().default(0),
    monthlyServiceFeeCents: integer('monthly_service_fee_cents').notNull().default(0),
    minAmountCents: integer('min_amount_cents').notNull().default(10000),
    maxAmountPerUserCents: integer('max_amount_per_user_cents').notNull(),
    // Targeting criteria
    minMonthlyIncomeCents: integer('min_monthly_income_cents').notNull().default(0),
    minCreditScore: integer('min_credit_score').notNull().default(0),
    minAge: integer('min_age').notNull().default(18),
    maxAge: integer('max_age').notNull().default(75),
    employmentStatuses: employmentEnum('employment_statuses').array().notNull().default([]),
    provinces: text('provinces').array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (t) => [index('offers_lender_active_idx').on(t.lenderId, t.active)],
);

// ---------------------------------------------------------------- cards & transactions
export const personalVerifications = pgTable('personal_verifications', {
  id: id(), userId: text('user_id').notNull().unique().references(() => users.id),
  identityType: text('identity_type').$type<'ID' | 'PASSPORT'>().notNull(),
  identityNumber: text('identity_number').notNull(), mobile: text('mobile').notNull(),
  address: text('address').notNull(), identityFileKey: text('identity_file_key').notNull(),
  addressFileKey: text('address_file_key').notNull(),
  status: text('status').$type<'PENDING' | 'VERIFIED' | 'REJECTED'>().notNull().default('PENDING'),
  reason: text('reason'), reviewedById: text('reviewed_by_id').references(() => users.id),
  consentAt: ts('consent_at').notNull(), createdAt: createdAt(),
});

export const loginIdentities = pgTable('login_identities', {
  id: id(), userId: text('user_id').notNull().references(() => users.id),
  provider: text('provider').notNull(), subject: text('subject').notNull(), createdAt: createdAt(),
}, t => [uniqueIndex('login_provider_subject').on(t.provider, t.subject)]);
export const authChallenges = pgTable('auth_challenges', {
  id: id(), provider: text('provider').notNull(), secretHash: text('secret_hash').notNull().unique(),
  bindingHash: text('binding_hash').notNull(), payload: text('payload').notNull(),
  attempts: integer('attempts').notNull().default(0), expiresAt: ts('expires_at').notNull(),
  consumedAt: ts('consumed_at'), createdAt: createdAt(),
});

export const personalLoanApplications = pgTable('personal_loan_applications', {
  id: id(), userId: text('user_id').notNull().references(() => users.id),
  amountCents: integer('amount_cents').notNull(), termMonths: integer('term_months').notNull(), repaymentDays: integer('repayment_days'),
  purpose: text('purpose').notNull(), monthlyIncomeCents: integer('monthly_income_cents').notNull(),
  monthlyExpensesCents: integer('monthly_expenses_cents').notNull(),
  status: text('status').$type<'SUBMITTED' | 'REFERRED' | 'UNDER_REVIEW' | 'ACTION_REQUIRED' | 'OFFERS_AVAILABLE' | 'OFFERED' | 'ACCEPTED' | 'FUNDING_PENDING' | 'DISBURSED' | 'FUNDING_FAILED' | 'DECLINED' | 'CANCELLED'>().notNull().default('SUBMITTED'),
  reviewNotes: text('review_notes'), reviewedAt: ts('reviewed_at'),
  lenderId: text('lender_id').references(() => lenderOrgs.id), offerId: text('offer_id').references(() => loanOffers.id),
  vaultSnapshot: jsonb('vault_snapshot').$type<Record<string, unknown>>(),
  vaultValidationId: text('vault_validation_id'),
  idempotencyKey: text('idempotency_key').notNull(), consentAt: ts('consent_at').notNull(), createdAt: createdAt(),
}, (t) => [uniqueIndex('personal_application_idempotency').on(t.userId, t.idempotencyKey), index('personal_application_lender').on(t.lenderId), index('personal_application_user').on(t.userId)]);

export const vaultDocumentReviews = pgTable('vault_document_reviews', {
  id: id(), applicationId: text('application_id').notNull().references(() => personalLoanApplications.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }), documentId: text('document_id').notNull(),
  status: text('status').notNull(), comment: text('comment').notNull(), reviewerUserId: text('reviewer_user_id').notNull().references(() => users.id), createdAt: createdAt(),
}, (t) => [index('vault_document_review_app_doc_created').on(t.applicationId, t.documentId, t.createdAt)]);

export const offerAssistantGenerations = pgTable('offer_assistant_generations', {
  id: id(), lenderId: text('lender_id').notNull().references(() => lenderOrgs.id),
  model: text('model').notNull(), response: jsonb('response').notNull(),
  inputTokens: integer('input_tokens').notNull(), outputTokens: integer('output_tokens').notNull(), createdAt: createdAt(),
});

export const cards = pgTable('cards', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id),
  last4: text('last4').notNull(),
  maskedPan: text('masked_pan').notNull(),
  expiryMonth: integer('expiry_month').notNull(),
  expiryYear: integer('expiry_year').notNull(),
  status: cardStatusEnum('status').notNull().default('ACTIVE'),
  kind: cardKindEnum('kind').notNull().default('VIRTUAL'),
  processorRef: text('processor_ref').notNull().unique(),
  createdAt: createdAt(),
});

export const cardTransactions = pgTable(
  'card_transactions',
  {
    id: id(),
    cardId: text('card_id').notNull().references(() => cards.id),
    userId: text('user_id').notNull().references(() => users.id),
    merchantName: text('merchant_name').notNull(),
    merchantCategory: text('merchant_category'),
    channel: txChannelEnum('channel').notNull(),
    amountCents: integer('amount_cents').notNull(),
    fromWalletCents: integer('from_wallet_cents').notNull().default(0),
    fromCreditCents: integer('from_credit_cents').notNull().default(0),
    status: txStatusEnum('status').notNull(),
    declineReason: text('decline_reason'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    networkRef: text('network_ref'),
    createdAt: createdAt(),
  },
  (t) => [index('tx_user_created_idx').on(t.userId, t.createdAt), index('tx_created_idx').on(t.createdAt)],
);

// ---------------------------------------------------------------- loans
export const loans = pgTable(
  'loans',
  {
    id: id(),
    userId: text('user_id').notNull().references(() => users.id),
    offerId: text('offer_id').notNull().references(() => loanOffers.id),
    lenderId: text('lender_id').notNull().references(() => lenderOrgs.id),
    transactionId: text('transaction_id').references(() => cardTransactions.id),
    principalCents: integer('principal_cents').notNull(),
    monthlyInterestRateBps: integer('monthly_interest_rate_bps').notNull(),
    termMonths: integer('term_months').notNull(),
    initiationFeeCents: integer('initiation_fee_cents').notNull(),
    monthlyServiceFeeCents: integer('monthly_service_fee_cents').notNull(),
    repaymentDays: integer('repayment_days'),
    totalRepayableCents: integer('total_repayable_cents').notNull(),
    outstandingCents: integer('outstanding_cents').notNull(),
    status: loanStatusEnum('status').notNull().default('ACTIVE'),
    createdAt: createdAt(),
    settledAt: ts('settled_at'),
  },
  (t) => [index('loans_user_status_idx').on(t.userId, t.status), index('loans_lender_status_idx').on(t.lenderId, t.status)],
);

export const installments = pgTable(
  'installments',
  {
    id: id(),
    loanId: text('loan_id').notNull().references(() => loans.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    dueDate: ts('due_date').notNull(),
    amountCents: integer('amount_cents').notNull(),
    paidCents: integer('paid_cents').notNull().default(0),
    status: installmentStatusEnum('status').notNull().default('DUE'),
  },
  (t) => [uniqueIndex('installments_loan_seq_uq').on(t.loanId, t.seq), index('installments_status_due_idx').on(t.status, t.dueDate)],
);

export const repayments = pgTable('repayments', {
  idempotencyKey: text('idempotency_key'),
  requestedCents: integer('requested_cents'),
  id: id(),
  loanId: text('loan_id').notNull().references(() => loans.id),
  amountCents: integer('amount_cents').notNull(),
  lenderShareCents: integer('lender_share_cents').notNull(),
  platformShareCents: integer('platform_share_cents').notNull(),
  method: text('method').notNull(),
  createdAt: createdAt(),
}, t => [uniqueIndex('repayment_loan_request').on(t.loanId,t.idempotencyKey)]);

// ---------------------------------------------------------------- affiliates
export const affiliateProfiles = pgTable('affiliate_profiles', {
  id: id(),
  userId: text('user_id').notNull().unique().references(() => users.id),
  commissionBalanceCents: integer('commission_balance_cents').notNull().default(0),
  lifetimeEarnedCents: integer('lifetime_earned_cents').notNull().default(0),
  bankName: text('bank_name'),
  bankAccountNumber: text('bank_account_number'),
  createdAt: createdAt(),
});

export const commissions = pgTable(
  'commissions',
  {
    id: id(),
    affiliateId: text('affiliate_id').notNull().references(() => users.id),
    sourceUserId: text('source_user_id'),
    type: commissionTypeEnum('type').notNull(),
    amountCents: integer('amount_cents').notNull(),
    status: commissionStatusEnum('status').notNull().default('PENDING'),
    description: text('description').notNull(),
    /** Prevents paying the same event twice, e.g. "CONSUMER_ACTIVATION:<userId>" */
    dedupeKey: text('dedupe_key').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index('commissions_affiliate_status_idx').on(t.affiliateId, t.status)],
);

export const payouts = pgTable('payouts', {
  id: id(),
  affiliateId: text('affiliate_id').notNull().references(() => users.id),
  amountCents: integer('amount_cents').notNull(),
  status: payoutStatusEnum('status').notNull().default('REQUESTED'),
  bankName: text('bank_name').notNull(),
  bankAccountNumber: text('bank_account_number').notNull(),
  reference: text('reference'),
  createdAt: createdAt(),
  decidedAt: ts('decided_at'),
});

// ---------------------------------------------------------------- ledger, settings, audit
/** Double-entry ledger: every money movement writes a journal whose entries sum to zero. */
export const ledgerJournals = pgTable(
  'ledger_journals',
  {
    id: id(),
    type: text('type').notNull(),
    refType: text('ref_type').notNull(),
    refId: text('ref_id').notNull(),
    memo: text('memo'),
    createdAt: createdAt(),
  },
  (t) => [index('journal_ref_idx').on(t.refType, t.refId)],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: id(),
    journalId: text('journal_id').notNull().references(() => ledgerJournals.id, { onDelete: 'cascade' }),
    account: text('account').notNull(),
    amountCents: integer('amount_cents').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('ledger_account_idx').on(t.account)],
);

/** Immediate account-to-account transfers between verified XTRA-CASH customer wallets. */
export const walletTransfers = pgTable('wallet_transfers', {
  id: id(),
  reference: text('reference').notNull().unique(),
  payerUserId: text('payer_user_id').notNull().references(() => users.id),
  receiverUserId: text('receiver_user_id').notNull().references(() => users.id),
  amountCents: integer('amount_cents').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  createdAt: createdAt(),
}, t => [
  uniqueIndex('wallet_transfers_payer_idempotency').on(t.payerUserId, t.idempotencyKey),
  index('wallet_transfers_payer_created').on(t.payerUserId, t.createdAt),
  index('wallet_transfers_receiver_created').on(t.receiverUserId, t.createdAt),
]);

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date()),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorId: text('actor_id'),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    meta: jsonb('meta'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_created_idx').on(t.createdAt)],
);

// ---------------------------------------------------------------- relations (for relational queries)
export const usersRelations = relations(users, ({ one, many }) => ({
  kyc: one(kycProfiles, { fields: [users.id], references: [kycProfiles.userId] }),
  lender: one(lenderOrgs, { fields: [users.id], references: [lenderOrgs.ownerUserId] }),
  affiliate: one(affiliateProfiles, { fields: [users.id], references: [affiliateProfiles.userId] }),
  cards: many(cards),
  loans: many(loans),
}));
export const kycRelations = relations(kycProfiles, ({ one }) => ({
  user: one(users, { fields: [kycProfiles.userId], references: [users.id] }),
}));
export const lenderRelations = relations(lenderOrgs, ({ one, many }) => ({
  owner: one(users, { fields: [lenderOrgs.ownerUserId], references: [users.id] }),
  documents: many(accreditationDocuments),
  offers: many(loanOffers),
  funding: many(lenderFunding),
  loans: many(loans),
}));
export const documentRelations = relations(accreditationDocuments, ({ one }) => ({
  lender: one(lenderOrgs, { fields: [accreditationDocuments.lenderId], references: [lenderOrgs.id] }),
}));
export const fundingRelations = relations(lenderFunding, ({ one }) => ({
  lender: one(lenderOrgs, { fields: [lenderFunding.lenderId], references: [lenderOrgs.id] }),
}));
export const offerRelations = relations(loanOffers, ({ one, many }) => ({
  lender: one(lenderOrgs, { fields: [loanOffers.lenderId], references: [lenderOrgs.id] }),
  loans: many(loans),
}));
export const cardRelations = relations(cards, ({ one, many }) => ({
  user: one(users, { fields: [cards.userId], references: [users.id] }),
  transactions: many(cardTransactions),
}));
export const txRelations = relations(cardTransactions, ({ one, many }) => ({
  card: one(cards, { fields: [cardTransactions.cardId], references: [cards.id] }),
  user: one(users, { fields: [cardTransactions.userId], references: [users.id] }),
  loans: many(loans),
}));
export const loanRelations = relations(loans, ({ one, many }) => ({
  user: one(users, { fields: [loans.userId], references: [users.id] }),
  lender: one(lenderOrgs, { fields: [loans.lenderId], references: [lenderOrgs.id] }),
  offer: one(loanOffers, { fields: [loans.offerId], references: [loanOffers.id] }),
  transaction: one(cardTransactions, { fields: [loans.transactionId], references: [cardTransactions.id] }),
  installments: many(installments),
  repayments: many(repayments),
}));
export const installmentRelations = relations(installments, ({ one }) => ({
  loan: one(loans, { fields: [installments.loanId], references: [loans.id] }),
}));
export const repaymentRelations = relations(repayments, ({ one }) => ({
  loan: one(loans, { fields: [repayments.loanId], references: [loans.id] }),
}));
export const commissionRelations = relations(commissions, ({ one }) => ({
  affiliate: one(users, { fields: [commissions.affiliateId], references: [users.id] }),
}));
export const payoutRelations = relations(payouts, ({ one }) => ({
  affiliate: one(users, { fields: [payouts.affiliateId], references: [users.id] }),
}));
export const journalRelations = relations(ledgerJournals, ({ many }) => ({ entries: many(ledgerEntries) }));
export const entryRelations = relations(ledgerEntries, ({ one }) => ({
  journal: one(ledgerJournals, { fields: [ledgerEntries.journalId], references: [ledgerJournals.id] }),
}));

/**
 * Uploaded files (lender accreditation documents). Kept in the database because the API runs as
 * serverless functions on Vercel, where the local disk is read-only and not shared between instances.
 */
export const storedFiles = pgTable('stored_files', {
  key: text('key').primaryKey(),
  originalName: text('original_name').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  content: bytea('content').notNull(),
  createdAt: createdAt(),
});

// Restaurant bill claims and customer receipt archive. Payment state is written only with a wallet ledger journal.
export const restaurantMerchants = pgTable('restaurant_merchants', {
  id: id(), qrCode: text('qr_code').notNull().unique(), tradingName: text('trading_name').notNull(),
  displayCode: text('display_code').unique(), status: text('status').notNull().default('DRAFT'),
  payoutMode: text('payout_mode').notNull().default('ON_DEMAND'), tipsEnabled: boolean('tips_enabled').notNull().default(false), portalUserId: text('portal_user_id').references(() => users.id),
  settlementReference: text('settlement_reference'), bankAccountMask: text('bank_account_mask'), bankRecipientToken: text('bank_recipient_token'), createdAt: createdAt(),
});
export const restaurantPayouts = pgTable('restaurant_payouts', {
  id: id(), merchantId: text('merchant_id').notNull().references(() => restaurantMerchants.id), amountCents: integer('amount_cents').notNull(),
  payoutReference: text('payout_reference').notNull().unique(), mode: text('mode').notNull(), status: text('status').notNull().default('REQUESTED'),
  bankReference: text('bank_reference'), failureReason: text('failure_reason'), requestedBy: text('requested_by').references(() => users.id), confirmedBy: text('confirmed_by').references(() => users.id),
  createdAt: createdAt(), submittedAt: ts('submitted_at'), paidAt: ts('paid_at'),
}, t => [index('restaurant_payouts_merchant_idx').on(t.merchantId, t.createdAt)]);
export const restaurantPayoutItems = pgTable('restaurant_payout_items', {
  payoutId: text('payout_id').notNull().references(() => restaurantPayouts.id, { onDelete: 'cascade' }),
  itemId: text('item_id').notNull().unique().references(() => restaurantBillItems.id),
}, t => [primaryKey({ columns: [t.payoutId, t.itemId] })]);
export const restaurantBills = pgTable('restaurant_bills', {
  id: id(), shareToken: text('share_token').notNull().unique(), creatorId: text('creator_id').notNull().references(() => users.id),
  merchantId: text('merchant_id').references(() => restaurantMerchants.id),
  waiterId: text('waiter_id').references(() => restaurantStaff.id),
  merchantName: text('merchant_name').notNull(), billReference: text('bill_reference').notNull(), totalCents: integer('total_cents').notNull(),
  serviceDay: date('service_day', { mode: 'string' }).notNull().default(sql`(now() AT TIME ZONE 'Africa/Johannesburg')::date`),
  originalStorageKey: text('original_storage_key').references(() => storedFiles.key), status: text('status').notNull().default('OPEN'),
  createdAt: createdAt(), expiresAt: ts('expires_at').notNull().default(sql`now() + interval '24 hours'`), settledAt: ts('settled_at'),
}, t => [index('restaurant_bills_creator_idx').on(t.creatorId, t.createdAt), uniqueIndex('restaurant_bills_merchant_reference_day_idx').on(t.merchantId, t.billReference, t.serviceDay).where(sql`${t.merchantId} IS NOT NULL`)]);
export const restaurantStaff = pgTable('restaurant_staff', {
  id: id(), merchantId: text('merchant_id').notNull().references(() => restaurantMerchants.id), userId: text('user_id').notNull().references(() => users.id), employeeCode: text('employee_code').notNull().unique(), status: text('status').notNull().default('ACTIVE'), shiftExpiresAt: ts('shift_expires_at'), createdAt: createdAt(),
}, t => [uniqueIndex('restaurant_staff_merchant_user_idx').on(t.merchantId, t.userId), index('restaurant_staff_user_idx').on(t.userId)]);
export const restaurantTips = pgTable('restaurant_tips', {
  id: id(), billId: text('bill_id').notNull().references(() => restaurantBills.id), waiterId: text('waiter_id').notNull().references(() => restaurantStaff.id), payerId: text('payer_id').notNull().references(() => users.id), journalId: text('journal_id').notNull().unique().references(() => ledgerJournals.id), amountCents: integer('amount_cents').notNull(), createdAt: createdAt(),
}, t => [index('restaurant_tips_waiter_idx').on(t.waiterId, t.createdAt)]);
export const restaurantBillItems = pgTable('restaurant_bill_items', {
  id: id(), billId: text('bill_id').notNull().references(() => restaurantBills.id, { onDelete: 'cascade' }),
  label: text('label').notNull(), position: integer('position').notNull(), amountCents: integer('amount_cents').notNull(), taxCents: integer('tax_cents').notNull().default(0), billTipCents: integer('bill_tip_cents').notNull().default(0), claimedBy: text('claimed_by').references(() => users.id),
  status: text('status').notNull().default('UNCLAIMED'), paymentReference: text('payment_reference'), paidAt: ts('paid_at'), createdAt: createdAt(),
}, t => [index('restaurant_bill_items_bill_idx').on(t.billId)]);
export const restaurantBillParticipants = pgTable('restaurant_bill_participants', {
  billId: text('bill_id').notNull().references(() => restaurantBills.id, { onDelete: 'cascade' }), userId: text('user_id').notNull().references(() => users.id),
  joinedAt: createdAt(), notifiedAt: ts('notified_at'),
}, t => [primaryKey({ columns: [t.billId, t.userId] })]);
export const customerReceipts = pgTable('customer_receipts', {
  id: id(), userId: text('user_id').notNull().references(() => users.id), billId: text('bill_id').references(() => restaurantBills.id),
  kind: text('kind').notNull(), title: text('title').notNull(), originalStorageKey: text('original_storage_key').references(() => storedFiles.key),
  digitizedJson: jsonb('digitized_json'), totalCents: integer('total_cents'), emailedAt: ts('emailed_at'), createdAt: createdAt(),
}, t => [index('customer_receipts_user_idx').on(t.userId, t.createdAt)]);
export const restaurantBillNotifications = pgTable('restaurant_bill_notifications', {
  id: id(), userId: text('user_id').notNull().references(() => users.id), billId: text('bill_id').notNull().references(() => restaurantBills.id),
  kind: text('kind').notNull(), readAt: ts('read_at'), createdAt: createdAt(),
}, t => [uniqueIndex('restaurant_bill_notifications_unique_idx').on(t.userId, t.billId, t.kind), index('restaurant_bill_notifications_user_idx').on(t.userId, t.createdAt)]);

// Consent is separate from lending/KYC. Keep only the latest encrypted location.
export const marketingMembers = pgTable('marketing_members', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  marketing: boolean('marketing').notNull().default(false),
  locationEnabled: boolean('location_enabled').notNull().default(false),
  locationEncrypted: text('location_encrypted'),
  locatedAt: ts('located_at'),
  consentAt: ts('consent_at'),
});
export const marketingDevices = pgTable('marketing_devices', {
  id: id(), userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  deviceKey: text('device_key').notNull().unique(),
  platform: text('platform').notNull(), payloadEncrypted: text('payload_encrypted').notNull(),
  active: boolean('active').notNull().default(true), createdAt: createdAt(),
});
export const offerCampaigns = pgTable('offer_campaigns', {
  id: id(), lenderId: text('lender_id').notNull().references(() => lenderOrgs.id),
  offerId: text('offer_id').notNull().references(() => loanOffers.id),
  title: text('title').notNull(), message: text('message').notNull(),
  target: jsonb('target').$type<import('@xtra/shared').LocationTarget>().notNull(),
  status: text('status').notNull().default('DRAFT'),
  startsAt: ts('starts_at').notNull(), endsAt: ts('ends_at').notNull(), createdAt: createdAt(),
}, t => [index('campaigns_lender_idx').on(t.lenderId), index('campaigns_status_idx').on(t.status)]);
export const marketingDeliveries = pgTable('marketing_deliveries', {
  id: id(), userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  campaignId: text('campaign_id').notNull().references(() => offerCampaigns.id),
  offerId: text('offer_id').notNull().references(() => loanOffers.id),
  day: text('day').notNull(), status: text('status').notNull().default('RESERVED'),
  createdAt: createdAt(),
}, t => [uniqueIndex('marketing_member_offer_day').on(t.userId, t.offerId, t.day), index('marketing_member_day').on(t.userId, t.day)]);
export const marketingReceipts = pgTable('marketing_receipts', {
  id: id(), deliveryId: text('delivery_id').notNull().references(() => marketingDeliveries.id),
  deviceId: text('device_id').notNull().references(() => marketingDevices.id),
  ticketId: text('ticket_id'), status: text('status').notNull(), createdAt: createdAt(),
});
export const marketingEvents = pgTable('marketing_events', {
  id: id(), campaignId: text('campaign_id').notNull().references(() => offerCampaigns.id),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), createdAt: createdAt(),
}, t => [uniqueIndex('marketing_event_member_kind').on(t.campaignId, t.userId, t.kind)]);

// XTRA Payday staff operations. Separate from consumer funds and affiliate commissions.
export const paydayEmployees = pgTable('payday_employees', {
  userId: text('user_id').primaryKey().references(() => users.id),
  employeeNumber: text('employee_number').notNull().unique(), territory: text('territory').notNull().default('Sandton, Gauteng'),
  status: text('status').notNull().default('ONBOARDING'), basicCents: integer('basic_cents').notNull().default(550000),
  weeklyHours: integer('weekly_hours').notNull().default(40), startDate: text('start_date').notNull(),
  employmentReference: text('employment_reference').notNull(), emergencyContact: text('emergency_contact'),
  passwordChangeRequired: boolean('password_change_required').notNull().default(false),
  onboardingAcknowledgedAt: ts('onboarding_acknowledged_at'), createdAt: createdAt(),
});

// Keep the database schema bundle complete for Drizzle relational queries and isolated tests.
export {
  applicantVaults,
  vaultDocuments,
  applicationVaultDocuments,
  vaultFacts,
  vaultLocationSamples,
  vaultProcessingJobs,
  vaultUploadSessions,
  vaultUploadParts,
  vaultApplicationValidations,
} from '../personal-loans/vault.schema';
export const paydayTraining = pgTable('payday_training', {
  id: id(), title: text('title').notNull(), content: text('content').notNull(),
  required: boolean('required').notNull().default(true), active: boolean('active').notNull().default(true),
  revision: integer('revision').notNull().default(1), createdBy: text('created_by').notNull().references(() => users.id), createdAt: createdAt(),
});
export const paydayCompletions = pgTable('payday_completions', {
  id: id(), userId: text('user_id').notNull().references(() => users.id),
  moduleId: text('module_id').notNull().references(() => paydayTraining.id), revision: integer('revision').notNull(), createdAt: createdAt(),
}, t => [uniqueIndex('payday_training_completion').on(t.userId, t.moduleId, t.revision)]);
export const paydayEmployers = pgTable('payday_employers', {
  id: id(), ownerId: text('owner_id').notNull().references(() => users.id), createdBy: text('created_by').notNull().references(() => users.id),
  clientKey: text('client_key').notNull(), requestHash: text('request_hash').notNull(), meetingNotes: text('meeting_notes'),
  legalName: text('legal_name').notNull(), registrationNumber: text('registration_number').notNull().unique(),
  contactName: text('contact_name').notNull(), contactChannel: text('contact_channel').notNull(), address: text('address').notNull(),
  headcount: integer('headcount').notNull(), permissionReference: text('permission_reference').notNull(),
  nextAction: text('next_action').notNull(), followUpAt: ts('follow_up_at').notNull(), stage: text('stage').notNull().default('NEW'),
  version: integer('version').notNull().default(1), agreementReference: text('agreement_reference'),
  lenderReference: text('lender_reference'), payrollReference: text('payroll_reference'),
  policyVersion: text('policy_version').notNull(), commissionCents: integer('commission_cents').notNull(),
  bufferCents: integer('buffer_cents').notNull(), onboardingCents: integer('onboarding_cents').notNull(), createdAt: createdAt(),
}, t => [uniqueIndex('payday_lead_sync_key').on(t.createdBy, t.clientKey), index('payday_lead_owner').on(t.ownerId)]);
export const paydayVisits = pgTable('payday_visits', {
  id: id(), employerId: text('employer_id').notNull().references(() => paydayEmployers.id), repId: text('rep_id').notNull().references(() => users.id),
  clientKey: text('client_key').notNull(), requestHash: text('request_hash').notNull(), outcome: text('outcome').notNull(),
  notes: text('notes').notNull(), nextAction: text('next_action').notNull(), followUpAt: ts('follow_up_at').notNull(), createdAt: createdAt(),
}, t => [uniqueIndex('payday_visit_sync_key').on(t.repId, t.clientKey)]);
export const paydayEntries = pgTable('payday_entries', {
  id: id(), employerId: text('employer_id').notNull().references(() => paydayEmployers.id), kind: text('kind').notNull(),
  amountCents: integer('amount_cents').notNull(), reference: text('reference').notNull().unique(), evidence: text('evidence').notNull(),
  lenderId: text('lender_id').references(() => lenderOrgs.id), reversesId: text('reverses_id').unique(),
  createdBy: text('created_by').notNull().references(() => users.id), verifiedBy: text('verified_by').references(() => users.id),
  rejectedAt: ts('rejected_at'), settledAt: ts('settled_at').notNull(), createdAt: createdAt(),
}, t => [index('payday_entries_employer').on(t.employerId)]);
export const paydayAwards = pgTable('payday_awards', {
  id: id(), employerId: text('employer_id').notNull().unique().references(() => paydayEmployers.id),
  repId: text('rep_id').notNull().references(() => users.id), amountCents: integer('amount_cents').notNull(),
  approvedBy: text('approved_by').notNull().references(() => users.id), approvedAt: createdAt(),
  paidBy: text('paid_by').references(() => users.id), paidAt: ts('paid_at'), paymentReference: text('payment_reference'),
});
export const paydayKit = pgTable('payday_kit', {
  id: id(), userId: text('user_id').notNull().references(() => users.id), item: text('item').notNull(), quantity: integer('quantity').notNull(),
  issuedBy: text('issued_by').notNull().references(() => users.id), issuedAt: createdAt(), acknowledgedAt: ts('acknowledged_at'), returnedAt: ts('returned_at'),
});
export const paydayStatements = pgTable('payday_statements', {
  id: id(), userId: text('user_id').notNull().references(() => users.id), period: text('period').notNull(),
  basicCents: integer('basic_cents').notNull(), otherCents: integer('other_cents').notNull().default(0),
  commissionCents: integer('commission_cents').notNull(),
  deductions: jsonb('deductions').$type<{ label: string; cents: number }[]>().notNull(), netCents: integer('net_cents').notNull(),
  status: text('status').notNull().default('DRAFT'), payrollEvidence: text('payroll_evidence').notNull(),
  createdBy: text('created_by').notNull().references(() => users.id), createdAt: createdAt(),
  approvedBy: text('approved_by').references(() => users.id), approvedAt: ts('approved_at'),
  paidBy: text('paid_by').references(() => users.id), paidAt: ts('paid_at'), paymentReference: text('payment_reference').unique(),
});
export const paydayStatementAwards = pgTable('payday_statement_awards', {
  id: id(), statementId: text('statement_id').notNull().references(() => paydayStatements.id),
  awardId: text('award_id').notNull().unique().references(() => paydayAwards.id),
});

export const activityNotifications = pgTable('activity_notifications', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id),
  eventKey: text('event_key').notNull(),
  applicationId: text('application_id'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  path: text('path').notNull(),
  cta: text('cta').notNull(),
  owner: text('owner').notNull(),
  readAt: ts('read_at'),
  createdAt: createdAt(),
}, t => [uniqueIndex('activity_notifications_user_event').on(t.userId, t.eventKey), index('activity_notifications_user_created').on(t.userId, t.createdAt)]);

export const customerProfilePhotos = pgTable('customer_profile_photos', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  jpeg: bytea('jpeg').notNull(),
  source: text('source').notNull().default('USER_UPLOAD'),
  verificationStatus: text('verification_status').notNull().default('UNVERIFIED'),
  sourceDocumentId: text('source_document_id'),
});
