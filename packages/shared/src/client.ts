import type { LoanRequestPage, LoanRequestTab } from './loan-request-tabs';
import type {
  AdminStats,
  AffiliateSummary,
  AuditEntry,
  AuthResponse,
  DemoPersona,
  Card,
  Commission,
  KycProfile,
  LenderDocument,
  LenderFunding,
  LenderOrg,
  LenderStats,
  LenderPerformance,
  Loan,
  LoanOffer,
  Me,
  Paginated,
  Payout,
  PlatformSettings,
  QuoteResponse,
  Referral,
  Tokens,
  Transaction,
  User,
  XtraBalance,
  OfferCriteria,
  PersonalLoanInput, PersonalLoanApplication, PersonalLoanMatch, PersonalVerification, OfferAssistantResponse, ApplicantVaultStatus,
} from './types';
import type { EmploymentStatus, TxChannel, DocumentType, Role } from './enums';

/** Where the client keeps tokens: localStorage on web, SecureStore on mobile. */
export interface TokenStore {
  get(): Promise<Tokens | null> | Tokens | null;
  set(tokens: Tokens | null): Promise<void> | void;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export interface ClientOptions {
  baseUrl: string;
  tokens: TokenStore;
  onUnauthorized?: () => void;
  onError?: (error: ApiError, method: string) => void;
  fetchImpl?: typeof fetch;
  cookieSession?: boolean;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export interface RegisterInput {
  email: string;
  phone: string;
  password: string;
  firstName: string;
  lastName: string;
  accountType: 'CONSUMER' | 'LENDER' | 'AFFILIATE';
  consent: boolean;
  referralCode?: string;
  lenderName?: string;
}

export interface KycInput {
  idNumber: string;
  province: string;
  employmentStatus: EmploymentStatus;
  employerName?: string;
  monthlyIncomeCents: number;
  monthlyExpensesCents: number;
  consentCreditCheck: boolean;
}

export interface PurchaseInput {
  amountCents: number;
  merchantName: string;
  merchantCategory?: string;
  channel: TxChannel;
  idempotencyKey: string;
}

export type OfferInput = OfferCriteria & {
  suspended?: boolean;
  welcomeOnly?: boolean;
  incomeMultiple?: number;
  locationTarget?: import('./types').LocationTarget | null;
  productType?: 'BNPL' | 'PERSONAL';
  name: string;
  description?: string;
  active?: boolean;
  monthlyInterestRateBps: number;
  termMonths: number;
  repaymentDays?: number | null;
  initiationFeeCents: number;
  monthlyServiceFeeCents: number;
  minAmountCents: number;
  maxAmountPerUserCents: number;
};

export interface LenderOrgInput {
  name: string;
  tradingName?: string;
  registrationNumber?: string;
  ncrNumber?: string;
  contactEmail: string;
  contactPhone: string;
}

export class XtraClient {
  private refreshing: Promise<boolean> | null = null;
  private fetchImpl: typeof fetch;

  constructor(private opts: ClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? ((...args) => fetch(...args));
  }

  // ---------- core ----------
  private url(path: string, query?: Query) {
    const qs = query
      ? Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return `${this.opts.baseUrl.replace(/\/$/, '')}${path}${qs ? `?${qs}` : ''}`;
  }

  async request<T>(method: string, path: string, body?: unknown, query?: Query, retry = true, signal?: AbortSignal): Promise<T> {
    const tokens = await this.opts.tokens.get();
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers: Record<string, string> = {};
    if (!isForm && body !== undefined) headers['Content-Type'] = 'application/json';
    if (tokens?.accessToken) headers.Authorization = `Bearer ${tokens.accessToken}`;

    const res = await this.fetchImpl(this.url(path, query), {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    }).catch(e => { if (signal?.aborted) throw e; const error = new ApiError(0, 'Connection interrupted. Check your connection and try again.', { recovery: { kind: method==='GET'?'retry':'review', label: method==='GET'?'Try again':'Review and try again' } }); this.opts.onError?.(error,method); throw error; });

    if (res.status === 401 && retry && tokens?.refreshToken && !path.startsWith('/auth/')) {
      if (await this.tryRefresh(tokens.refreshToken)) return this.request<T>(method, path, body, query, false, signal);
      await this.opts.tokens.set(null);
      this.opts.onUnauthorized?.();
    }

    const text = await res.text();
    const data = text ? safeJson(text) : undefined;
    if (!res.ok) {
      if ([502, 503, 504].includes(res.status) && !res.headers.get('content-type')?.includes('application/json')) {
        const error=new ApiError(res.status, 'XTRA-CASH is temporarily unavailable. Please try again shortly.', {recovery:{kind:method==='GET'?'retry':'review',label:method==='GET'?'Try again':'Review and try again'}}); this.opts.onError?.(error,method); throw error;
      }
      const msg = (data as any)?.message;
      const error=new ApiError(res.status, Array.isArray(msg) ? msg.join(', ') : msg || res.statusText || 'Request failed', data);
      if (res.status!==401) this.opts.onError?.(error,method);
      throw error;
    }
    return data as T;
  }

  /** Fetches an authenticated file (e.g. an accreditation document) as a Blob. */
  async blob(path: string, retry = true): Promise<Blob> {
    const tokens = await this.opts.tokens.get();
    const res = await this.fetchImpl(this.url(path), { headers: tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {} });
    if (res.status === 401 && retry && tokens?.refreshToken && (await this.tryRefresh(tokens.refreshToken))) return this.blob(path, false);
    if (!res.ok) throw new ApiError(res.status, 'Could not download file');
    return res.blob();
  }

  private tryRefresh(refreshToken: string): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = this.request<Tokens>('POST', '/auth/refresh', { refreshToken }, undefined, false)
        .then(async (t) => {
          await this.opts.tokens.set(t);
          return true;
        })
        .catch(() => false)
        .finally(() => {
          this.refreshing = null;
        });
    }
    return this.refreshing;
  }

  // ---------- auth ----------
  auth = {
    quickRegister: async (input: { identifier: string; password: string; consent: boolean; accountType: 'CONSUMER' | 'LENDER' | 'AFFILIATE'; referralCode?: string }) => {
      const r = await this.request<AuthResponse>('POST', '/auth/quick-register', input);
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken }); return r;
    },
    finishSocial: async (input: { state: string; binding: string; code: string }) => {
      const r = await this.request<AuthResponse | { signupRequired: true; signupToken: string | null; email: string; firstName: string; lastName: string; existingAccount: boolean }>('POST', '/auth/passwordless/social/finish', input);
      if (!('signupRequired' in r)) await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken });
      return r;
    },
    startSocialAccount: (input: { provider: 'google' | 'linkedin'; client: 'web' | 'native'; intent: 'login' | 'signup'; consent?: true }) =>
      this.request<{ url: string; state: string; binding: string }>('POST', '/auth/passwordless/social-account/start', input),
    completeSocialSignup: async (input: { provider: 'google' | 'linkedin'; signupToken: string; firstName: string; lastName: string; phone: string; consent: true }) => {
      const r = await this.request<AuthResponse>('POST', '/auth/passwordless/social-account/complete-signup', input);
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken }); return r;
    },
    completeGoogleSignup: async (input: { signupToken: string; firstName: string; lastName: string; phone: string; consent: true }) => {
      const r = await this.request<AuthResponse>('POST', '/auth/passwordless/google/complete-signup', input);
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken }); return r;
    },
    verifyWhatsApp: async (input: { challengeId: string; code: string }) => {
      const r = await this.request<AuthResponse>('POST', '/auth/passwordless/whatsapp/verify', input);
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken }); return r;
    },
    register: async (input: RegisterInput) => {
      const r = await this.request<AuthResponse>('POST', '/auth/register', input);
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken });
      return r;
    },
    login: async (identifier: string, password: string) => {
      const r = await this.request<AuthResponse>('POST', '/auth/login', { identifier, password });
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken });
      return r;
    },
    demoPersonas: () => this.request<{ enabled: boolean; personas: DemoPersona[] }>('GET', '/auth/demo'),
    demoLogin: async (persona: string) => {
      const r = await this.request<AuthResponse>('POST', '/auth/demo/login', { persona });
      await this.opts.tokens.set({ accessToken: r.accessToken, refreshToken: r.refreshToken });
      return r;
    },
    logout: async () => {
      const t = await this.opts.tokens.get();
      if (this.opts.cookieSession) await this.request('POST', '/auth/logout', {}).catch(() => undefined);
      if (t?.refreshToken) await this.request('POST', '/auth/logout', { refreshToken: t.refreshToken }).catch(() => undefined);
      await this.opts.tokens.set(null);
    },
    me: () => this.request<Me>('GET', '/me'),
  };

  // ---------- consumer ----------
  consumer = {
    assistantReply: (messages: { role: 'user' | 'assistant'; content: string }[]) => this.request<{ message: string; actions?: { label: string; href?: string; confirmation?: string }[] }>('POST', '/customer-assistant/reply', { messages }),
    applicantVault: () => this.request<ApplicantVaultStatus>('GET', '/personal-loans/vault'),
    acceptVaultMonthlyIncome: (documentId: string) => this.request<ApplicantVaultStatus>('POST', `/personal-loans/vault/documents/${encodeURIComponent(documentId)}/accept-monthly-income`, {}),
    uploadVaultDocument: async (type: 'ID_DOCUMENT' | 'PROOF_OF_ADDRESS' | 'BANK_STATEMENT' | 'PROOF_OF_INCOME', file: Blob, observedFrom?: string, observedTo?: string, applicationId?: string) => {
      const name = (file as File).name ?? 'evidence';
      const directPath = applicationId ? `/personal-loans/applications/${encodeURIComponent(applicationId)}/documents` : '/personal-loans/vault/documents';
      // Keep each request under Vercel's serverless body ceiling. Parts can be
      // safely retried because each upload session uses an indexed part key.
      if (file.size > 3_000_000) {
        const session = await this.request<{ id: string; partCount: number }>('POST', '/personal-loans/vault/uploads', {
          type, originalName: name, mimeType: file.type, totalBytes: file.size,
          ...(applicationId ? { applicationId, consent: 'true' } : {}),
          ...(observedFrom ? { observedFrom } : {}), ...(observedTo ? { observedTo } : {}),
        });
        const partBytes = 800_000;
        for (let index = 0; index < session.partCount; index++) {
          const part = file.slice(index * partBytes, Math.min(file.size, (index + 1) * partBytes), file.type);
          const form = new FormData(); form.append('file', part, `${name}.part${index}`);
          let lastError: unknown;
          for (let attempt = 0; attempt < 2; attempt++) {
            try { await this.request('POST', `/personal-loans/vault/uploads/${encodeURIComponent(session.id)}/parts/${index}`, form); lastError = undefined; break; }
            catch (error) { lastError = error; }
          }
          if (lastError) throw lastError;
        }
        return this.request<ApplicantVaultStatus>('POST', `/personal-loans/vault/uploads/${encodeURIComponent(session.id)}/complete`, {});
      }
      const fd = new FormData(); fd.append('type', type); fd.append('consent', 'true');
      if (observedFrom) fd.append('observedFrom', observedFrom); if (observedTo) fd.append('observedTo', observedTo);
      fd.append('file', file, name);
      return this.request<ApplicantVaultStatus>('POST', directPath, fd);
    },
    setVaultLocationConsent: (enabled: boolean) => this.request<ApplicantVaultStatus>('PUT', '/personal-loans/vault/location-consent', { enabled }),
    recordVaultLocation: (input: { latitude: number; longitude: number; accuracyMeters: number; observedAt: string; source: 'FOREGROUND' | 'BACKGROUND_DAILY' }) => this.request<ApplicantVaultStatus>('POST', '/personal-loans/vault/location', input),
    personalVerification: () => this.request<PersonalVerification>('GET', '/personal-loans/verification'),
    submitPersonalVerification: (body: FormData) => this.request<PersonalVerification>('POST', '/personal-loans/verification', body),
    personalMatches: (input: PersonalLoanInput) => this.request<{ locked: boolean; reason: string | null; matches: PersonalLoanMatch[] }>('POST', '/personal-loans/matches', input),
    personalApplications: () => this.request<PersonalLoanApplication[]>('GET', '/personal-loans/applications'),
    personalApplicationPage: async (tab: LoanRequestTab, page: number) => {
      const result = await this.request<LoanRequestPage>('GET', '/personal-loans/applications?tab=' + encodeURIComponent(tab) + '&page=' + page);
      if (!result || !Array.isArray(result.items) || typeof result.hasNextPage !== 'boolean')
        throw new ApiError(503, 'Loan request filters are temporarily unavailable. Try again shortly.');
      return result;
    },
    applyPersonalLoan: (input: PersonalLoanInput) => this.request<PersonalLoanApplication>('POST', '/personal-loans/applications', input),
    submitKyc: (input: KycInput) => this.request<KycProfile>('PUT', '/me/kyc', input),
    balance: () => this.request<XtraBalance>('GET', '/me/balance'),
    quote: (offerId: string, amountCents: number) => this.request<QuoteResponse>('POST', '/me/quote', { offerId, amountCents }),
    cards: () => this.request<Card[]>('GET', '/me/cards'),
    issueCard: () => this.request<Card>('POST', '/me/cards'),
    freezeCard: (id: string, frozen: boolean) => this.request<Card>('POST', `/me/cards/${id}/${frozen ? 'freeze' : 'unfreeze'}`),
    purchase: (cardId: string, input: PurchaseInput) => this.request<Transaction>('POST', `/me/cards/${cardId}/purchase`, input),
    transactions: (page = 1) => this.request<Paginated<Transaction>>('GET', '/me/transactions', undefined, { page }),
    loans: () => this.request<Loan[]>('GET', '/me/loans'),
    loan: (id: string) => this.request<Loan>('GET', `/me/loans/${id}`),
    repay: (id: string, amountCents: number, idempotencyKey?: string) => this.request<Loan>('POST', `/me/loans/${id}/repay`, { amountCents, idempotencyKey }),
    topUp: (amountCents: number) => this.request<{ walletBalanceCents: number }>('POST', '/me/wallet/topup', { amountCents }),
  };

  // ---------- lender (Credit Mall) ----------
  lender = {
    assistOffer: (messages: { role: 'user' | 'assistant'; content: string }[]) => this.request<OfferAssistantResponse>('POST', '/lender/offers/assistant', { messages }),
    personalApplications: () => this.request<PersonalLoanApplication[]>('GET', '/lender/personal-applications'),
    org: () => this.request<LenderOrg | null>('GET', '/lender/org'),
    saveOrg: (input: LenderOrgInput) => this.request<LenderOrg>('PUT', '/lender/org', input),
    uploadDocument: (type: DocumentType, file: Blob | { uri: string; name: string; type: string }, fileName?: string) => {
      const fd = new FormData();
      fd.append('type', type);
      fd.append('file', file as any, fileName ?? (file as any).name ?? 'document');
      return this.request<LenderDocument>('POST', '/lender/documents', fd);
    },
    applyDocumentExtraction: (documentId: string) => this.request<LenderOrg>('POST', `/lender/documents/${encodeURIComponent(documentId)}/apply-extracted`, {}),
    submitAccreditation: (assisted: boolean) => this.request<LenderOrg>('POST', '/lender/accreditation/submit', { assisted }),
    payAccreditationFee: () => this.request<LenderOrg>('POST', '/lender/accreditation/pay-fee'),
    stats: () => this.request<LenderStats>('GET', '/lender/stats'),
    performance: (signal?: AbortSignal) => this.request<LenderPerformance>('GET', '/lender/performance', undefined, undefined, true, signal),
    fundingInstructions: () =>
      this.request<{ bankDetails: string; maxRateBps: number; maxMonthlyServiceFeeCents: number; assistedAccreditationFeeCents: number; platformShareBps: number }>(
        'GET',
        '/lender/funding-instructions',
      ),
    funding: () => this.request<LenderFunding[]>('GET', '/lender/funding'),
    requestFunding: (type: 'LOAD' | 'WITHDRAWAL', amountCents: number) =>
      this.request<LenderFunding>('POST', '/lender/funding', { type, amountCents }),
    offers: () => this.request<LoanOffer[]>('GET', '/lender/offers'),
    createOffer: (input: OfferInput) => this.request<LoanOffer>('POST', '/lender/offers', input),
    updateOffer: (id: string, input: Partial<OfferInput>) => this.request<LoanOffer>('PUT', `/lender/offers/${id}`, input),
    previewReach: (criteria: OfferCriteria) => this.request<{ eligibleConsumers: number; totalConsumers: number }>('POST', '/lender/offers/preview-reach', criteria),
    loans: (page = 1, status?: string, product?: string) => this.request<Paginated<Loan>>('GET', '/lender/loans', undefined, { page, status, product }),
  };

  // ---------- affiliate ----------
  affiliate = {
    join: () => this.request<AffiliateSummary>('POST', '/affiliate/join'),
    summary: () => this.request<AffiliateSummary>('GET', '/affiliate/summary'),
    referrals: () => this.request<Referral[]>('GET', '/affiliate/referrals'),
    commissions: () => this.request<Commission[]>('GET', '/affiliate/commissions'),
    payouts: () => this.request<Payout[]>('GET', '/affiliate/payouts'),
    requestPayout: (amountCents: number) => this.request<Payout>('POST', '/affiliate/payouts', { amountCents }),
    saveBank: (bankName: string, bankAccountNumber: string) =>
      this.request<AffiliateSummary>('PUT', '/affiliate/bank', { bankName, bankAccountNumber }),
  };

  // ---------- admin / back office ----------
  admin = {
    personalApplications: () => this.request<PersonalLoanApplication[]>('GET', '/personal-loans/review/applications'),
    personalVerifications: () => this.request<PersonalVerification[]>('GET', '/personal-loans/review/verification'),
    reviewPersonalVerification: (userId: string, approve: boolean, reason?: string) => this.request<PersonalVerification>('POST', `/personal-loans/review/verification/${userId}`, { approve, reason }),
    stats: () => this.request<AdminStats>('GET', '/admin/stats'),
    users: (q: Query = {}) => this.request<Paginated<User & { kycStatus: string }>>('GET', '/admin/users', undefined, q),
    user: (id: string) =>
      this.request<Me & { loans: Loan[]; transactions: Transaction[]; cards: Card[] }>('GET', `/admin/users/${id}`),
    setUserStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED') => this.request<User>('POST', `/admin/users/${id}/status`, { status }),
    setUserRoles: (id: string, roles: Role[]) => this.request<User>('POST', `/admin/users/${id}/roles`, { roles }),
    kycQueue: (status = 'PENDING') =>
      this.request<(KycProfile & { userId: string; user: Pick<User, 'id' | 'firstName' | 'lastName' | 'email'> })[]>('GET', '/admin/kyc', undefined, { status }),
    kycDecision: (userId: string, approve: boolean, reason?: string) =>
      this.request<KycProfile>('POST', `/admin/kyc/${userId}/decision`, { approve, reason }),
    lenders: (status?: string) => this.request<(LenderOrg & { owner: Pick<User, 'id' | 'email' | 'firstName' | 'lastName' | 'status'> })[]>('GET', '/admin/lenders', undefined, { status }),
    lender: (id: string) => this.request<LenderOrg & { stats: LenderStats; offers: LoanOffer[]; funding: LenderFunding[] }>('GET', `/admin/lenders/${id}`),
    reviewLender: (id: string, status: string, notes?: string) => this.request<LenderOrg>('POST', `/admin/lenders/${id}/review`, { status, notes }),
    reviewDocument: (lenderId: string, docId: string, status: 'ACCEPTED' | 'REJECTED', comment?: string) =>
      this.request<LenderDocument>('POST', `/admin/lenders/${lenderId}/documents/${docId}`, { status, comment }),
    funding: (status?: string) => this.request<LenderFunding[]>('GET', '/admin/funding', undefined, { status }),
    fundingDecision: (id: string, approve: boolean, reason?: string) => this.request<LenderFunding>('POST', `/admin/funding/${id}/decision`, { approve, ...(reason ? { reason } : {}) }),
    offers: () => this.request<LoanOffer[]>('GET', '/admin/offers'),
    setOfferActive: (id: string, active: boolean) => this.request<LoanOffer>('POST', `/admin/offers/${id}/active`, { active }),
    loans: (q: Query = {}) => this.request<Paginated<Loan>>('GET', '/admin/loans', undefined, q),
    transactions: (q: Query = {}) => this.request<Paginated<Transaction>>('GET', '/admin/transactions', undefined, q),
    commissions: (status?: string) => this.request<Commission[]>('GET', '/admin/commissions', undefined, { status }),
    commissionDecision: (id: string, approve: boolean) => this.request<Commission>('POST', `/admin/commissions/${id}/decision`, { approve }),
    payouts: (status?: string) => this.request<Payout[]>('GET', '/admin/payouts', undefined, { status }),
    payoutDecision: (id: string, approve: boolean, reference?: string) =>
      this.request<Payout>('POST', `/admin/payouts/${id}/decision`, { approve, reference }),
    settings: () => this.request<PlatformSettings>('GET', '/admin/settings'),
    saveSettings: (s: Partial<PlatformSettings>) => this.request<PlatformSettings>('PUT', '/admin/settings', s),
    audit: (page = 1) => this.request<Paginated<AuditEntry>>('GET', '/admin/audit', undefined, { page }),
    runArrearsJob: () => this.request<{ overdueInstallments: number; loansInArrears: number }>('POST', '/admin/jobs/arrears'),
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}
