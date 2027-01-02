export const LAUNCH_FEATURES = {
  personalLoans: { label: 'Personal loan intake', category: 'lending', scope: 'New applications. Existing applications, agreements and repayments stay open.' },
  loanDisbursements: { label: 'Loan disbursements', category: 'lending', scope: 'New platform loan funding. Manual proof-of-payment recording and existing loan reconciliation stay open.' },
  lenderOnboarding: { label: 'Lender onboarding', category: 'lending', scope: 'New lender invitations and registration. Existing lender profiles and document reviews stay open.' },
  lenderOffers: { label: 'Lender offer publishing', category: 'lending', scope: 'Creating and updating lender offers for new applicants. Existing applications and accepted agreements stay open.' },
  bnplPurchases: { label: 'BNPL purchases', category: 'lending', scope: 'New credit-funded purchases. Wallet-only payments and repayments stay open.' },
  merchantOnboarding: { label: 'Merchant onboarding', category: 'commerce', scope: 'Creating restaurant merchant records. Existing merchant records remain accessible.' },
  merchantPayouts: { label: 'Merchant payouts', category: 'commerce', scope: 'New daily and on-demand payout requests. Existing payouts can still be reconciled.' },
  restaurantBills: { label: 'Restaurant bill intake', category: 'commerce', scope: 'Starting new restaurant bills. Shared bills can still be paid.' },
  guarantees: { label: 'Guarantee requests', category: 'lending', scope: 'Sending new guarantee requests. Existing requests remain accessible.' },
  payday: { label: 'XTRA Payday leads', category: 'business', scope: 'Creating employer leads and new intake links. Existing leads and staff operations stay open.' },
  developerApi: { label: 'Developer API access', category: 'business', scope: 'New developer registrations, subscriptions and API credentials. Existing developer support and billing records stay open.' },
  affiliateProgramme: { label: 'Affiliate programme', category: 'business', scope: 'New affiliate enrolments. Existing referrals, commissions and payout servicing stay open.' },
  walletWithdrawals: { label: 'Wallet withdrawals', category: 'wallet', scope: 'New EFT withdrawal requests. In-progress transfers still reconcile.' },
  customerAssistant: { label: 'Customer assistant', category: 'customer', scope: 'Chat replies and confirmed assistant actions.' },
  googleSignIn: { label: 'Google sign-in and registration', category: 'customer', scope: 'New Google sign-in and account registration. Existing signed-in sessions stay open.' },
  linkedinSignIn: { label: 'LinkedIn sign-in and registration', category: 'customer', scope: 'New LinkedIn sign-in and account registration. Existing signed-in sessions stay open.' },
  profileVerification: { label: 'New customer profile verification', category: 'customer', scope: 'New identity and affordability submissions. Existing verification results and admin reviews stay open.' },
  moyaAutomation: { label: 'Moya automated service flows', category: 'customer', scope: 'Automated Moya replies and guided loan or bill intake. Manual conversation support and records stay open.' },
  moyaCampaignOutreach: { label: 'Moya campaign outreach', category: 'customer', scope: 'Scheduled promotional messages to opted-in Moya users. Inbound help and campaign management stay open.' },
  walletTopups: { label: 'Wallet top-ups', category: 'wallet', scope: 'New deposit requests. Pending funds stay unavailable until reconciled.' },
  cardPayments: { label: 'Card and merchant payments', category: 'wallet', scope: 'New card or merchant payments using cleared wallet funds or eligible offers.' },
  cardServices: { label: 'Card requests and servicing', category: 'wallet', scope: 'Issuing new cards. Existing card access, freezes and transaction history stay open.' },
  walletTransfers: { label: 'Wallet QR and contact payments', category: 'wallet', scope: 'New customer-to-customer transfers using confirmed available wallet funds.' },
  billPayments: { label: 'Bill payments', category: 'wallet', scope: 'New biller payments and scheduling.' },
  billerDiscovery: { label: 'Unregistered biller requests', category: 'wallet', scope: 'Customer requests for billers not yet connected. Existing biller payments and lead follow-up stay open.' },
  voucherHub: { label: 'Vouchers and rewards', category: 'commerce', scope: 'Voucher purchase, issue and redemption.' },
  nearbyStores: { label: 'Nearby offers', category: 'commerce', scope: 'Opt-in location-assisted discovery of marketing offers.' },
  accountActivity: { label: 'Customer activity history', category: 'customer', scope: 'Customer account and payment history.' },
  wholesaleLending: { label: 'Wholesale lending to micro-lenders', category: 'lending', scope: 'Institutional funding requests and facilities. Keep hidden until licensing, agreements, capital and operations are approved.' },
  investmentProducts: { label: 'XTRA-CASH investment products', category: 'lending', scope: 'Investor onboarding and investment servicing. Keep hidden until legal, regulatory and custody requirements are approved.' },
} as const;

export const LAUNCH_CATEGORIES = {
  lending: { label: 'Credit & lending', description: 'Loans, BNPL and guarantees.' },
  wallet: { label: 'Wallet & payments', description: 'Wallet, cards, transfers, withdrawals and bills.' },
  commerce: { label: 'Merchants & shopping', description: 'Restaurants, merchants, nearby offers and rewards.' },
  business: { label: 'Business & payroll', description: 'Employer and XTRA Payday services.' },
  customer: { label: 'Customer experience', description: 'Assistant, account activity and support surfaces.' },
} as const;

export type LaunchFeature = keyof typeof LAUNCH_FEATURES;
export type LaunchCategory = keyof typeof LAUNCH_CATEGORIES;
export const LAUNCH_MODES = ['LIVE', 'MAINTENANCE', 'OFF', 'HIDDEN'] as const;
export type LaunchMode = typeof LAUNCH_MODES[number];
export type LaunchStatus = Record<LaunchFeature, LaunchMode>;
export type LaunchRecord = { feature: LaunchFeature; mode: LaunchMode; changedAt: string | null };
export type LaunchCategoryRecord = { category: LaunchCategory; visible: boolean; changedAt: string | null };
