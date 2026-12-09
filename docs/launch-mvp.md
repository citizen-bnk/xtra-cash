# XTRA-CASH launch plan

## First release

Run a controlled Gauteng pilot with one accredited lending partner and a small group of invited customers. Start with account setup, the personal loan journey and wallet access. Before admitting customers, complete one approved end-to-end run from application to offer, signed agreement, reconciled wallet credit and repayment. Confirm the support escalation path, pricing disclosures and partner responsibilities with the launch owners.

In Back Office → Platform → Launch controls, set the pilot decisions before sending invitations. Existing production settings default to Live on first installation. Use Off for features held for a later phase and Maintenance when an available feature needs a temporary pause. Each change requires a reason and is recorded in the audit log.

## Integration order

| Priority | Release gate | Inputs |
| --- | --- | --- |
| 1 | Lending and wallet funding | Confirm the participating lender, approved product terms, settlement account and who reconciles deposits. Run the wallet ledger and payout reference checks. |
| 2 | Identity and communications | Confirm the identity, credit and email providers in use, their production approvals, the sender domain and a support contact. Test recovery, document upload, the offer CTA and notification delivery. |
| 3 | MoyaApp Discover | Confirm placement eligibility for credit products, partner contact, onboarding specs, attribution, data-free coverage and test access. Start with the existing mobile loan entry page and a non-identifying campaign code. Test login, redirects, uploads and notifications from MoyaApp on Android before opening traffic. |
| 4 | Restaurant payments and BNPL | Use the existing restaurant QR launch plan. Verify merchant identity, wallet funding, split-bill payment, receipt delivery and payout reconciliation with a participating restaurant. |
| 5 | Guarantees and XTRA Payday | Confirm partner participation, contractual workflow and support ownership before opening new requests or intake links. |

MoyaApp offers Discover for in-app web distribution and a separate opt-in Business API for messaging. Start with [MoyaApp Discover](https://moya.app/business/discover/). Evaluate [MoyaApp Business API](https://moya.app/business/business-api/) once the pilot proves that customers need this channel and the partner supplies the onboarding details.

## Acquisition and rollout

- **Pilot** Invite customers and participating partners directly. Track sign-up completion, application completion, time to first offer, first successful funding and support requests.
- **Public launch** Use contactless online acquisition through the existing app entry point, referral links and Moya once approved. Keep in-person business development focused on companies and high-net-worth partners.
- **Expansion** Review conversion and unresolved incidents each day during the pilot. Open one journey at a time once the owner can reconcile its money movements and support the customer journey. If a journey fails, pause the affected intake and keep servicing existing customers.

Use campaign-level reporting. Keep IDs, statements, balances and borrower-specific information out of campaign links and acquisition reports.
