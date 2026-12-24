# XTRA-CASH UAT and usage analytics

## UAT boundary

UAT is a separate Vercel project set (`xtra-cash-uat-web`, `xtra-cash-uat-admin`, and `xtra-cash-uat-api`) backed by a separate Neon project (`xtra-cash-uat`). The UAT database starts empty and is migrated by the API deployment. Do not copy production customer, lender, application, wallet, document, or audit data into it.

The API permits simulated payment, bureau, and card-issuer adapters only when all of these are true: `NODE_ENV=production`, `XTRA_ENVIRONMENT=uat`, `VERCEL_PROJECT_NAME=xtra-cash-uat-api`, and `ENABLE_SIMULATION=true`. The production API project name does not match this allow-list. Do not add production provider credentials, email credentials, bank credentials, or webhook secrets to the UAT projects. UAT screens display an amber environment banner and the API health response identifies the environment and whether simulation is active.

UAT web and back-office projects must point their `NEXT_PUBLIC_API_URL` at the UAT API deployment and set `NEXT_PUBLIC_XTRA_ENVIRONMENT=uat`. The API project must use only the UAT Neon connection string, a separate `JWT_SECRET`, and allow CORS only for the UAT web and admin origins. UAT does not receive production aliases or production domains.

## UAT staff and account recovery

- Staff sign in at https://xtra-cash-uat-admin.vercel.app/login with their UAT account.
- The UAT API release accepts one-time build variables `UAT_SUPER_ADMIN_EMAIL` and `UAT_ADMIN_EMAIL` for an authorised staff assignment. Existing account passwords are kept. New accounts require email-based password setup or a super admin to set an initial password. The release log reports the result and the database records role changes.
- Configure `PASSWORD_RESET_RESEND_KEY` and `PASSWORD_RESET_FROM_EMAIL` in the UAT API with a dedicated test sending credential and a verified From address. The Sign-in → Reset password flow uses a one-time code that expires after 15 minutes.
- For an assisted reset, open **Users**, select the account and use **Reset password**. Only a super admin can reset another staff account. Staff cannot reset their own password using the Users screen.

## Usage report definitions

- **Screen views** are coarse authenticated route keys, such as `customer.app` or `lender.applications`; URL parameters and record identifiers are not sent.
- **Platform actions** are completed authenticated API operations. Failed actions, average response time, and the 95th percentile are reported separately.
- **Active users** count distinct authenticated accounts during the selected period.
- **Application pipeline** is applications created during the period, grouped by their current status; it is not a historical status-transition funnel.
- Admin and super-admin reports are platform-wide. Lender reports are limited to the signed-in lender owner and applications assigned to that lender.
- The report intentionally excludes message contents, document names or contents, full URLs, wallet/account identifiers, and other customer-entered text.

Reports become representative after authenticated usage is collected; empty periods show empty states rather than fabricated figures.

