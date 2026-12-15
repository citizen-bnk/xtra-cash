# XTRA-CASH request review — 15 December 2026

This review consolidates the current release candidate and the two outstanding loan-history and marketing changes. It distinguishes implemented code from verified external services. A successful local test or HTTP health response does not establish commercial readiness.

| Area | Implementation and review | Remaining verification |
| --- | --- | --- |
| Customer app, onboarding, profile, wallet, card, pay | Customer routes in apps/web/src/app/app, shared UI and mobile routes. Wallet funding, reconciliation, QR and statement flows are implemented. Manual wallet credit now supplies both required database references. | Verify visual parity and device-specific camera, push and installation on real devices. Card issuance requires a provider. |
| Loan application and offers | Personal loan API, compact request flow, profile-backed financial data, bank statement vault and status tabs. Initial evidence uses the ID number and statement. Offers are selected before signature and confirmed funding. | Verify real lender eligibility, document verification, legally approved agreements and funding in UAT. |
| Lender, admin and partner onboarding | Lender prerequisites, partner compliance cases, private handoffs, versioned branding, agreements, launch controls and scoped correspondence are in the candidate. | Provider acceptance, legal approval, inbox receiving credentials and signed live webhook verification remain external gates. |
| Collections and settlement | Wallet repayment, reconciliation references, scheduled jobs, manual confirmation and ledger controls have isolated flow tests. | Real bank, debit order and payment-provider mandates and callbacks require approved connections. Never treat a pending payment as received. |
| Billers, restaurants and split bills | Utility biller, QR, split-bill and merchant claim services and interfaces exist. | Validate partner bill data, settlement and external reconciliation with approved accounts. |
| XTRA Payday | Employer onboarding, employee, payroll, leave and deduction workflows have isolated tests. | Connect approved payroll systems and validate actual banking outcomes. |
| Marketing and usage | Campaign reporting, surveys, guarded publishing and role-scoped analytics are included. Loan history has server-side status filters and pagination on web and mobile. | Publishing requires an explicitly enabled provider connection. Campaign figures are manually entered until attribution is connected. |
| XTRA-CHAT and AI | Authenticated partner callbacks, conversation monitoring, scoped assistant actions and provider failover exist. | Moya must confirm its payload and outbound delivery contract. Test actual partner delivery and AI credentials separately. |
| Billing, pricing and accounts | Billing records, pricing controls and financial reports exist. See billing-and-management-accounts.md for classification and boundaries. | Confirm tax treatment, approved tariffs, reconciliation and full accounting policies before financial reporting. |
| UAT, deployment and integrations | Separate UAT configuration and guarded provider simulation are documented in uat-and-usage-analytics.md. FlexiFusions and VeriFlow have separate case and sandbox paths. | Verify actual UAT configuration and provider-specific callbacks. Live financial services remain off until the provider approves them. |
| Email and partner inbox | Branded notifications, scoped partner correspondence and signed receiving endpoints exist. | Provider delivery, receiving key and webhook activation require verification. A receiving key with broad access needs explicit approval before creation. |

## Release checks

Run the API isolated flow scripts listed in apps/api/package.json, workspace type checks, and web and admin builds. The Jest end-to-end suites require an explicitly configured local database ending in _test. They are skipped without one. The in-memory flow tests use synthetic data and do not send real payments or email.

Apply migrations through the normal release process. Test the candidate in UAT before promoting it to production. Do not enable live payments, collections, provider handoffs or publishing just because an application build succeeds.
