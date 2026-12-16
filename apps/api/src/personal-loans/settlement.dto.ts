import { z } from "zod";
const ref = z.string().trim().min(1).max(500);
export const manualOfferInput = z.object({
  lenderId: z.string().min(1).max(100).optional(),
  amountCents: z.number().int().min(50000).max(10000000),
  termMonths: z.number().int().min(1).max(24),
  monthlyInterestRateBps: z.number().int().min(0).max(10000),
  initiationFeeCents: z.number().int().min(0).max(200000),
  monthlyServiceFeeCents: z.number().int().min(0).max(100000),
}).strict();

export const approveInput = z
  .object({
    offerId: z.string().min(1).max(100),
    applicationOnly: z.literal(true).optional(),
    assessmentReference: ref.optional(),
    mandateReference: ref.optional(),
    legalReference: ref.optional(),
    assessedAt: z.string().datetime().optional(),
    expiresAt: z.string().datetime().optional(),
    agreementTerms: z.string().trim().min(1).max(20000).optional(),
    responsibleLendingConfirmed: z.literal(true),
  })
  .strict();
export const acceptInput = z
  .object({
    digest: z.string().length(64),
    acknowledged: z.literal(true),
    signature: z.string().max(180000),
    saveProfile: z.boolean().default(false),
    password: z.string().min(1).max(128),
  })
  .strict();
export const beneficiaryInput = z
  .object({
    channel: z.enum(['EFT', 'PAYSHAP', 'ABSA_CASHSEND', 'FNB_EWALLET', 'NEDBANK_SENDIMALI', 'CAPITEC_CASHSEND', 'STANDARD_BANK_INSTANT_MONEY']).default('EFT'),
    bankCode: z.string().regex(/^[A-Za-z0-9_-]{2,40}$/).optional(),
    accountNumber: z.string().regex(/^\d{6,20}$/).optional(),
    mobile: z.string().regex(/^(\+27|0)[6-8]\d{8}$/).optional(),
    accountType: z.enum(["CURRENT", "SAVINGS", "TRANSMISSION"]).optional(),
    password: z.string().min(1).max(128),
  }).superRefine((v, ctx) => {
    const bankTransfer = v.channel === 'EFT' || v.channel === 'PAYSHAP';
    if (bankTransfer && !v.bankCode) ctx.addIssue({ code: 'custom', path: ['bankCode'], message: 'Select a bank.' });
    if (v.channel === 'EFT' && (!v.accountNumber || !v.accountType)) ctx.addIssue({ code: 'custom', path: ['accountNumber'], message: 'Enter your account number and type.' });
    if (v.channel !== 'EFT' && !v.mobile) ctx.addIssue({ code: 'custom', path: ['mobile'], message: 'Enter a South African mobile number.' });
  })
  .strict();
export const withdrawInput = z
  .object({
    beneficiaryId: z.string().min(1).max(100),
    amountCents: z.number().int().min(100).max(10000000),
    clientKey: z.string().min(8).max(100),
    password: z.string().min(1).max(128),
  })
  .strict();
export const manualWithdrawalDecision = z.object({
  outcome: z.enum(['PAID', 'FAILED']),
  bankReference: z.string().trim().min(4).max(100).optional(),
  note: z.string().trim().min(3).max(500),
}).strict().superRefine((v, ctx) => {
  if (v.outcome === 'PAID' && !v.bankReference) ctx.addIssue({ code: 'custom', path: ['bankReference'], message: 'Enter the confirmed bank or payment reference.' });
});
export const updateReview = z
  .object({ message: z.string().trim().min(3).max(500) })
  .strict();
export const externalPaymentInput = z.union([
  z.object({ confirmed:z.literal(true),note:z.string().trim().min(3).max(1000) }).strict(),
  z.object({
    confirmed:z.literal(true), route:z.enum(['WALLET_DEPOSIT','DIRECT_BANK','PLATFORM_BANK']),
    bankReference:z.string().trim().min(3).max(80).transform(value=>value.toUpperCase()),
    amountCents:z.number().int().positive().max(100_000_000), paidOn:z.iso.date(),
    note:z.string().trim().max(1000).default(''),
  }).strict(),
]);
export type ExternalPaymentInput = z.infer<typeof externalPaymentInput>;

export const lenderSignInput=z.object({digest:z.string().regex(/^[0-9a-f]{64}$/),signature:z.string().max(180000),accepted:z.literal(true),saveProfile:z.boolean().default(false)}).strict();
