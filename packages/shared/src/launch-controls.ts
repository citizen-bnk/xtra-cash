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
} as const;

export type LaunchFeature = keyof typeof LAUNCH_FEATURES;
export const LAUNCH_MODES = ['LIVE', 'MAINTENANCE', 'OFF'] as const;
export type LaunchMode = typeof LAUNCH_MODES[number];
export type LaunchStatus = Record<LaunchFeature, LaunchMode>;
export type LaunchRecord = { feature: LaunchFeature; mode: LaunchMode; changedAt: string | null };
