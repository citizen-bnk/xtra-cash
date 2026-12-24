# XTRA-CASH customer client parity

## Source of truth

The Next.js PWA (`apps/web`) and the Expo native app (`apps/mobile`, Android and iOS) consume the same API and TypeScript package, `@xtra/shared`. Avoid copying business rules, routes, amounts or status labels into each screen. Move common decisions into platform-neutral, typed functions in `packages/shared`; keep native views, SecureStore, native permissions and push delivery in Expo, and DOM rendering, cookie sessions and service worker behavior in Next.js. Back-office and lender roles retain their own permissions. No client may override the API's authorization, lender accreditation, consent, financial decision or settlement rules.

## Initial parity slice

- Both platforms use the shared loan-request tabs, paginated API calls, status progress and latest-update fallback. A signed agreement alone cannot imply funds have been released.
- Both use the same public launch-status API. Only LIVE permits new applications. Existing applications and repayment routes stay accessible when intake is OFF, HIDDEN or MAINTENANCE. Server guard stays authoritative.
- Both distinguish recorded bank disbursements from wallet deposits: only an explicit WALLET_DEPOSIT route displays wallet-credit messaging.
- API origins and authentication storage stay platform-specific. Tests verify the same relative resource paths, not interoperability of access tokens.
- The code is not a release or provider-activation approval.

## Remaining migration sequence

| Area | Existing difference to reconcile | Acceptance checks |
| --- | --- | --- |
| Loan creation | Native vault check flow and fixed amount/term choices versus PWA dynamic lender limits, short terms, profile and document steps | Common typed request parameters; 1/7/30-day products, months, province limits, no eligible lender, KYC and lending consent; compare synthetic requests on both |
| Offer & agreement | Web has candidate-offer selection and more agreement/document actions | Same eligible offers, deadline, digest, e-sign consent and actions from API; verify archived/invalid offers are not accepted |
| Wallet & repayments | Native payment controls and web wallet routes differ | Same cleared/pending amounts, fee disclosure, route and reconciliation; idempotency and failure handling; no live funds |
| Profile, identity & messaging | Web and native have different UI, storage, OAuth and notification adapters | Same user/profile and permissions; validate sign-out, revoked sessions, message reads and deep links |
| Services & design | PWA and native have distinct component libraries and launch surfaces | Share design tokens and launch controls without replacing native permissions, accessibility or responsive layouts |
| Release | Web rolls out independently of app-store binaries | Build both from same reviewed commit, run the parity gate, exercise PWA + Android + iOS staging with synthetic accounts, then publish via normal approval process |

Run `pnpm check:client-parity` from repository root (frozen lockfile, package-manager version in package.json). It builds shared, tests API route/feature/status/destination contracts, then typechecks both web and native. Use the same test fixtures on the next feature before making platform UI changes. Run production web build and Expo bundle/handset QA separately; static checks do not establish device or API availability. Existing draft branches must be reconciled before merging.
