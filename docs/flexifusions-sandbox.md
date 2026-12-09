# FlexiFusions sandbox

Click2Pay publishes support for collections, mandates, payment tokens and schedules, bank outcomes and a sandbox by request. Veriflow is its identity product. Confirm which services and settlement reports are included in the XTRA-CASH merchant agreement.

Run the XTRA-CASH bridge simulator with `node apps/api/test/money-sandbox.cjs`. It uses synthetic records and process memory. It simulates bank ownership results, pending funding, final payment results, idempotent retries, and returned withdrawals. This exercises the contract in PERSONAL-LOANS-ACTIVATION.md. The simulator uses no production credentials or real bank accounts.

To connect the vendor sandbox, obtain the sandbox origin, authentication instructions, test merchant and account references, webhook signing and retry rules, status definitions, idempotency behavior, reconciliation samples, and the collection and payout products enabled for the account. A bridge will translate those documented vendor operations into the existing XTRA-CASH money contract. Keep its data and credentials in a dedicated Preview environment with a separate database. Confirm that the provider supports prefunded lender settlement before mapping any collected or paid event to a wallet credit.

Provider-specific mandates, repayment collections, reports and verification are pending the vendor API contract. The built-in wallet repayment flow continues to post to the XTRA-CASH ledger.
