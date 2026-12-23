export const WALLET_FUNDING_TERMS = {
  version: '1.0-2026-12-11',
  section: { title: '3. Wallet balances and EFT funding requests', body: [
      'A wallet balance is a platform ledger record. A pending EFT request is not confirmed money and cannot be treated as cleared funds. The current EFT flow provides a unique payment reference; funds are shown as available only after XTRA-CASH or its authorized reconciliation process confirms receipt. Keep the reference exact and do not pay into details that are not displayed in your authenticated account.',
      'A confirmed wallet balance may be used only for services enabled for your account, subject to limits, lender offers, applicable product terms and any arrears collection authorization you accepted. XTRA-CASH may delay or reverse an entry where a payment is returned, duplicated, misallocated or reasonably suspected to be unauthorized, while investigating and notifying you.',
      'Card top-ups, automatic bank debits and PayShap requests are available only when the relevant payment connection is enabled in the app. Saving bank details alone is not a debit mandate and does not authorize a collection. Do not share a card PIN, CVV or online banking password with XTRA-CASH.',
    ] }
};

export type WalletFundingTerms = typeof WALLET_FUNDING_TERMS;
