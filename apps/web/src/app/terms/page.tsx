import type { Metadata } from 'next';
import { PolicyPage } from '@/components/PolicyPage';

export const metadata: Metadata = { title: 'Terms & Conditions', description: 'Terms for using XTRA-CASH services.' };

export default function TermsPage() {
  return <PolicyPage title="Terms & Conditions" updated="11 December 2026" intro="These terms explain how XTRA-CASH accounts, loan applications, lender offers, wallet funding and payments work. Review the specific offer and lender agreement before accepting credit." sections={[
    { title: '1. About XTRA-CASH and acceptance', body: [
      'XTRA-CASH provides digital tools that connect customers, participating lenders, merchants and service partners. Some services are operated by partners. These terms apply when you create an account or use a service that links to them; additional product terms may apply.',
      'You must be legally able to enter into the transaction and keep your profile details accurate. You are responsible for protecting your sign-in details and for activity on your account unless you promptly report suspected unauthorized access.',
    ] },
    { title: '2. Loan applications and lender offers', body: [
      'A loan application is a request for a lender to consider providing credit. XTRA-CASH may check the information in your profile, submitted documents, application and permitted verification sources, and may use automated tools to organize or analyse that information. Automated assistance does not replace the lender’s own decision or the terms shown in a specific offer.',
      'An application is not an approval, and an offer is not a loan until you accept it using the stated process. Before accepting, check the lender, principal amount, interest, fees, total repayment, due dates and any security or deductions. The lender’s agreement and the disclosures shown with the offer govern those terms.',
      'A lender may withdraw or change an offer before acceptance where the offer terms or applicable law allow. XTRA-CASH does not promise that you will qualify or receive an offer.',
    ] },
    { title: '3. Wallet balances and EFT funding requests', body: [
      'A wallet balance is a platform ledger record. A pending EFT request is not confirmed money and cannot be treated as cleared funds. The current EFT flow provides a unique payment reference; funds are shown as available only after XTRA-CASH or its authorized reconciliation process confirms receipt. Keep the reference exact and do not pay into details that are not displayed in your authenticated account.',
      'A confirmed wallet balance may be used only for services enabled for your account, subject to limits, lender offers, applicable product terms and any arrears collection authorization you accepted. XTRA-CASH may delay or reverse an entry where a payment is returned, duplicated, misallocated or reasonably suspected to be unauthorized, while investigating and notifying you.',
      'Card top-ups, automatic bank debits and PayShap requests are available only when the relevant payment connection is enabled in the app. Saving bank details alone is not a debit mandate and does not authorize a collection. Do not share a card PIN, CVV or online banking password with XTRA-CASH.',
    ] },
    { title: '4. Loans secured by cash collateral', body: [
      'If a product is specifically presented as a secured or collateral-backed loan, the separate offer and agreement must identify the collateral amount, who holds or controls it, permitted use, fees, repayment, default treatment and release conditions before you consent or transfer funds. Collateral is not the same as spendable wallet cash unless the agreement expressly says so.',
      'Any reduced or zero fee linked to confirmed collateral applies only if the specific lender offer states which fee is reduced, the amount and the conditions. Collateral does not automatically remove interest, fees or other repayment obligations.',
      'Under the selected XTRA-CASH product design, collateral is intended to be released after the secured loan is fully repaid, subject to the signed agreement and any lawful outstanding amount. A normal wallet deposit request does not by itself create a loan, turn a deposit into collateral, or create a collateral hold. If the app has not shown a separate secured-loan agreement, this collateral arrangement has not been activated for that transaction.',
    ] },
    { title: '5. Repayments, collections and receipts', body: [
      'You must repay the lender according to the accepted loan agreement. A card debit, debit order, payroll deduction or other collection may be made only when the relevant mandate or consent is in place and the payment route is enabled. Where a payment is handled outside the platform, the lender or authorized administrator may record the payment and supporting reference or proof; allow time for reconciliation.',
      'Where your agreement authorizes arrears recovery from eligible funds credited to your wallet, XTRA-CASH may apply those funds toward the overdue amount and show the resulting entries. Contact the lender or support team promptly if you believe a payment, balance or receipt is incorrect.',
    ] },
    { title: '6. Electronic records, signatures and notices', body: [
      'You may receive account and transaction notices in the app and at the email address or mobile number on your profile. Notices may include links to a specific application, offer, payment or action. Keep your contact details current.',
      'Where offered, an electronic signature or click-to-accept action records your acceptance of the identified document or terms. Review the document before signing. Copies and applicable audit records may be kept with your account or transaction.',
    ] },
    { title: '7. Acceptable use, availability and complaints', body: [
      'Do not misuse the platform, submit another person’s information without authority, interfere with security, or use the services for unlawful activity. We may limit access to protect customers, partners or the platform, investigate suspected fraud, or meet legal obligations.',
      'Features may be paused, changed or unavailable because of maintenance, partner availability or legal requirements. Contact support@xtra-cash.com for account questions or suspected errors, or complaints@xtra-cash.com for a formal complaint or dispute. You can also use Help & Support in the app to create a case. This does not limit any rights you have under applicable South African law.',
    ] },
    { title: '8. Updates and governing law', body: [
      'We may update these terms as services change. The current version and its effective date will be displayed here. We will notify users of material changes where required. South African law applies, subject to mandatory consumer and credit protections.',
    ] },
  ]} />;
}
