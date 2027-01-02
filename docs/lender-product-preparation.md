# Independent lender product preparation

The lender and authorized back office can prepare **Personal loans** and **BNPL** independently in Accreditation → Product preparation (or the back-office lender profile). The existing marketplace commitment screen links to this workspace rather than ordinary lending-capital funding.

Each product has its own proposed operating model, proposed upfront-fee basis/amount, planned capacity, version and audit event. These are proposals, never settled fees or available funds. A provider-led draft does not require an active or funded BNPL product. A marketplace draft does not grant accreditation, waive a fee or bypass existing activation policy. Both may be configured while preparation is pending.

## Release remains a separate controlled implementation

No preparation record participates in offer eligibility, payments, accreditation, balances, loan decisions, notices or funded capacity. All responses report `PREPARATION_ONLY`. The current Credit Mall fee and funded Welcome BNPL prerequisites remain enforced for marketplace activation; the existing provider-led onboarding route does not become an accredited marketplace lender by saving a draft.

Before implementing independent production release, agree product-specific contractual authority, commercial terms/fees, lender approval and funding/repayment rails. For a provider-led route, only the lender makes the credit decision, approves the quote/agreement and funds the loan via authorized rails; platform staff can prepare/route evidence but cannot make the decision. Separate approved capacity, finance and release checks, preserve tenant/role separation and prevent an activation of one product from authorizing another.

Do not retrofit existing receipt or capacity records into product approvals without actual reconciliation and signed evidence. Product-specific live activation must be designed and reviewed separately, with explicit migration/backfill, an authorized approval record, and a fail-closed default. A valid preparation never implies permission to contact borrowers, take real applicant data or initiate a financial transaction.

## Tests

After building the API:

```sh
pnpm --filter @xtra/api test:product-preparation
```

The isolated PostgreSQL/HTTP regression covers independent proposal state, stale writes, role and tenant separation, support-session denial, rejected activation/receipt fields, unchanged marketplace and agency activation controls and disabled release. No real borrower, money or provider access is necessary.
