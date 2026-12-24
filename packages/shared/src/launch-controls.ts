export const LAUNCH_FEATURES = {
  personalLoans: { label: 'Personal loan intake', category: 'lending', scope: 'New applications. Existing applications, agreements and repayments stay open.' },
  bnplPurchases: { label: 'BNPL purchases', category: 'lending', scope: 'New credit-funded purchases. Wallet-only payments and repayments stay open.' },
  merchantOnboarding: { label: 'Merchant onboarding', category: 'commerce', scope: 'Creating restaurant merchant records. Existing merchant records remain accessible.' },
  merchantPayouts: { label: 'Merchant payouts', category: 'commerce', scope: 'New daily and on-demand payout requests. Existing payouts can still be reconciled.' },
  restaurantBills: { label: 'Restaurant bill intake', category: 'commerce', scope: 'Starting new restaurant bills. Shared bills can still be paid.' },
  guarantees: { label: 'Guarantee requests', category: 'lending', scope: 'Sending new guarantee requests. Existing requests remain accessible.' },
  payday: { label: 'XTRA Payday leads', category: 'business', scope: 'Creating employer leads and new intake links. Existing leads and staff operations stay open.' },
  walletWithdrawals: { label: 'Wallet withdrawals', category: 'wallet', scope: 'New EFT withdrawal requests. In-progress transfers still reconcile.' },
  customerAssistant: { label: 'Customer assistant', category: 'customer', scope: 'Chat replies and confirmed assistant actions.' },
  walletTopups: { label: 'Wallet top-ups', category: 'wallet', scope: 'New deposit requests. Pending funds stay unavailable until reconciled.' },
  cardPayments: { label: 'Card and merchant payments', category: 'wallet', scope: 'New card or merchant payments using cleared wallet funds or eligible offers.' },
  walletTransfers: { label: 'Wallet QR and contact payments', category: 'wallet', scope: 'New customer-to-customer transfers using confirmed available wallet funds.' },
  billPayments: { label: 'Bill payments', category: 'wallet', scope: 'New biller payments and scheduling.' },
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

/** Preserve access to existing loans while preventing new intake in non-live modes. */
export function personalLoanIntake(mode: LaunchMode | undefined): { available: boolean; message: string } {
  if (mode === 'LIVE') return { available: true, message: '' };
  if (mode === 'MAINTENANCE') return { available: false, message: 'New loan applications are temporarily unavailable. Try again later.' };
  if (mode === undefined) return { available: false, message: 'Loan availability could not be confirmed yet. Try again shortly.' };
  return { available: false, message: 'New loan applications are currently unavailable.' };
}

/** Mirror the server's super-admin preview behavior without elevating other users. */
export function effectiveLaunchStatus(status: LaunchStatus | undefined, roles: readonly string[] = []): LaunchStatus | undefined {
  if (!status || !roles.includes('SUPER_ADMIN')) return status;
  return Object.fromEntries(Object.keys(status).map(key => [key, 'LIVE'])) as LaunchStatus;
}
