# XTRA-CASH domain and email launch

Keep DNS at GoDaddy and attach `xtra-cash.com` and `www.xtra-cash.com` to the existing Vercel customer web project. Use the DNS record values shown for those hostnames in Vercel. Verify both hostnames over HTTPS before redirecting `www` to the root domain and before switching links in outbound messages.

Preserve existing allowed origins on the API. The `ADDITIONAL_CORS_ORIGINS` production setting adds the new website origins to the existing allowlist. Keep the Vercel hostnames available for existing app builds and links during the cutover.

## Business mail

Create individual mailboxes `pule@xtra-cash.com` and `israel@xtra-cash.com` in the approved mail provider. Create `hello@`, `sales@`, `support@`, and `operations@` as shared addresses. Assign the named owners separately and confirm which addresses can receive mail from outside the company. Keep finance access limited to the responsible staff if a `finance@` address is needed. Preserve legacy .co.za delivery and forwarding until the team approves its retirement.

Use the mailbox provider's root-domain MX, SPF, and DKIM records. Check the existing DMARC policy against that provider's verification results. Test reception and replies at the named and shared addresses before listing them publicly.

## Platform mail and Google sign-in

1. In the company Resend account, add and verify `notify.xtra-cash.com` using the records Resend issues. Keep business mail on the root domain's mailbox provider.
2. Review the existing email delivery queue before enabling the sender. Resolve old test notifications and expired actions so that the first production send handles intended customer activity.
3. In the Vercel API project, configure the domain-scoped sending key as `RESEND_API_KEY`, use `XTRA-CASH <notifications@notify.xtra-cash.com>` for `NOTIFICATION_FROM_EMAIL`, and set `NOTIFICATION_REPLY_TO_EMAIL` to the verified support mailbox. Set `CUSTOMER_APP_URL` to the canonical HTTPS customer domain after DNS verification. Verify delivery to an authorized test inbox before enabling traffic.
4. Create a company-managed Google Cloud web OAuth client. Add the canonical domain's `/auth/callback` and `/auth/mobile-google` URLs as redirect URIs. Configure `AUTH_WEB_ORIGIN`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` in the Vercel API project. Redeploy via GitHub and verify web and native sign-in with a test account. Existing customer and staff identities keep their current access until a verified account update is approved.

## Demo data

In production, `GET /auth/demo` should return `enabled: false` and an empty persona list. Keep `ENABLE_DEMO_LOGIN=false`. Prefer isolated demo databases for demonstrations. The access switch controls demo sign-in, while any legacy sample records stored as operational users, applications, or transactions require a verified inventory and separate treatment that preserves real customer and financial history.
