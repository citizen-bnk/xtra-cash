# Partner onboarding and compliance

## Back-office workflow

Open Partner compliance for the XTRA-CASH company case. Open a lender's onboarding record for its separate company case. Enter the provider's case reference for each. References cannot be shared across cases.

Record the provider's provisional approval, personal checks, NCR evidence, Step 3 form issue, signature, return and acceptance separately. Assign named personal checks to active accounts. An office reviewer can send a provider-issued link privately to the named account through the approved VeriFlow host list. Links are encrypted, expire after 24 hours and open once after recent sign-in. Codes remain with the individual. Configure IDENTITY_ENCRYPTION_KEY before enabling handoffs. Mark director or NCR evidence not required only when the provider confirms the exception, and record the evidence reference.

Track Click2Pay sandbox form, API access and tests independently. Record written confirmation of the entity roles, lender account and payment services, then operator review. The readiness indicator is for review only. It never activates payments or collections. The internal two-party agency agreement is signed separately and does not replace the provider's Step 3 form.

Lender owners can upload or replace a PNG or JPEG logo up to 2 MB. The server validates and re-encodes the image. New agreements capture the logo version at issue. Previous exports retain that version. Provider cover sheets use the current logo and leave the official provider form unchanged.

## Partner inbox

The inbox is off by default. Verify ownership and inbound routing for partners.xtra-cash.com with the mail provider, configure its receiving webhook, obtain the lender's opt-in and the provider's acceptance of the address, and record both references in the back office. Only then enable the lender inbox. Lender owners can grant view or draft access to other active XTRA-CASH accounts. Office staff approve outgoing messages. Inbound metadata is quarantined until an office reviewer checks the sender and publishes a safe summary. Personal links, codes and attachments are not shared. Uncertain sends require manual review.

Server configuration names are PARTNER_INBOX_ENABLED, PARTNER_INBOX_DOMAIN_VERIFIED, PARTNER_RESEND_API_KEY, PARTNER_RESEND_RECEIVING_KEY, PARTNER_RESEND_WEBHOOK_SECRET and PARTNER_PROVIDER_RECIPIENTS. Use a domain-restricted sending key for PARTNER_RESEND_API_KEY and a separate protected receiving key for PARTNER_RESEND_RECEIVING_KEY. Configure secrets in the deployment's secret store. The signed webhook is POST /partner-compliance/inbound/email on the API origin. Configure the provider for email.received and verify the Svix signature against the raw request body. Optional portal links require VERIFLOW_PORTAL_URL and VERIFLOW_PORTAL_HOSTS or CLICK2PAY_PORTAL_URL and CLICK2PAY_PORTAL_HOSTS. Use only verified HTTPS provider hosts.

PARTNER_CORRESPONDENCE_COPY_EMAIL and PARTNER_CORRESPONDENCE_COPY_CASE_KEYS configure copies for explicitly listed cases. Outgoing approved replies include the copy address. Reviewed incoming summaries can be copied, with confirmed copies recorded in the audit log. Personal verification links, codes and attachments remain private. This setting does not forward unrelated platform emails or raw inbound messages. Provider acceptance and lender opt-in are still required before enabling an inbox.

## Staging acceptance

1. Apply migrations in the isolated UAT database and keep live payments and collections disabled.
2. Create distinct platform and lender cases. Verify duplicate references and unauthorised changes are rejected.
3. Assign a personal check, confirm each stage with an evidence reference, and verify the signed agency agreement is separate.
4. Upload a logo, issue an agreement, replace the logo and verify PDF and Word exports retain the issued version. Verify provider cover sheets use the current logo.
5. With a provider-approved test domain and mailbox, verify signed inbound delivery, duplicate suppression, private access, safe review, draft and explicit send approval. Check delivery with the provider separately from API acceptance.
6. Obtain written provider approvals and a separate controlled go-live decision before enabling any live financial service. This implementation contains no live payment activation.

Run the isolated API checks after building with pnpm --filter @xtra/api run test:partner-compliance and pnpm --filter @xtra/api exec node test/lender-agency-contract-flow.cjs.


## Reading lender correspondence

Each enabled lender inbox uses its recorded address as the sender and reply-to for partner communications. XTRA-CASH’s configured copy address receives approved outgoing correspondence. The lender owner and explicitly granted staff can open inbound messages in Partner inboxes. Message bodies are fetched on demand from Resend; the database stores metadata and reviewed summaries. Private verification messages are held for direct handling with the provider. Attachments are not exposed in the shared view.

For production, verify receiving on partners.xtra-cash.com, configure an email.received webhook to the deployed API’s /partner-compliance/inbound/email route, and store its signing secret and the sending and receiving API keys in the API deployment environment. Enable the inbox only after verifying delivery and case access with a synthetic message. Do not change the root domain’s mail records.
