# XTRA-PAYDAY: Payroll SaaS and integrations plan

## Product goal

XTRA-PAYDAY will support two operating modes:

1. **Native payroll**: a business maintains its payroll, employees, leave, deductions, payslips, approvals, and disbursements in XTRA-PAYDAY.
2. **Connected payroll**: a business keeps its current payroll as the calculation system and connects it to XTRA-CASH for employee eligibility, consented deductions, reconciliation, and lender reporting.

Each business is an isolated tenant. Company administrators, payroll operators, managers, employees, and XTRA-CASH support have separate role-based access. Every financial or employment change is attributed to a user and retained in an audit trail.

## Core modules

- **Business workspace**: legal entity, branches, payroll calendars, tax registrations, bank settlement setup, policies, permissions, and document records.
- **Employee lifecycle**: invitations, personal/employment records, contracts and variations, remuneration components, changes, exit processing, and employee self-service.
- **Payroll runs**: period setup, earnings and deductions, imported or calculated statutory values, exception review, two-person approval, payment-file/partner dispatch, settlement confirmation, and period lock.
- **Statutory rules**: effective-dated SARS tables and rules, UIF/SDL/PAYE support, tax-year reconciliation, and versioned calculation evidence. Payroll figures must be validated against official SARS rules and reviewed by a payroll compliance specialist before live calculations are enabled.
- **Deductions and XTRA-CASH lending**: separate statutory, employer, benefit, and credit deductions; employee-level authority and lender mandate; amount/date controls; payroll-file reconciliation; exceptions and reversals.
- **Leave and time**: leave types, balances/accruals, requests, manager approval, calendars, timesheets/earnings inputs, and payroll impact.
- **Employee relations**: secure cases, policy acknowledgements, employment documents, notices, and restricted access to sensitive records.
- **Payslip and statements**: versioned payslips, employer statements, employee download/print, and branded email delivery. Documents are stored against the employee and payroll period.
- **Disbursements**: approved payroll batch, prefunding/balance checks, dual authorisation, bank/provider instruction, signed callbacks, and reconciliation. A payroll run must never be marked paid from a request response alone.
- **Business reports**: payroll journal, liability/deduction reports, leave liability, headcount/remuneration changes, exceptions, cost centres, and audit exports.

## Integration architecture

Use a canonical XTRA payroll model and provider adapters. Each adapter implements connection verification, employee sync, payroll input export, finalised payroll/payslip import, leave sync where supported, and reconciliation. Store provider IDs alongside XTRA IDs; never use an employee name as the match key. Prefer an employer-issued scoped credential, encrypt it at rest, redact it from logs, and support credential rotation and disconnect.

Provider capability must be explicit in each connection: API, OAuth, API key, customer-hosted API, SFTP, or approved CSV. The user must see which direction is enabled and which system owns each field. Prevent two-way overwrite conflicts by using field ownership, timestamps, source references, and an exception queue.

### Initial provider order

1. **SimplePay** — first cloud adapter candidate. Its REST API describes client and employee resources, payroll runs, payslips, leave balances and leave days. Confirm third-party OAuth/partner approval and allowed scopes before production connection.
2. **Sage 300 People** — API adapter. Its Public API is installed in the customer-hosted environment; Sage documents API key/user authentication and a header/lines/validate/process transaction flow. Require TLS and customer network/security sign-off.
3. **Sage VIP Classic/Premier and Pastel Payroll** — secure file exchange first. Sage states VIP Classic/Premier do not offer third-party API integrations; use only documented import/export formats and human approval of imported data.
4. **Deel Local Payroll (PaySpace)** — API adapter after partner and developer onboarding; the provider publishes an API developer portal and partnership model for complementary products/API integrations.
5. **Other systems** — prioritise from actual employer demand. Evaluate products such as Sage Payroll Advanced, Paymaster, AllWage, and KarbonPay individually; do not claim support until authentication, permissions, supported fields, testing, and vendor terms are confirmed.

## Delivery sequence

### Phase A — production foundations

Tenant isolation, company/admin/employee membership, MFA and role controls, employment record, versioned audit log, consent/authority documents, notification inbox, feature flags, and encrypted document storage.

### Phase B — connected payroll MVP

Employer onboarding; employee import and unique reconciliation keys; upload/download of a documented CSV payroll file; validate rows; map payroll reference and deduction lines; consent checks; preview/review; four-eyes approval; reconcile actual deductions; exception handling; employee payslip/document access. This is the fastest safe market pilot while vendor approvals proceed.

### Phase C — API integrations

SimplePay connector, then Sage 300 People and PaySpace adapters. Use sandbox/test companies, least-privilege credentials, idempotent sync, provider webhook/polling, retries, data mapping review, and reconciliation reports.

### Phase D — native payroll engine

Versioned SARS tax-year tables and calculations, leave rules, payroll journals, disbursement integrations, approvals, and payslips. Run shadow payroll comparisons against an approved provider for multiple tax periods before enabling production calculations.

### Phase E — HR and business operations

Contracts and lifecycle changes, time/attendance and variable remuneration, leave calendar, employee cases, policy workflows, cost centres, and management accounts.

## Launch controls and risks

- Launch connected payroll first; keep native tax calculation and automated bank disbursement behind independent feature flags until reconciliation and compliance sign-off.
- Record individual employee consent and the exact deduction terms. Employer onboarding is not an employee deduction mandate.
- Keep raw bank account/card details out of payroll tables; use bank/provider tokens and signed callbacks.
- Reconcile imported totals to payroll run totals and bank settlements before closing a period.
- Legal, SARS, labour, privacy, security, and payment-system requirements need specialist review before commercial payroll processing.

## Current repository finding

The `/payroll` back-office screen is currently a UI preview built from hard-coded illustrative rows. It is not a payroll engine or connected employer ledger. XTRA-PAYDAY's existing `payday_*` tables manage XTRA-CASH's own sales representatives, leads, and remuneration statements; they are not a tenant payroll database for customer businesses. The new business payroll model must remain separate from those internal staff tables.
