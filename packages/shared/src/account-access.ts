export const PASSWORD_RESET_FORMAT = 'six-digit';
export const PASSWORD_RESET_CODE_LENGTH = 6;
export const PASSWORD_RESET_MIN_PASSWORD_LENGTH = 12;

export function passwordResetDigits(value: string): string {
  return value.replace(/[^0-9]/g, '').slice(0, PASSWORD_RESET_CODE_LENGTH);
}

export function affiliateInviteLink(origin: string, referralCode: string, type: 'CONSUMER' | 'LENDER' | 'AFFILIATE' = 'CONSUMER'): string {
  const referral = encodeURIComponent(referralCode.trim().toUpperCase());
  return new URL(`/register?type=${type}&ref=${referral}`, origin).toString();
}
