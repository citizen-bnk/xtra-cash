# Pay Bills intake launch

Pay Bills can accept a customer's biller name, invoice reference and optional amount before a biller connection exists. The customer sees search evidence when `BRAVE_SEARCH_API_KEY` is configured on the API project. Search results are suggestions, not proof of a business identity. If search is unavailable, the request is still accepted for staff research.

Each request creates or reuses a biller lead with a 24-hour *outreach target*. The customer's reference is encrypted and visible to the customer only in masked form. Sales staff see the lead, public search results and due time in the XTRA Payday **Biller partners** tab. Admins see the same queue under **Biller network**. Staff verify an HTTPS website and a contact email on that domain before sending a branded introductory email. The email contains no customer reference or amount and uses an idempotency key. The lead records when Resend accepts the message.

The 24-hour target is for starting research and outreach. It is not a promise that the biller will sign an agreement or that a customer's invoice will be retrievable or payable within a day. `AWAITING_BILLER` requests do not create a payable bill, debit the wallet, or issue a paid receipt. The existing UAT simulator stays isolated. A live payment requires a contracted provider, reference validation, bill lookup or verified amount, payment execution, settlement, reversals and reconciliation before the production path can be enabled.

Release sequence:

1. Apply migration `0088_biller_intake` through the API deployment.
2. Confirm the API, web and admin deployments match the release commit.
3. Migration `0089_bill_intake_launch` changes **Bill payments** to Live with an audit record, exposing intake and tracking across web and Moya. Keep **Card and merchant payments** Hidden until BIN sponsorship is ready.
4. Configure `BRAVE_SEARCH_API_KEY` in the production API project and redeploy. Confirm a real biller search returns public website results and stores them with the lead.
5. Test a customer request, sales queue, verified contact, Resend acceptance, and customer status. Do not test with a real invoice reference unless the account holder consents.

The website home schedules Christmas messaging for 1–26 December (South African time), New Year for 27 December–7 January, and seasonal messaging for the remaining months. It refreshes on page visibility and hourly without a manual content switch.
