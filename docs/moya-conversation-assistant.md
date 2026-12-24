# Moya conversation assistant

## Customer flow

The signed Moya inbound webhook records a redacted message and automatically replies unless a staff member controls the conversation. A greeting asks which XTRA-CASH service needs help. If the customer asks about their own account, the assistant invites them to sign in at `/app/integrations`. This route is also in the website and native app More menus.

After signing in, the customer explicitly creates a one-time `LINK` code. The code expires after ten minutes and replaces any previous unused code. The customer sends it from the Moya conversation they want to link. The webhook stores only a redacted placeholder for that message, consumes the code once, and binds that conversation to the authenticated account for 30 days. The customer can list or revoke linked conversations in Connected services. A support session cannot create or revoke a link.

Only a linked conversation may read a live, read-only summary: profile completeness, credit-profile and identity-document review statuses, latest personal-loan application status, document categories present, and wallet balance. A document's presence does not imply acceptance. The assistant cannot make an eligibility decision or change account data. An unlinked sender is not matched to an account using a phone number, name, email, or chat answers.

The summary also includes the latest loan status and outstanding amount. The assistant can describe linked utility bills as paid only when every active linked account has a recent paid bill from a live provider. Otherwise it says the state cannot be verified. An approved, active Moya campaign is supplied to the assistant only when this customer has enabled general marketing and separately allowed Moya promotional follow-ups. Campaign text is treated as approved copy, not proof of eligibility or a guaranteed discount.

## Staff flow

An administrator can take over a live Moya conversation. Automatic customer replies pause, while the staff copilot reads recent redacted messages and, if consent is active, the same account summary. It prepares the customer need, verified facts, next question, and a draft reply. The back office refreshes advice when another message arrives. The agent must choose to copy the draft into the reply box, review it, and send it. No copilot output sends automatically during takeover.

A human takeover expires after 30 minutes without a staff reply or renewed takeover. The next customer message then returns to the AI assistant. A customer request for a human remains in the needs-human state until staff acts. The webhook reports when automatic replies are paused or outbound delivery fails, instead of silently reporting a reply.

The copilot researches the XTRA-CASH account data and conversation supplied to it. It does not browse outside sources or represent its inferences as verified facts. AI failures use a question-led customer reply or a clearly marked staff fallback, and are recorded in audit logs. Manual takeover and return-to-AI remain available.

## Older-conversation nudges

Marketing staff draft a consumer Moya campaign in the Marketing command centre. A super admin approves the exact copy and one trigger: a linked chat idle for at least 24 hours, recently settled XTRA-CASH loan, or all linked live utility bills showing paid. The platform adds the verified loan or bill statement at send time; campaign copy cannot assert that an individual customer's bills or loan is paid. A discount, dates, terms and destination must be confirmed in approved campaign copy before it can be sent.

The job checks due campaigns every 15 minutes during South African daytime and considers linked conversations from the past 30 days, in AI mode, with active general marketing consent and separate Moya permission. Each approved post runs for 24 hours after its scheduled time, in bounded batches. It limits the sender to one nudge per customer in seven days, uses a unique delivery record to prevent duplicate sends, and does not retry a provider result with an uncertain outcome. Quiet hours are enforced. The customer can disable Moya promotions in Connected services or reply `STOP`. Support messages continue after promotional opt-out. Existing sandbox utility bills cannot satisfy the live paid-bills trigger.

## Release checks

The production `/jobs/moya-health` cron runs every two minutes. It sends a token-free HEAD request to the Moya message endpoint, checks configuration and live AI conversations with inbound messages unanswered for more than two minutes, and records each measurement for 30 days. It updates the Moya channel status and alerts super admins on degradation or recovery. This is integration health, not an end-to-end test of the Moya mobile app; an authorized sender must still test actual inbound and delivered replies.

Run `pnpm --filter @xtra/api build` and `node apps/api/test/moya-account-chat.cjs`. Deploy migrations `0082_moya_account_links` and `0083_moya_outreach` before traffic reaches the new code. Confirm the production Moya webhook secret, outbound API token, auto-reply setting and cron secret are configured, and test with an authorized Moya sender. Check a greeting, one-time link, status, staff takeover, copilot draft, revocation, replay rejection, approved campaign, opt-in, duplicate limit, STOP and a verified trigger. Do not use a real customer account for a public test.
