export const WALLET_DEPOSIT_SETTINGS_KEY = 'wallet.deposit.bankDetails';
export const WALLET_PAYOUT_SETTINGS_KEY = 'wallet.payout.bankDetails';

export type WalletAccountDetails = {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branchCode: string;
};

export type WalletDepositDetails = WalletAccountDetails & {
  referenceInstructions: string;
};

export function formatWalletDepositDetails(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (!value || typeof value !== 'object') return null;
  const details = value as Partial<WalletAccountDetails & { referenceInstructions?: string }>;
  if (!details.bankName || !details.accountName || !details.accountNumber || !details.branchCode) return null;
  return [
    `Bank: ${details.bankName}`,
    `Account name: ${details.accountName}`,
    `Account number: ${details.accountNumber}`,
    `Branch code: ${details.branchCode}`,
    details.referenceInstructions ? `Reference: ${details.referenceInstructions}` : 'Reference: Use your unique XTRA-CASH deposit reference.',
  ].join('\n');
}
