# XTRA-CASH services in Moya

## Entry and trust

Moya's signed webhook identifies a conversation by provider sender ID. The bot greets customers with the XTRA-CASH name and a Moya hosted, data free copy of the official logo when Moya image upload succeeds. The uploaded image URL is cached for 20 days because Moya image URLs expire after 30 days. Quick choices appear only when a service is live in Launch Management. A customer may ask for the XTRA-CASH app; `/get-app` detects Apple, Android and Huawei from the browser and uses only verified, configured store URLs. If no verified listing is configured, it opens the PWA. Store destinations must never be guessed from a package name or a similarly named app.

## Account and identity

The sender may state an email and mobile number after consenting to save them for a loan enquiry. These remain marked as *unverified claims* in the sender directory. A signed-in XTRA-CASH customer creates a one-time LINK code in Connected services and sends it in the same Moya conversation. This binds the Moya sender to the account for 30 days and enables read-only profile context. The claimed email must match the linked account to submit a loan request. A claim alone never changes a user profile or grants access to account data. Updating an account email or mobile number requires separate verification through the authenticated profile workflow. The download link carries no personal details in its URL; a store install cannot safely prefill a username without a later authenticated handoff.

## Loan request conversation

1. Get Cash starts a durable draft and asks permission to save contact details.
2. Ask for email, mobile, amount in rand, term in months and purpose, one answer at a time. Validate each answer. CANCEL removes the draft; MENU returns to available services.
3. Show a summary, distinguish a request from an offer or approval, and state the lender review consent. The customer replies SUBMIT.
4. Require a current LINK and matching email. The existing personal loan service checks the saved profile, income, expenses and vault. An idempotency key prevents duplicate applications.
5. Return a reference only after the application service confirms submission. If a required profile or document is missing, retain the draft and explain the next step. Offers, agreements and disbursement remain in the existing reviewed loan journey.

## Bill payment conversation

1. Pay Bills starts only when the feature and its category are live. Require a current LINK before reading bill accounts.
2. List due bills from the existing biller service using a masked account reference. The customer selects one.
3. Show the exact current amount and wallet source, then require CONFIRM. Re-read the bill before payment and use an idempotency key.
4. Return a payment reference only after the bill service confirms it. The current bill service only processes isolated UAT simulator payments; live provider connectivity must be completed and Launch Management must remain closed until then.

## Back office

Messages, sender counts and delivery failure events open dedicated record views. Sender rows show stated contact details separately from a verified linked XTRA-CASH user. The user count is distinct linked accounts, while the sender count is distinct live conversations. Staff can open a conversation, take over, and review the related profile. Delivery failure records are sourced from Moya status events; the separate automatic reply failure count is historical aggregate telemetry.

## Next integration gates

- Confirm the real Google Play, Apple App Store and Huawei AppGallery listing URLs and configure the three `NEXT_PUBLIC_XTRA_*` store variables. Huawei publication is not inferred from an Android package.
- Complete a live biller connection with account retrieval, invoice validation, payment confirmation, reversal handling and reconciliation before enabling Pay Bills.
- Add a verified email or mobile change flow to the authenticated profile, then allow the Moya handoff to prefill the confirmed username through a short-lived one-time exchange.
- Verify Moya image upload permission and actual `image_text` rendering in the Moya app with an authorized test sender.
