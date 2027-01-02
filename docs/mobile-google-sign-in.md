# Native development and Google sign-in

The customer app uses Expo SDK 54 for Android and iOS. The PWA is built separately. Use an Expo development build to test Google sign-in so the system browser can return to the installed app.

1. Run `pnpm install --frozen-lockfile` and `pnpm build:shared` in the repository.
2. From `apps/mobile`, use the linked Expo project and run `eas build --profile development --platform android` for an Android development build. Use the equivalent iOS build with a provisioned test device and Apple signing credentials.
3. Install the development build. Start Metro with `pnpm --filter @xtra/mobile exec expo start --dev-client`. For a local API, set the LAN API address in `apps/mobile/.env` and register the web callback origin used by that API.

## Google Cloud and Vercel

The production customer app uses the company-managed Google Cloud web OAuth client. Keep these redirect URIs registered. If the consent screen is in testing mode, add the accounts that will test sign-in:

- `https://xtra-cash.com/auth/callback`
- `https://xtra-cash.com/auth/mobile-google`

The app also supports LinkedIn OpenID Connect sign-in. In the LinkedIn developer app, add these authorised redirect URLs and request the `openid`, `profile`, and `email` scopes:

- `https://xtra-cash.com/auth/callback`
- `https://xtra-cash.com/auth/mobile-linkedin`

Set `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` on the API project. The login page shows a disabled LinkedIn button until both values are configured. Keep provider secrets out of browser and mobile environment variables.

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `AUTH_WEB_ORIGIN` on the Vercel API project and redeploy through GitHub. Keep the client secret out of mobile environment variables. The production OAuth homepage and privacy policy should live on an approved, verified XTRA-CASH domain. The web OAuth client authenticates in the system browser and the mobile HTTPS callback returns to the app using its existing `xtracash` scheme.

Test first-time sign-up, later sign-in with the same Google account on both platforms, cancellation, and the conflict message for an existing password account. Verify that Google sign-up leaves credit verification in the existing KYC flow. The integration requests basic sign-in identity and profile scopes.
