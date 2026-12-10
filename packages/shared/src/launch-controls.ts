export const LAUNCH_FEATURES = {
  personalLoans: { label: 'Personal loan intake', scope: 'New applications. Existing applications, agreements and repayments stay open.' },
  bnplPurchases: { label: 'BNPL purchases', scope: 'New credit-funded purchases. Wallet-only payments and repayments stay open.' },
  merchantOnboarding: { label: 'Merchant onboarding', scope: 'Creating restaurant merchant records. Existing merchant records remain accessible.' },
  merchantPayouts: { label: 'Merchant payouts', scope: 'New daily and on-demand payout requests. Existing payouts can still be reconciled.' },
  restaurantBills: { label: 'Restaurant bill intake', scope: 'Starting new restaurant bills. Shared bills can still be paid.' },
  guarantees: { label: 'Guarantee requests', scope: 'Sending new guarantee requests. Existing requests remain accessible.' },
  payday: { label: 'XTRA Payday leads', scope: 'Creating employer leads and new intake links. Existing leads and staff operations stay open.' },
  walletWithdrawals: { label: 'Wallet withdrawals', scope: 'New EFT withdrawal requests. In-progress transfers still reconcile.' },
  customerAssistant: { label: 'Customer assistant', scope: 'Chat replies and confirmed assistant actions.' },
  walletTopups: { label: 'Wallet top-ups', scope: 'New deposit requests. Pending funds stay unavailable until reconciled.' },
  cardPayments: { label: 'Card and merchant payments', scope: 'New card or merchant payments using cleared wallet funds or eligible offers.' },
  walletTransfers: { label: 'Wallet QR and contact payments', scope: 'New customer-to-customer transfers using confirmed available wallet funds.' },
  billPayments: { label: 'Bill payments', scope: 'New biller payments and scheduling.' },
  voucherHub: { label: 'Vouchers and rewards', scope: 'Voucher purchase, issue and redemption.' },
  nearbyStores: { label: 'Nearby offers', scope: 'Opt-in location-assisted discovery of marketing offers.' },
  accountActivity: { label: 'Customer activity history', scope: 'Customer account and payment history.' },
  wholesaleLending: { label: 'Wholesale lending to micro-lenders', scope: 'Institutional funding requests and facilities. Keep hidden until licensing, agreements, capital and operations are approved.' },
  investmentProducts: { label: 'XTRA-CASH investment products', scope: 'Investor onboarding and investment servicing. Keep hidden until legal, regulatory and custody requirements are approved.' },
} as const;

export type LaunchFeature = keyof typeof LAUNCH_FEATURES;
export const LAUNCH_MODES = ['LIVE', 'MAINTENANCE', 'OFF', 'HIDDEN'] as const;
export type LaunchMode = typeof LAUNCH_MODES[number];
export type LaunchStatus = Record<LaunchFeature, LaunchMode>;
export type LaunchRecord = { feature: LaunchFeature; mode: LaunchMode; changedAt: string | null };
