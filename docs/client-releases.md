# Web, Android and iOS releases

The XTRA-CASH repository contains the API, customer web app, back office and Expo mobile app. Android and iOS compile from the same Expo source. Next.js and Expo each have their own screens. They call the same API through `@xtra/shared`, which also owns the account recovery rules and referral link format.

## Changing an account feature

1. Start from the main repository branch. Make changes to the server contract and shared client in one pull request with the affected web and Expo screens. Keep platform rendering in each app.
2. Run `pnpm check:account-clients`. The pull request workflow runs that same check. The focused API suite exercises recovery, permissions and referral attribution without sending real mail.
3. Publish the API to UAT first. Keep the previous request format supported while installed clients are still using it. Deploy web and back office, then build Android and iOS from the reviewed source revision. Record the Git commit, API deployment and native build IDs together.
4. On Android and iOS, request recovery for a test account, enter the six digits, toggle password visibility in both directions, reset, and verify sign-in with the new password. Confirm that the code and old password are rejected. For referral changes, share from the actual app, open the link signed out, and confirm that the new customer is attributed to the affiliate.

The existing branded UAT branch can receive the reviewed commits while its presentation work is being integrated. Keep it current by merging reviewed source changes, with the same account checks on each release candidate. Use the Expo `uat` profile for TestFlight and the Android `storeScreenshots` profile when an installable UAT APK is needed. Both use UAT services. Public store builds use the production profile after the matching API contract is deployed to production.
