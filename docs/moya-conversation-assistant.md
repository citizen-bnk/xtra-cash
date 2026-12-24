# Moya conversation assistant

## Customer flow

The signed Moya inbound webhook records a redacted message and automatically replies unless a staff member controls the conversation. A greeting asks which XTRA-CASH service needs help. If the customer asks about their own account, the assistant invites them to sign in at `/app/integrations`. This route is also in the website and native app More menus.

After signing in, the customer explicitly creates a one-time `LINK` code. The code expires after ten minutes and replaces any previous unused code. The customer sends it from the Moya conversation they want to link. The webhook stores only a redacted placeholder for that message, consumes the code once, and binds that conversation to the authenticated account for 30 days. The customer can list or revoke linked conversations in Connected services. A support session cannot create or revoke a link.

Only a linked conversation may read a live, read-only summary: profile completeness, credit-profile and identity-document review statuses, latest personal-loan application status, document categories present, and wallet balance. A document's presence does not imply acceptance. The assistant cannot make an eligibility decision or change account data. An unlinked sender is not matched to an account using a phone number, name, email, or chat answers.

## Staff flow

An administrator can take over a live Moya conversation. Automatic customer replies pause, while the staff copilot reads recent redacted messages and, if consent is active, the same account summary. It prepares the customer need, verified facts, next question, and a draft reply. The back office refreshes advice when another message arrives. The agent must choose to copy the draft into the reply box, review it, and send it. No copilot output sends automatically during takeover.

The copilot researches the XTRA-CASH account data and conversation supplied to it. It does not browse outside sources or represent its inferences as verified facts. AI failures use a question-led customer reply or a clearly marked staff fallback, and are recorded in audit logs. Manual takeover and return-to-AI remain available.

## Release checks

Run `pnpm --filter @xtra/api build` and `node apps/api/test/moya-account-chat.cjs`. Deploy migration `0082_moya_account_links` before traffic reaches the new code. Confirm the production Moya webhook secret, outbound API token, and auto-reply setting are configured, and test with an authorized Moya sender. Check a greeting, one-time link, status, staff takeover, copilot draft, revocation, and replay rejection. Do not use a real customer account for a public test.
