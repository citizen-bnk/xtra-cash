# XTRA-CASH billing and management accounts

## Revenue and cash classification

| Stream | Current evidence | Billing treatment |
| --- | --- | --- |
| Platform share of repayments | Credits to platform revenue on the repayment journal | Report the platform share to the lender and receipt the borrower for the full repayment. Keep the lender allocation separate. Agree invoice timing before billing a lender separately. |
| Assisted lender accreditation | Platform revenue posted by the accreditation payment path | Invoice the agreed fee. Issue a receipt against confirmed settlement. Verify the live payment provider before charging. |
| Lender fee commitment | Recorded forecast, commitment and payment reference | Produce a receipt for reconciled cash. Finance must decide how much is an advance against future fees and when to recognise it as revenue. Avoid charging the same fees twice. |
| XTRA Payday | Attributed income and cost records for employer commission calculations | Reconcile each receipt to the accounting ledger before including it in financial statements. Separate employer fees, microlender fees and sales commissions. |
| Developer access | Developer operations exist as a separate service boundary | Monthly invoices, statements and access enforcement require an approved plan, account mapping and a server-side entitlement check in the developer service. |
| Merchant, BNPL, bills, payroll and other integration services | Potential fee-bearing flows | Activate each tariff only after the party paying, price basis, tax treatment and settlement event are approved. |

Wallet balances, lender prefunding, borrowed principal, merchant settlement funds and pass-through repayments must be accounted for separately from earned platform fees.

## Billing records and delivery

Use one customer account per billed legal entity and immutable numbered documents after issue. Store line items, currency, tax treatment, source references, customer identity snapshot, due date, and document versions. Track draft, issued, partial, paid, overdue and void status from payment allocations. Correct issued amounts by credit note or replacement under the finance policy. Use unique event keys so retries can't issue duplicate bills or receipts.

Issue lender receipts after settlement confirmation. Give borrowers a receipt for wallet repayments and verified bill payments. Expose role-scoped document history, download and resend. Queue branded PDF attachment delivery after committing the document, with HTML summary, delivery status and retries. Statements show opening balance, charges, credits, receipts and closing balance for the period.

Bill developers once per account per month. Keep billing, payment, historical statements and support reachable during restrictions. Gate paid platform capabilities and API keys at the developer service after the agreed grace period and restore access on reconciled payment.

## Reporting

Back Office → Reports supports a date-ranged ZAR trial balance and income and expense breakdown with CSV download. Dates use South African time. The report reflects posted platform journals. Full management accounts also need opening balances, operating expenses, accruals, external bank reconciliation, billing receivables and tax control accounts. Agree accounting policies and reconcile these sources before using the output as financial statements.
